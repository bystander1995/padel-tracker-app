import { useState } from 'react';
import { commitImport, ImportError, planJsonImport, type ImportPlan } from '../../data/backup';
import { planCsvImport } from '../../data/csvImport';
import { useApp } from '../AppContext';

type Mode = 'merge' | 'replace';

const looksLikeJson = (text: string) => /^\s*[{[]/.test(text);

export function ImportPanel() {
  const { store, reload, toast } = useApp();
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('merge');
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showRows, setShowRows] = useState(false);

  const isJson = looksLikeJson(text);

  const preview = async (t = text, m = mode) => {
    setError(null);
    setPlan(null);
    if (!t.trim()) return;
    try {
      setPlan(looksLikeJson(t) ? await planJsonImport(store, t, m) : await planCsvImport(store, t));
    } catch (e) {
      setError(e instanceof ImportError ? e.message : `Could not read this: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const t = await f.text();
    setText(t);
    setFileName(f.name);
    await preview(t);
  };

  const confirm = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      await commitImport(store, plan);
      await reload();
      toast(plan.mode === 'replace' ? `Restored ${plan.toAdd.length} matches` : `Imported ${plan.toAdd.length} matches`);
      setPlan(null);
      setText('');
      setFileName(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const skipped = plan ? [...plan.invalid.map((r) => ({ ...r, kind: 'Invalid' })), ...plan.duplicates.map((r) => ({ ...r, kind: 'Duplicate' })), ...plan.warnings.map((r) => ({ ...r, kind: 'Note' }))].sort((a, b) => a.row - b.row) : [];

  return (
    <div>
      <p className="small muted">
        Import a Padel Performance backup (.json) or a CSV from Google Sheets. Dates are read as UK format (DD/MM/YYYY). A snapshot is taken before anything changes.
      </p>
      <div className="field">
        <label htmlFor="imp-file">Choose a file</label>
        <input id="imp-file" className="input" type="file" accept=".json,.csv,.tsv,.txt,application/json,text/csv,text/plain" onChange={(e) => void onFile(e.target.files?.[0])} />
      </div>
      <div className="field">
        <label htmlFor="imp-paste">…or paste rows (with the header row)</label>
        <textarea
          id="imp-paste"
          className="input mono small"
          rows={4}
          value={fileName ? '' : text}
          placeholder={fileName ? `Loaded ${fileName}` : 'Date	Hours	Sets played	Sets won	Avg opponent	Avg personal'}
          onChange={(e) => { setFileName(null); setText(e.target.value); setPlan(null); }}
        />
      </div>
      {isJson && (
        <div className="field">
          <div className="field-label">Backup restore</div>
          <div className="chips" role="group" aria-label="Restore mode">
            {(['merge', 'replace'] as const).map((m) => (
              <button key={m} type="button" className="chip" aria-pressed={mode === m} onClick={() => { setMode(m); void preview(text, m); }}>
                {m === 'merge' ? 'Merge with my data' : 'Replace my data'}
              </button>
            ))}
          </div>
        </div>
      )}
      {!fileName && (
        <button className="btn" disabled={!text.trim()} onClick={() => void preview()}>Preview import</button>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}

      {plan && (
        <div className="banner info" style={{ display: 'block', marginTop: 12 }} aria-live="polite">
          <strong>Preview</strong>
          {plan.mode === 'replace' ? (
            <p>Replace your {plan.replacingCount} current matches with <b>{plan.toAdd.length}</b> from this backup. {plan.invalid.length} invalid skipped.</p>
          ) : (
            <p><b>{plan.toAdd.length}</b> new · {plan.duplicates.length} duplicates skipped · {plan.invalid.length} invalid skipped{plan.goalsToAdd.length ? ` · ${plan.goalsToAdd.length} monthly targets` : ''}</p>
          )}
          {skipped.length > 0 && (
            <>
              <button className="btn ghost small" onClick={() => setShowRows((v) => !v)}>{showRows ? 'Hide' : 'Show'} row details ({skipped.length})</button>
              {showRows && (
                <table className="simple small">
                  <thead><tr><th>Row</th><th>Status</th><th>Reason</th></tr></thead>
                  <tbody>
                    {skipped.map((r, i) => (
                      <tr key={i}><td className="mono">{r.row}</td><td>{r.kind}</td><td>{r.reason}{r.raw ? <div className="muted mono">{r.raw}</div> : null}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
          <div className="btn-row" style={{ marginTop: 10 }}>
            <button className={`btn ${plan.mode === 'replace' ? 'danger' : 'primary'}`} disabled={busy || (plan.mode === 'merge' && !plan.toAdd.length && !plan.goalsToAdd.length)} onClick={() => void confirm()}>
              {plan.mode === 'replace' ? 'Replace my data' : `Import ${plan.toAdd.length} matches`}
            </button>
            <button className="btn ghost" onClick={() => setPlan(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
