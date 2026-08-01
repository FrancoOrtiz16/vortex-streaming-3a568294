import logo from '@/assets/vortex-logo.png';

const Footer = () => (
  <footer className="mt-4 border-t" style={{ borderColor: 'hsl(220 15% 20%)' }}>
    <div className="vx-wrap flex flex-wrap items-center justify-between gap-4 py-6">
      <span className="flex items-center gap-2.5">
        <img src={logo} alt="Vortex Streaming" width={28} height={28} className="h-7 w-7 rounded-[8px] object-contain" />
        <span className="font-display text-[15px] font-bold italic tracking-tight">
          <span className="neon-text">Vortex</span> <span className="gold-text">Streaming</span>
        </span>
      </span>
      <span className="text-[12px]" style={{ color: 'var(--text-subtle)' }}>
        © 2026 Vortex Streaming. Todos los derechos reservados.
      </span>
    </div>
  </footer>
);

export default Footer;
