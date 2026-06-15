import { createRoot } from "react-dom/client";
import "./lib/responsiveInit";
import "./index.css";
import App from "./App.tsx";

window.location.reload = () => {
  console.warn('[Vortex] Auto-reload blocked');
};

createRoot(document.getElementById("root")!).render(<App />);
