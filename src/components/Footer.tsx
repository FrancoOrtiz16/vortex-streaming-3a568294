import { Link } from 'react-router-dom';
import { TermsDialog } from '@/components/TermsDialog';
import { ResellerDemoDialog } from '@/components/ResellerDemoDialog';

const Footer = () => (
  <footer className="border-t border-border py-8 mt-12">
    <div className="container mx-auto px-4 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
      <div className="flex items-center gap-2">
        <img
          src="/apple-touch-icon.png"
          alt="Vortex Streaming"
          className="w-6 h-6 rounded-md object-cover"
        />
        <span className="font-display font-bold italic text-[17px] leading-[26px]">
          <span className="neon-text">Vortex</span> <span className="gold-text">Streaming</span>
        </span>
      </div>
      <div className="flex flex-col items-center md:items-end gap-1">
        <nav aria-label="Catálogo" className="flex gap-4 text-xs">
          <Link to="/streaming" className="hover:text-primary transition-colors underline underline-offset-2">
            Cuentas de streaming
          </Link>
          <Link to="/gaming" className="hover:text-primary transition-colors underline underline-offset-2">
            Recargas de juegos
          </Link>
        </nav>
        <p>© 2026 Vortex Streaming. Todos los derechos reservados.</p>
        <div className="flex items-center gap-3">
          <ResellerDemoDialog>
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-primary transition-colors underline underline-offset-2"
            >
              Precios para Resellers
            </button>
          </ResellerDemoDialog>
          <TermsDialog>
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-primary transition-colors underline underline-offset-2"
            >
              Términos y Condiciones
            </button>
          </TermsDialog>
        </div>
      </div>
    </div>
  </footer>
);
export default Footer;
