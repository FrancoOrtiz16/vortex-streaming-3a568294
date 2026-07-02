import { createRoot } from "react-dom/client";
import "./lib/responsiveInit";
import "./index.css";
import App from "./App.tsx";
import { registerServiceWorker } from "./lib/registerServiceWorker";

createRoot(document.getElementById("root")!).render(<App />);

registerServiceWorker();

