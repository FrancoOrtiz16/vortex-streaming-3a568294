import { createRoot } from "react-dom/client";
import "./lib/responsiveInit";
import "./index.css";
import App from "./App.tsx";

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(registrations => {
    registrations.forEach(reg => reg.unregister());
  });
}

createRoot(document.getElementById("root")!).render(<App />);

