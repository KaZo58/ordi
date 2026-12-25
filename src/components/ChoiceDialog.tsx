import { X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useStore } from '../state/store';

/** Small window with a few options. `children` gets the id of the title to label the options with. */
export function ChoiceDialog({ title, subtitle, onClose, children, footer }: {
  title: string;
  subtitle: string;
  onClose: () => void;
  children: (titleId: string) => ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useStore();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // Closing it before it disappears gives the focus back to the button that opened it.
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="choice-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // The dialog itself is only hit outside of its content.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="choice-content">
        <header className="choice-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            <p className="muted small">{subtitle}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('common.close')}>
            <X size={22} aria-hidden="true" />
          </button>
        </header>
        <div className="choice-body">{children(titleId)}</div>
        {footer && <footer className="choice-foot">{footer}</footer>}
      </div>
    </dialog>
  );
}
