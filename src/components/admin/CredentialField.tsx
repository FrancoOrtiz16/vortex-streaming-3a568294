import { useState } from 'react';
import { Check, Copy, type LucideIcon } from 'lucide-react';

interface CredentialFieldProps {
  icon?: LucideIcon;
  label?: string;
  value: string;
  mask?: boolean;
}

export function CredentialField({ icon: Icon, label, value, mask }: CredentialFieldProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="cred-field">
      {Icon && <Icon className="w-3.5 h-3.5 text-white/30 shrink-0" />}
      {label && <span className="text-[10.5px] text-white/40 shrink-0">{label}</span>}
      <span className="cred-value">{mask ? '••••••••' : value}</span>
      <button type="button" onClick={handleCopy} className="icon-btn" style={{ width: 22, height: 22 }} aria-label="Copiar">
        {copied ? <Check className="w-3 h-3 text-[var(--admin-green)]" /> : <Copy className="w-3 h-3" />}
      </button>
    </div>
  );
}
