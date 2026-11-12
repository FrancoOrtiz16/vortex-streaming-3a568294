import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Toaster as Sonner, toast } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/** Mismo corte que la barra inferior (MobileTabBar): hasta 1060 px. */
const TAB_BAR_QUERY = "(max-width: 1060px)";

const useHasTabBar = () => {
  const [match, setMatch] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(TAB_BAR_QUERY).matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia(TAB_BAR_QUERY);
    const onChange = () => setMatch(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return match;
};

/**
 * Notificaciones de la tienda.
 *
 * En celular y tablet salen arriba, justo debajo de la cabecera: abajo
 * tapaban la barra inferior (Carrito, Cuenta) y el botón de WhatsApp, que es
 * justo donde el cliente toca después de añadir algo. Arriba no estorban y
 * se descartan deslizándolas hacia arriba. Se muestran como máximo 2 a la
 * vez y duran 3 s. En computadora siguen abajo a la derecha.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();
  const hasTabBar = useHasTabBar();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      position={hasTabBar ? "top-center" : "bottom-right"}
      visibleToasts={hasTabBar ? 2 : 3}
      duration={hasTabBar ? 3000 : 4000}
      gap={8}
      // Debajo de la cabecera y la franja de la tasa (~95 px).
      offset={hasTabBar ? { top: 104 } : 24}
      mobileOffset={{ top: "calc(env(safe-area-inset-top, 0px) + 104px)", left: 12, right: 12 }}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-2xl group-[.toaster]:border group-[.toaster]:border-[#283042] group-[.toaster]:bg-[rgba(15,19,27,0.97)] group-[.toaster]:px-4 group-[.toaster]:py-3 group-[.toaster]:text-[13px] group-[.toaster]:text-white group-[.toaster]:shadow-[0_18px_40px_-18px_rgba(0,0,0,0.9)] group-[.toaster]:backdrop-blur-md",
          title: "group-[.toast]:font-semibold group-[.toast]:leading-snug",
          description: "group-[.toast]:text-[12px] group-[.toast]:text-[#98a1b3]",
          success: "group-[.toaster]:[&_[data-icon]]:text-[#4ade80]",
          error: "group-[.toaster]:border-[rgba(244,63,94,0.45)] group-[.toaster]:[&_[data-icon]]:text-[#fb7185]",
          warning: "group-[.toaster]:[&_[data-icon]]:text-[#e0ae3e]",
          info: "group-[.toaster]:[&_[data-icon]]:text-[#5aaeff]",
          actionButton: "group-[.toast]:rounded-lg group-[.toast]:bg-[#1a8cff] group-[.toast]:text-white",
          cancelButton: "group-[.toast]:rounded-lg group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
          closeButton: "group-[.toast]:border-[#283042] group-[.toast]:bg-[#151a24] group-[.toast]:text-[#98a1b3]",
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
