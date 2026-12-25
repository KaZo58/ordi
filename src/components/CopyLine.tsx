import { Check, Copy } from 'lucide-react';
import { useRef, useState } from 'react';
import { useStore } from '../state/store';

/** A text to be entered somewhere else, with a button that copies it. */
export function CopyLine({ label, value }: { label: string; value: string }) {
  const { t } = useStore();
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLElement>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (for example over plain http): select it, so it can be copied by hand.
      if (code.current) window.getSelection()?.selectAllChildren(code.current);
    }
  };

  return (
    <div className="copy-line">
      <span className="label">{label}</span>
      <code ref={code} className="code-line">{value}</code>
      <button type="button" className="icon-btn" onClick={copy} aria-label={`${t(copied ? 'common.copied' : 'common.copy')}: ${label}`}>
        {copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}
