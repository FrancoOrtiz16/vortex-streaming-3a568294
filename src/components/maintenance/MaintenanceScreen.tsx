import logo from '@/assets/vortex-logo.png';

const MaintenanceScreen = () => (
  <main
    className="min-h-screen flex flex-col items-center justify-center px-6 text-center"
    style={{ background: 'hsl(222, 47%, 3%)' }}
  >
    <img
      src={logo}
      alt="Vortex Streaming"
      width={112}
      height={112}
      className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl object-contain mb-6"
    />
    <h1 className="font-display font-bold text-2xl sm:text-3xl text-foreground">
      Estamos realizando mejoras
    </h1>
    <p className="mt-3 text-sm sm:text-base text-muted-foreground max-w-sm">
      Volvemos pronto.
    </p>
  </main>
);

export default MaintenanceScreen;