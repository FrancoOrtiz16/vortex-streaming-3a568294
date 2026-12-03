import { createRoot } from "react-dom/client";
import "./lib/responsiveInit";
import "./index.css";
import App from "./App.tsx";
import { installAppVersionSync } from "./lib/appVersionSync";
import { registerServiceWorker } from "./lib/registerServiceWorker";
import { installZoomRepaintFix } from "./lib/zoomRepaintFix";
import { installChunkLoadRecovery, clearChunkLoadRecoveryFlag } from "./lib/chunkLoadRecovery";

installChunkLoadRecovery();

// Datos estructurados del HTML pregenerado para buscadores (ver
// src/plugins/seoPrerenderPlugin.ts): desde acá cada página pone los suyos.
document.querySelectorAll("script.vx-seo-ld").forEach((el) => el.remove());

createRoot(document.getElementById("root")!).render(<App />);

// Si llegamos hasta acá, el bundle actual cargó bien — habilita de nuevo la
// auto-recarga por si el próximo deploy vuelve a dejar un chunk desactualizado.
clearChunkLoadRecoveryFlag();

registerServiceWorker();
installAppVersionSync();
installZoomRepaintFix();

