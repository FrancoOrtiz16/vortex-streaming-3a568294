import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Estilo común de las ventanas flotantes de la web (Dialog y AlertDialog).
 * Capa z-[10050]: por encima de la barra inferior (60), el botón de WhatsApp
 * (9999) y el aviso de cookies (10000); los menús que se abren dentro
 * (select, popover, dropdown, tooltip) van en z-[10100].
 * Celular: hoja que sube desde abajo, a todo el ancho, con tirador arriba.
 * Computadora (sm+): ventana centrada con zoom suave.
 * Cada ventana puede ajustar ancho/padding con className (tailwind-merge
 * resuelve los conflictos a favor de lo que se pase).
 */
export const DIALOG_OVERLAY_CLASS =
  "fixed inset-0 z-[10050] bg-[#02040a]/75 backdrop-blur-[3px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0";

export const DIALOG_CONTENT_CLASS = [
  "fixed z-[10050] grid w-full gap-4 border border-[#283042] bg-[linear-gradient(180deg,#10141d_0%,#0a0d14_100%)] text-white shadow-[0_30px_80px_rgba(0,0,0,0.6)] duration-300 ease-out",
  // celular: hoja inferior
  "inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto rounded-t-[24px] px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-7",
  "before:absolute before:left-1/2 before:top-2.5 before:h-1 before:w-10 before:-translate-x-1/2 before:rounded-full before:bg-white/15",
  "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom data-[state=closed]:fade-out-0",
  // computadora: ventana centrada
  "sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:max-h-[88vh] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[22px] sm:p-6 sm:before:hidden",
  "sm:data-[state=open]:slide-in-from-bottom-4 sm:data-[state=closed]:slide-out-to-bottom-4 sm:data-[state=open]:zoom-in-[0.97] sm:data-[state=closed]:zoom-out-[0.97] sm:data-[state=open]:fade-in-0",
].join(" ");

export const DIALOG_CLOSE_CLASS =
  "absolute right-3.5 top-3.5 grid h-8 w-8 place-items-center rounded-[10px] border border-[#283042] bg-white/[0.03] text-[#98a1b3] transition hover:bg-white/[0.08] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff] disabled:pointer-events-none sm:right-4 sm:top-4";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      DIALOG_OVERLAY_CLASS,
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        DIALOG_CONTENT_CLASS,
        className,
      )}
      {...props}
    >
      {children}
      <DialogPrimitive.Close className={DIALOG_CLOSE_CLASS}>
        <X className="h-4 w-4" />
        <span className="sr-only">Cerrar</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-1.5 pr-8 text-left", className)} {...props} />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("font-display text-[19px] font-bold leading-tight tracking-tight text-white", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn("text-[13.5px] leading-relaxed text-[#98a1b3]", className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
