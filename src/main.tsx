import { createRoot } from "react-dom/client";
import "./lib/responsiveInit";
import "./index.css";
import App from "./App.tsx";
import { registerServiceWorker } from "./lib/registerServiceWorker";
import { installZoomRepaintFix } from "./lib/zoomRepaintFix";

createRoot(document.getElementById("root")!).render(<App />);

registerServiceWorker();
installZoomRepaintFix();

