// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _nativeReload = window.location.reload.bind(window.location);
window.location.reload = () => {
  console.warn('[Vortex] Auto-reload blocked');
};

import { createRoot } from "react-dom/client";
import "./lib/responsiveInit"; // 🎯 INICIPADOR RESPONSIVO - Carga ANTES que React
import "./lib/reloadCacheReset";
import App from "./App.tsx";
import "./index.css";

createRoot(document.getElementById("root")!).render(<App />);
