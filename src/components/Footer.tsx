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
      <p>© 2026 Vortex Streaming. Todos los derechos reservados.</p>
    </div>
  </footer>
);
export default Footer;
