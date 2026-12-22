import { Check, Copy } from 'lucide-react';
import { useRef, useState } from 'react';
import { useStore } from '../state/store';

/** Shows a new random password once, with a button to copy it. */
export function PasswordNote({ name, password, onClose }: { name: string; password: string; onClose: () => void }) {
  const { t } = useStore();
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLElement>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      // No clipboard (for example over plain http): select it, so it can be copied by hand.
      if (code.current) window.getSelection()?.selectAllChildren(code.current);
    }
  };

  return (
    <div className="password-note" role="status">
      <p>{t('accounts.password.for', { name })}</p>
      <code ref={code}>{password}</code>
      <p className="field-hint">{t('accounts.password.once')}</p>
      <div className="button-row">
        <button type="button" className="btn btn-primary" onClick={copy}>
          {copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
          {copied ? t('accounts.password.copied') : t('accounts.password.copy')}
        </button>
        <button type="button" className="btn" onClick={onClose}>{t('common.close')}</button>
      </div>
    </div>
  );
}
