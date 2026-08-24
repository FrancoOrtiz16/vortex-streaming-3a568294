import { ArrowRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useServices } from '@/hooks/useServices';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerPrice from '@/hooks/useResellerPrice';
import { useAuth } from '@/hooks/useAuth';
import { getUserSubscriptions } from '@/integrations/supabase/subscriptions-helpers';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const normalizeServiceName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const CombosSection = () => {
  const { services } = useServices({ includeUnavailable: true });
  const { addItem } = useCart();
  const { convertToVES, formatMoney } = useCurrency();
  const { isReseller, getPrice } = useResellerPrice();
  const { user } = useAuth();

  const featuredCombo = useMemo(
    () => services.find(
      (service) => service.is_available && !service.is_upcoming && service.is_featured && service.category === 'Combos',
    ),
    [services],
  );

  const comboProduct = useMemo(
    () => featuredCombo ?? services.find(
      (service) => service.is_available && !service.is_upcoming && /prime.*video.*max|max.*prime.*video|prime video \+ max/i.test(service.name),
    ),
    [featuredCombo, services],
  );

  const upcomingCombo = useMemo(
    () => services.find(
      (service) => service.is_upcoming && service.category === 'Combos',
    ),
    [services],
  );

  const [includedServiceIds, setIncludedServiceIds] = useState<string[]>([]);

  useEffect(() => {
    if (!comboProduct) {
      setIncludedServiceIds([]);
      return;
    }
    let cancelled = false;
    supabase
      .from('combo_items')
      .select('included_service_id')
      .eq('combo_service_id', comboProduct.id)
      .order('sort_order')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error('[CombosSection] Error cargando combo_items:', error);
          setIncludedServiceIds([]);
          return;
        }
        setIncludedServiceIds((data || []).map((row: { included_service_id: string }) => row.included_service_id));
      });
    return () => { cancelled = true; };
  }, [comboProduct]);

  const [isComboOutOfStock, setIsComboOutOfStock] = useState(false);

  useEffect(() => {
    if (!comboProduct) {
      setIsComboOutOfStock(false);
      return;
    }
    let cancelled = false;
    supabase
      .rpc('get_combo_stock')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error('[CombosSection] Error cargando get_combo_stock:', error);
          setIsComboOutOfStock(false);
          return;
        }
        const comboStock = (data ?? []).find((row) => row.combo_service_id === comboProduct.id);
        // Si no hay fila para este combo (sin componentes matcheables en stock),
        // se asume disponible en vez de bloquear la compra por falta de datos.
        setIsComboOutOfStock((comboStock?.profiles_available ?? 1) <= 0);
      });
    return () => { cancelled = true; };
  }, [comboProduct]);

  // Los servicios incluidos se resuelven contra `services` (que incluye no
  // disponibles) para que un componente agotado siga aportando su precio de
  // inventario al cálculo de ahorro, en vez de desaparecer del cálculo.
  const includedServices = useMemo(
    () => includedServiceIds
      .map((id) => services.find((s) => s.id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s)),
    [includedServiceIds, services],
  );

  const comboEffectivePrice = comboProduct ? getPrice(comboProduct.id, comboProduct.price) : 0;
  const comboPriceUSD = comboEffectivePrice;
  const comboPriceVES = convertToVES(comboPriceUSD);
  const savingsUSD = useMemo(() => {
    if (!comboProduct || includedServices.length === 0) return 0;
    const totalPrice = includedServices.reduce((sum, s) => sum + getPrice(s.id, s.price), 0);
    return Math.max(0, totalPrice - comboEffectivePrice);
  }, [comboEffectivePrice, comboProduct, getPrice, includedServices]);
  const savingsVES = convertToVES(savingsUSD);

  // Si el cliente ya tiene este mismo combo activo, se le avisa antes de
  // dejarlo comprar otro de nuevo (igual que ProductCard hace para
  // productos sueltos vía el modal de "ya tienes esta suscripción").
  const [activeComboSubscription, setActiveComboSubscription] = useState<{ id: string; next_renewal?: string } | null>(null);

  useEffect(() => {
    if (!user?.id || !comboProduct) {
      setActiveComboSubscription(null);
      return;
    }
    let cancelled = false;
    getUserSubscriptions(user.id).then(({ data, error }) => {
      if (cancelled || error || !data) return;
      const comboKey = normalizeServiceName(comboProduct.name);
      const match = (data as Array<{ id: string; service_name: string; status: string; next_renewal?: string }>).find(
        (sub) => (sub.status === 'active' || sub.status === 'confirmed') && normalizeServiceName(sub.service_name || '') === comboKey,
      );
      setActiveComboSubscription(match ? { id: match.id, next_renewal: match.next_renewal } : null);
    });
    return () => { cancelled = true; };
  }, [user?.id, comboProduct]);

  const [ownershipWarningOpen, setOwnershipWarningOpen] = useState(false);

  // Alguno de los servicios que trae el combo puede exigir el correo del
  // cliente (services.requires_email) — igual que si se comprara suelto.
  // Sin esto, el combo se agregaba directo al carrito sin pedirlo nunca.
  const emailRequiredServices = useMemo(
    () => includedServices.filter((s) => s.requires_email),
    [includedServices],
  );

  const [emailPromptOpen, setEmailPromptOpen] = useState(false);
  const [emailPromptInput, setEmailPromptInput] = useState('');

  const addComboToCart = (email?: string) => {
    if (!comboProduct) return;

    addItem({
      id: comboProduct.id,
      name: comboProduct.name,
      description: comboProduct.description,
      price: comboEffectivePrice,
      category: comboProduct.category,
      image: comboProduct.image_url || '/placeholder.svg',
      badge: comboProduct.badge || undefined,
      duration_days: 30,
      cart_key: `${comboProduct.id}-30`,
      email: email || undefined,
    });

    toast.success(`${comboProduct.name} añadido al carrito`);
  };

  const proceedAfterOwnershipCheck = () => {
    if (emailRequiredServices.length > 0) {
      setEmailPromptInput('');
      setEmailPromptOpen(true);
      return;
    }

    addComboToCart();
  };

  const handleAddCombo = () => {
    if (!comboProduct || isComboOutOfStock) return;

    if (activeComboSubscription) {
      setOwnershipWarningOpen(true);
      return;
    }

    proceedAfterOwnershipCheck();
  };

  const handleConfirmBuyAnyway = () => {
    setOwnershipWarningOpen(false);
    proceedAfterOwnershipCheck();
  };

  const handleConfirmEmailPrompt = () => {
    const email = emailPromptInput.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error('Ingresa un correo válido');
      return;
    }
    setEmailPromptOpen(false);
    addComboToCart(email);
  };

  return (
    <section className="py-12">
      <div className="container mx-auto px-4">
        <div className="flex flex-col gap-6 lg:gap-8 lg:flex-row lg:items-end justify-between mb-8">
          <div>
            <span className="text-xs uppercase tracking-[0.3em] text-[#8f97b3]">COMBOS</span>
            <h2 className="mt-3 text-3xl md:text-4xl font-bold text-white leading-tight">
              Dos plataformas, { }
              <span
                style={{
                  fontFamily: 'Space Grotesk, sans-serif',
                  fontSize: 'inherit',
                  lineHeight: 'inherit',
                  color: '#DDAC3C',
                  fontWeight: 700,
                }}
              >
                un solo pago
              </span>
            </h2>
          </div>
          <div className="text-sm text-[#a4b1d7] max-w-xl">
            Elige el combo que más te convenga y recibe tus credenciales en 20–30 min. Todo con pago manual y precios claros en USD y Bs.
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-[1.45fr_0.9fr] gap-5 items-start">
          <div
            className="rounded-[16px] border p-5 sm:p-6 shadow-[0_20px_50px_rgba(0,0,0,0.35)]"
            style={{
              borderColor: '#5822b4',
              backgroundImage: 'radial-gradient(circle at top left, rgba(82, 50, 255, 0.16), transparent 24%), radial-gradient(circle at top right, rgba(79, 70, 229, 0.08), transparent 18%), linear-gradient(180deg, rgba(16, 8, 46, 0.94) 0%, rgba(10, 4, 26, 0.85) 40%, rgba(6, 4, 22, 0.98) 100%)',
              backgroundColor: '#04050f',
            }}
          >
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <span className="text-[11px] uppercase tracking-[0.4em] text-[#8f97b3]">Combo mensual</span>
                  <span className="inline-flex items-center rounded-full bg-[#1b2a56] px-3 py-1 text-[11px] font-semibold text-[#8dd8ff] uppercase tracking-[0.18em]">
                    NUEVO
                  </span>
                </div>

                <h3 className="text-2xl sm:text-3xl font-semibold text-white">{comboProduct?.name ?? 'Prime Video + Max'}</h3>
                <p className="mt-2 text-sm text-[#b8c0df] max-w-md">{comboProduct?.description ?? 'Dos plataformas en una sola compra, con entrega en 20–30 min.'}</p>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {includedServices.map((service) => (
                    <span
                      key={service.id}
                      className="rounded-full border border-[#6ba5fa] bg-[#0c1c3d] px-3 py-1 text-xs font-medium text-[#6ba5fa]"
                    >
                      {service.name}
                    </span>
                  ))}
                  {includedServices.length > 0 && !isComboOutOfStock && (
                    <span className="rounded-full border border-[#5a4316] bg-[#251b0d] px-3 py-1 text-xs font-semibold text-[#f8c348] shadow-[0_0_10px_rgba(248,195,72,0.5)]">
                      Ahorras ${savingsUSD.toFixed(2)} / {formatMoney(savingsVES, 'VES')}
                    </span>
                  )}
                  {isComboOutOfStock && (
                    <span className="rounded-full border border-red-500/50 bg-red-950/40 px-3 py-1 text-xs font-semibold text-red-400">
                      Agotado
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-1 lg:flex-col lg:items-end lg:justify-center lg:gap-3 lg:pt-0 lg:shrink-0">
                <div className="lg:text-right">
                  <div className="text-[30px] sm:text-[34px] font-semibold text-[#7dd3fc] leading-none drop-shadow-[0_0_18px_rgba(125,211,252,0.8)]">${comboPriceUSD.toFixed(2)}</div>
                  <div className="mt-1 text-sm text-[#ddac3c] drop-shadow-[0_0_12px_rgba(221,172,60,0.75)]">{formatMoney(comboPriceVES, 'VES')}</div>
                  {isReseller && comboProduct && comboEffectivePrice !== comboProduct.price && (
                    <div className="mt-2 text-[10px] font-bold uppercase tracking-[0.22em] text-[#a78bfa]">
                      PRECIO RESELLER
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleAddCombo}
                  disabled={!comboProduct || isComboOutOfStock}
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-[#6ba5fa] bg-[#06112b] px-6 py-2.5 text-sm font-semibold text-[#6ba5fa] shadow-[0_0_18px_rgba(106,165,250,0.35)] transition duration-200 hover:bg-[#0b1f48] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isComboOutOfStock ? 'Agotado' : 'Añadir'}
                  {!isComboOutOfStock && <ArrowRight className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-[32px] border border-[rgba(255,255,255,0.08)] bg-[#090a12] p-6 shadow-[0_20px_40px_rgba(0,0,0,0.25)]">
            {upcomingCombo ? (
              <>
                <div className="text-xs uppercase tracking-[0.35em] text-[#8f97b3]">PRÓXIMAMENTE</div>
                <h3 className="mt-4 text-xl font-semibold text-white">{upcomingCombo.name}</h3>
                <p className="mt-3 text-sm text-[#b8c0df]">{upcomingCombo.description || 'Combo en inventario pendiente de lanzamiento.'}</p>
                <div className="mt-6 rounded-2xl border border-[#2d3254] bg-white/5 p-4 text-sm text-[#c3caf8]">
                  Este combo está marcado como próximamente en inventario.
                </div>
              </>
            ) : (
              <>
                <div className="text-xs uppercase tracking-[0.35em] text-[#8f97b3]">PRÓXIMAMENTE</div>
                <h3 className="mt-4 text-xl font-semibold text-white">Combo Netflix + Spotify</h3>
                <p className="mt-3 text-sm text-[#b8c0df]">Escríbenos por WhatsApp y te avisamos cuando abra el stock.</p>
                <div className="mt-6 rounded-2xl border border-[#2d3254] bg-white/5 p-4 text-sm text-[#c3caf8]">
                  Disponible muy pronto. Mantente atento a nuestras historias y WhatsApp.
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <Dialog open={ownershipWarningOpen} onOpenChange={(open) => { if (!open) setOwnershipWarningOpen(false); }}>
        <DialogContent className="border-0 sm:rounded-2xl max-w-sm p-5" style={{ background: '#0d0d0f', color: '#fff' }}>
          <DialogTitle className="font-display font-bold text-white text-base leading-tight">
            Ya tienes este combo activo
          </DialogTitle>
          <DialogDescription className="text-xs text-white/50 mt-1">
            {comboProduct?.name} ya está activo en tu cuenta
            {activeComboSubscription?.next_renewal ? ` hasta ${new Date(activeComboSubscription.next_renewal).toLocaleDateString('es-VE')}` : ''}.
            Si compras uno nuevo, tendrás dos suscripciones del mismo combo.
          </DialogDescription>

          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleConfirmBuyAnyway}
              className="w-full py-3 rounded-xl font-semibold text-sm text-white transition-opacity hover:opacity-90 bg-[#6ba5fa]"
            >
              Comprar de todas formas
            </button>
            <button
              type="button"
              onClick={() => setOwnershipWarningOpen(false)}
              className="w-full py-3 rounded-xl font-semibold text-sm text-white/70 border border-white/10 hover:bg-white/5"
            >
              Cancelar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={emailPromptOpen} onOpenChange={(open) => { if (!open) setEmailPromptOpen(false); }}>
        <DialogContent className="border-0 sm:rounded-2xl max-w-sm p-5" style={{ background: '#0d0d0f', color: '#fff' }}>
          <DialogTitle className="font-display font-bold text-white text-base leading-tight">
            ¿Qué correo vas a usar?
          </DialogTitle>
          <DialogDescription className="text-xs text-white/50 mt-1">
            {emailRequiredServices.map((s) => s.name).join(' y ')} necesita tu correo para configurarlo dentro de este combo
            — ya sea porque se registra a tu nombre o porque se envía una invitación a esa dirección.
          </DialogDescription>

          <div className="mt-3">
            <Label htmlFor="combo-account-email-prompt" className="text-xs text-muted-foreground mb-1.5 block">
              Correo electrónico
            </Label>
            <Input
              id="combo-account-email-prompt"
              type="email"
              autoFocus
              value={emailPromptInput}
              onChange={(e) => setEmailPromptInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleConfirmEmailPrompt(); }}
              placeholder="tucorreo@ejemplo.com"
            />
          </div>

          <p className="mt-3 text-[11px] text-amber-300/80">
            Verifica bien tu correo: la cuenta se configura directo con esa dirección y no se puede revertir.
          </p>

          <button
            type="button"
            onClick={handleConfirmEmailPrompt}
            className="mt-4 w-full py-3 rounded-xl font-semibold text-sm text-white transition-opacity hover:opacity-90 bg-[#6ba5fa]"
          >
            Confirmar
          </button>
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default CombosSection;
