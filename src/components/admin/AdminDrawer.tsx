import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle, SheetDescription, SheetTrigger } from '@/components/ui/sheet';

interface AdminDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  trigger?: ReactNode;
  context?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Slide-over panel used instead of a centered modal for record edition —
 * the list behind it stays visible, so context isn't lost mid-edit.
 */
export function AdminDrawer({ open, onOpenChange, title, trigger, context, footer, children }: AdminDrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {trigger && <SheetTrigger asChild>{trigger}</SheetTrigger>}
      <SheetContent
        side="right"
        className="admin-drawer !w-[480px] !max-w-full p-0 gap-0 border-0 shadow-none sm:!max-w-[480px]"
      >
        <div className="dh">
          <SheetTitle className="dh-title" asChild>
            <div>{title}</div>
          </SheetTitle>
          {context && (
            <SheetDescription className="dh-context" asChild>
              <div>{context}</div>
            </SheetDescription>
          )}
        </div>
        <div className="db">{children}</div>
        {footer && <div className="df">{footer}</div>}
      </SheetContent>
    </Sheet>
  );
}

interface DrawerSectionProps {
  icon?: LucideIcon;
  title: ReactNode;
  /** Dato corto a la derecha del título (ej. un teléfono o un contador). */
  aside?: ReactNode;
  children: ReactNode;
}

export function DrawerSection({ icon: Icon, title, aside, children }: DrawerSectionProps) {
  return (
    <div className="fs">
      <div className="fs-head">
        {Icon && (
          <span className="fs-icon" aria-hidden="true">
            <Icon className="w-4 h-4" />
          </span>
        )}
        <span>{title}</span>
        {aside && <span className="ml-auto truncate pl-2 font-sans text-xs font-medium text-[#647086]">{aside}</span>}
      </div>
      <div className="fs-grid">{children}</div>
    </div>
  );
}

export function DrawerField({ label, full, children }: { label: ReactNode; full?: boolean; children: ReactNode }) {
  return (
    <div className={full ? 'full' : undefined}>
      {label ? <label>{label}</label> : null}
      {children}
    </div>
  );
}
