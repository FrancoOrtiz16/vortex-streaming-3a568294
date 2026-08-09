import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';

interface AdminDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  context?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Slide-over panel used instead of a centered modal for record edition —
 * the list behind it stays visible, so context isn't lost mid-edit.
 */
export function AdminDrawer({ open, onOpenChange, title, context, footer, children }: AdminDrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="admin-drawer !w-[420px] !max-w-full p-0 gap-0 border-0 shadow-none"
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
  title: string;
  children: ReactNode;
}

export function DrawerSection({ icon: Icon, title, children }: DrawerSectionProps) {
  return (
    <div className="fs">
      <div className="fs-head">
        {Icon && <Icon className="w-3.5 h-3.5" />}
        <span>{title}</span>
      </div>
      <div className="fs-grid">{children}</div>
    </div>
  );
}

export function DrawerField({ label, full, children }: { label: string; full?: boolean; children: ReactNode }) {
  return (
    <div className={full ? 'full' : undefined}>
      <label>{label}</label>
      {children}
    </div>
  );
}
