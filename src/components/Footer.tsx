import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { TermsDialog } from '@/components/TermsDialog';
import { openCookieSettings } from '@/lib/cookieConsent';

const linkClass = 'hover:text-white transition-colors';

/** Enlace a una sección de la home: Index hace el scroll al montar (state.scrollTo). */
const HomeSectionLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to="/" state={{ scrollTo: to }} className={linkClass}>
    {children}
  </Link>
);

const Footer = () => (
  <footer className="border-t border-border bg-[#080b12] pt-12 pb-8 mt-12">
    <div className="container mx-auto px-4">
      <div className="grid grid-cols-2 gap-8 md:grid-cols-[1.6fr_1fr_1fr_1fr] text-sm text-muted-foreground">
        <div className="col-span-2 md:col-span-1">
          <Link to="/" className="inline-flex items-center gap-2">
            <img
              src="/apple-touch-icon.png?v=2"
              alt="Vortex"
              className="w-8 h-8 rounded-lg object-cover"
            />
            <span className="font-display font-bold italic text-[17px] leading-[26px]">
              <span className="text-foreground">VORTEX</span><span className="neon-text brand-tag ml-[0.28em]" aria-hidden="true" />
            </span>
          </Link>
          <p className="mt-3 max-w-xs">
            Catálogo digital y recargas en Venezuela, con pago en bolívares o dólares.
          </p>
        </div>

        <nav aria-label="Tienda">
          <h4 className="mb-3 text-sm font-semibold text-foreground">Tienda</h4>
          <ul className="grid gap-2">
            <li><Link to="/streaming" className={linkClass}>Planes y perfiles</Link></li>
            <li><Link to="/gaming" className={linkClass}>Recargas de juegos</Link></li>
          </ul>
        </nav>

        <nav aria-label="Ayuda">
          <h4 className="mb-3 text-sm font-semibold text-foreground">Ayuda</h4>
          <ul className="grid gap-2">
            <li><HomeSectionLink to="how-it-works">Cómo funciona</HomeSectionLink></li>
            <li><HomeSectionLink to="ayuda">Preguntas frecuentes</HomeSectionLink></li>
          </ul>
        </nav>

        <nav aria-label="Vortex">
          <h4 className="mb-3 text-sm font-semibold text-foreground">Vortex</h4>
          <ul className="grid gap-2">
            <li><Link to="/hazte-reseller" className={linkClass}>Precios para Resellers</Link></li>
            <li>
              <TermsDialog>
                <button type="button" className={linkClass}>
                  Términos y Condiciones
                </button>
              </TermsDialog>
            </li>
            <li>
              <button type="button" onClick={openCookieSettings} className={linkClass}>
                Cookies
              </button>
            </li>
          </ul>
        </nav>
      </div>

      <div className="mt-10 border-t border-border pt-5 text-xs text-muted-foreground">
        © 2026 Vortex. Todos los derechos reservados.
      </div>
    </div>
  </footer>
);
export default Footer;
