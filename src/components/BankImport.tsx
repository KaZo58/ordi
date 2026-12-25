import { FileUp, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Transaction } from '../lib/bank';
import { StatementError, mergeTransactions, readStatement, type StatementProblem } from '../lib/statement';
import { useStore } from '../state/store';

/** Reads transactions from files, for everyone without a connected bank. */
export function BankImport({ imported, onChange }: { imported: Transaction[]; onChange: (list: Transaction[]) => void }) {
  const { t, fmt, settings } = useStore();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<{ file: string; kind: StatementProblem }[]>([]);

  const read = async (files: File[]) => {
    if (files.length === 0) return;
    setBusy(true);
    const failed: typeof problems = [];
    let list = imported;
    for (const file of files) {
      try {
        list = mergeTransactions(list, await readStatement(file, settings.currency));
      } catch (error) {
        failed.push({ file: file.name, kind: error instanceof StatementError ? error.kind : 'unknown' });
      }
    }
    setProblems(failed);
    onChange(list);
    setBusy(false);
  };

  return (
    <section className="card" aria-labelledby="import-title">
      <h2 className="card-title" id="import-title">{t('import.title')}</h2>
      <p>{t('import.text')}</p>
      <p className="field-hint">{t('import.private')}</p>
      {/* No `accept`: phones know many different types for these files and would grey some out. */}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          void read(files);
        }}
      />
      {imported.length > 0 && (
        <p className="import-result" role="status">
          {t('import.result', {
            count: imported.length, from: fmt.date(imported[imported.length - 1].date), to: fmt.date(imported[0].date),
          })}
        </p>
      )}
      {problems.map(({ file, kind }) => (
        <p key={file} className="field-error" role="alert">{file}: {t(`import.error.${kind}`)}</p>
      ))}
      <div className="button-row">
        <button className="btn btn-primary" disabled={busy} onClick={() => input.current?.click()}>
          <FileUp size={18} aria-hidden="true" />
          {t(busy ? 'import.busy' : imported.length > 0 ? 'import.more' : 'import.choose')}
        </button>
        {imported.length > 0 && (
          <button className="btn" onClick={() => { onChange([]); setProblems([]); }}>
            <X size={18} aria-hidden="true" />
            {t('import.clear')}
          </button>
        )}
      </div>
    </section>
  );
}
