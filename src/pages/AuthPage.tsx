import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mail, Lock, User, ArrowLeft, Loader2, Eye, EyeOff, MessageCircle } from 'lucide-react';
import { Link, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { lovable } from '@/integrations/lovable/index';
import { useAuth } from '@/hooks/useAuth';
import { TermsDialog } from '@/components/TermsDialog';
import { getResellerUpgradeMessage, getWhatsAppUrl, useBusinessWhatsAppNumber } from '@/lib/whatsapp';
import logo from '@/assets/vortex-logo.png';
import { useSEO } from '@/hooks/useSEO';

type AuthMode = 'login' | 'register';

// Dominios reservados de documentación/pruebas (RFC 2606): nunca son
// bandejas reales, así que se rechazan al toque sin esperar la ida y
// vuelta al servidor. El resto de los dominios desechables (mailinator,
// guerrillamail, etc.) se bloquean del lado del servidor —ver la
// migración block_disposable_signup_emails.sql— para que la lista se
// pueda actualizar sin tocar el frontend y para que valga también si el
// registro se hace por otro camino (OAuth, API directa).
const RESERVED_TEST_DOMAINS = new Set([
  'example.com', 'example.net', 'example.org', 'example.edu',
  'test.com', 'test.org',
]);

const isObviouslyFakeEmail = (value: string) => {
  const domain = value.split('@')[1]?.toLowerCase().trim();
  return !!domain && RESERVED_TEST_DOMAINS.has(domain);
};

const AuthPage = () => {
  const [searchParams] = useSearchParams();
  const wantsResellerUpgrade = searchParams.get('intent') === 'reseller';
  const [mode, setMode] = useState<AuthMode>(wantsResellerUpgrade ? 'register' : 'login');
  const [email, setEmail] = useState('');
  const whatsappNumber = useBusinessWhatsAppNumber();
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [resellerSignupDone, setResellerSignupDone] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();

  useSEO({
    title: mode === 'register' ? 'Crear cuenta | Vortex Streaming' : 'Iniciar sesión | Vortex Streaming',
    description: mode === 'register'
      ? 'Regístrate en Vortex Streaming para comprar cuentas de streaming y recargas de juegos con entrega inmediata.'
      : 'Accede a tu cuenta de Vortex Streaming para ver tus suscripciones, credenciales y renovaciones.',
    path: '/auth',
    noindex: true,
  });

  useEffect(() => {
    if (!authLoading && user) {
      setRedirecting(true);
      const { from } = (location.state || {}) as { from?: string };
      navigate(from || '/', { replace: true });
    }
  }, [authLoading, user, navigate, location.state]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (mode === 'register') {
      const trimmed = name.trim();
      if (!trimmed) {
        toast.error('Ingresa tu nombre completo.');
        return;
      }
      if (trimmed.length < 2) {
        toast.error('El nombre debe tener al menos 2 caracteres.');
        return;
      }
      if (!/^[\p{L} ]+$/u.test(trimmed)) {
        toast.error('El nombre solo puede contener letras y espacios.');
        return;
      }
      if (!termsAccepted) {
        toast.error('Debes aceptar los términos y condiciones para registrarte.');
        return;
      }
      if (isObviouslyFakeEmail(email)) {
        toast.error('Ese dominio de correo no es válido. Usa un correo real para registrarte.');
        return;
      }
    }

    setLoading(true);

    try {
      if (mode === 'register') {
        const { data: domainBlocked, error: domainCheckError } = await supabase.rpc(
          'is_email_domain_blocked',
          { p_email: email },
        );
        if (domainCheckError) {
          console.error('[Auth] Error verificando dominio de email:', domainCheckError);
        } else if (domainBlocked) {
          toast.error('Ese dominio de correo no está permitido (es un proveedor de correos temporales o de prueba). Usa un correo real.');
          setLoading(false);
          return;
        }

        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { display_name: name.trim() },
            emailRedirectTo: window.location.origin,
          },
        });

        if (error) throw error;

        toast.success('¡Cuenta creada! Revisa tu email para confirmar tu cuenta.');
        if (wantsResellerUpgrade) setResellerSignupDone(true);
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast.success('¡Bienvenido de vuelta!');
      }
    } catch (err: any) {
      console.error('[Auth] Error:', err);
      // Supabase Auth generaliza cualquier error de un trigger sobre auth.users
      // (como el que bloquea dominios de correo temporales) a este mensaje
      // genérico, sin exponer el motivo real — lo traducimos acá.
      const message = err?.message === 'Database error saving new user'
        ? 'No pudimos crear la cuenta con ese correo. Verificá que sea un correo real (no uno temporal) e intentá de nuevo.'
        : err.message || 'Error de autenticación';
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const handleOAuthSignIn = async (provider: 'google' | 'apple') => {
    const { error } = await lovable.auth.signInWithOAuth(provider, {
      redirect_uri: window.location.origin,
    });
    if (error) {
      toast.error(`Error al iniciar sesión con ${provider === 'google' ? 'Google' : 'Apple'}`);
    }
  };

  if (user && (authLoading || redirecting)) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 bg-[#030303] text-white">
        <div className="w-full max-w-md glass rounded-2xl p-8 text-center">
          <Loader2 className="mx-auto mb-4 w-12 h-12 text-primary animate-spin" />
          <h1 className="text-2xl font-bold mb-2">Redirigiendo a la tienda...</h1>
          <p className="text-sm text-muted-foreground">
            Estamos preparando tu experiencia de compra. Un momento, por favor.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 relative">
      {/* Ambient */}
      <div className="absolute top-1/3 left-1/3 w-80 h-80 rounded-full bg-neon/5 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/3 right-1/3 w-60 h-60 rounded-full bg-gold/5 blur-[100px] pointer-events-none" />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md glass rounded-2xl p-8 relative z-10"
      >
        <Link to="/" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mb-6 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" />
          Volver
        </Link>

        <div className="flex items-center gap-2.5 mb-5">
          <img src={logo} alt="Vortex Streaming" className="w-9 h-9 rounded-lg object-contain" />
          <div className="leading-tight">
            <div className="font-display font-bold text-sm">VORTEX</div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Streaming</div>
          </div>
        </div>

        <h1 className="font-display font-bold text-2xl mb-1">
          {mode === 'login' ? 'Bienvenido de vuelta' : 'Crear cuenta'}
        </h1>
        <p className="text-sm text-muted-foreground mb-6">
          {mode === 'login'
            ? 'Ingresa tus credenciales para acceder.'
            : 'Regístrate para empezar a comprar.'}
        </p>

        {resellerSignupDone ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-secondary/60 p-4 text-sm text-muted-foreground leading-relaxed">
              Tu cuenta se creó como <span className="text-foreground font-medium">cliente particular</span>. Para
              activarla como <span className="text-foreground font-medium">reseller</span> con los precios
              especiales, escríbenos por WhatsApp.
            </div>
            <a
              href={getWhatsAppUrl(getResellerUpgradeMessage(email), whatsappNumber)}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2.5 rounded-xl gradient-neon text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-2"
            >
              <MessageCircle className="w-4 h-4" />
              Escribir por WhatsApp
            </a>
          </div>
        ) : (
        <>
        {/* Social Sign In */}
        <div className="flex gap-3 mb-4">
          <button
            type="button"
            onClick={() => handleOAuthSignIn('google')}
            className="flex-1 py-2.5 rounded-xl bg-secondary border border-border text-sm font-medium flex items-center justify-center gap-2 hover:bg-secondary/80 transition-colors"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
            Google
          </button>
          <button
            type="button"
            onClick={() => handleOAuthSignIn('apple')}
            className="flex-1 py-2.5 rounded-xl bg-secondary border border-border text-sm font-medium flex items-center justify-center gap-2 hover:bg-secondary/80 transition-colors"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
              <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.53 4.08zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/>
            </svg>
            Apple
          </button>
        </div>

        <div className="flex items-center gap-3 mb-4">
          <div className="h-px flex-1 bg-border" />
          <span className="text-xs text-muted-foreground">o</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <AnimatePresence mode="wait">
            {mode === 'register' && (
              <motion.div
                key="name"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
              >
                 <label htmlFor="auth-fullname" className="text-xs font-medium text-muted-foreground mb-1.5 block">Nombre completo</label>
                 <div className="relative">
                   <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                   <input
                     id="auth-fullname"
                     type="text"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="Tu nombre completo"
                    required
                    minLength={2}
                    pattern="[\p{L} ]+"
                    autoComplete="name"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-neon focus:outline-none focus:ring-1 focus:ring-neon transition-colors"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div>
            <label htmlFor="auth-email" className="text-xs font-medium text-muted-foreground mb-1.5 block">Email</label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="tu@email.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-neon focus:outline-none focus:ring-1 focus:ring-neon transition-colors"
              />
            </div>
          </div>

          <div>
            <label htmlFor="auth-password" className="text-xs font-medium text-muted-foreground mb-1.5 block">Contraseña</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-secondary text-sm border border-border focus:border-neon focus:outline-none focus:ring-1 focus:ring-neon transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div className="space-y-2">
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  id="terms-checkbox"
                  checked={termsAccepted}
                  onChange={e => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-primary cursor-pointer shrink-0"
                />
                <label htmlFor="terms-checkbox" className="text-xs text-muted-foreground leading-relaxed">
                  He leído y acepto los{' '}
                  <TermsDialog>
                    <button type="button" className="neon-text hover:underline font-medium">
                      Términos y Condiciones
                    </button>
                  </TermsDialog>
                </label>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl gradient-neon text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {loading ? 'Cargando...' : mode === 'login' ? 'Iniciar Sesión' : 'Registrarse'}
          </button>
        </form>

        <p className="text-xs text-center text-muted-foreground mt-6">
          {mode === 'login' ? '¿No tienes cuenta?' : '¿Ya tienes cuenta?'}{' '}
          <button
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setName('');
            }}
            className="neon-text hover:underline font-medium"
          >
            {mode === 'login' ? 'Regístrate' : 'Inicia Sesión'}
          </button>
        </p>
        </>
        )}
      </motion.div>
    </div>
  );
};

export default AuthPage;
