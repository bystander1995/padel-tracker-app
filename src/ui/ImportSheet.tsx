import { useState } from 'react';
import { formatDate } from '../domain/dates';
import { commitCsv, commitJson, ImportError, previewCsv, previewJson, type CsvPreview, type JsonImportMode, type JsonPreview, type SkippedRow } from '../data/importer';
import { Sheet, useToast } from './components';
import { db } from './hooks';

function Skipped({ title, rows }: { title: string; rows: SkippedRow[] }) {
  if (!rows.length) return null;
  return (
    <details>
      <summary>{title} ({rows.length})</summary>
      <ul className="small" style={{ paddingLeft: 18, margin: '4px 0 8px' }}>
        {rows.slice(0, 200).map((r, i) => (
          <li key={i}>
            <span className="mono">{typeof r.line === 'number' ? `Row ${r.line}` : r.line}</span>: {r.reason}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ImportSheet({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [paste, setPaste] = useState('');
  const [preview, setPreview] = useState<CsvPreview | JsonPreview | null>(null);
  const [mode, setMode] = useState<JsonImportMode>('merge');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(text: string, filename = '') {
    setError(null);
    setPreview(null);
    try {
      const looksJson = filename.toLowerCase().endsWith('.json') || /^\s*\{/.test(text);
      setPreview(looksJson ? await previewJson(db(), text) : await previewCsv(db(), text));
    } catch (e) {
      setError(e instanceof ImportError ? e.message : `Could not read that: ${(e as Error).message}`);
    }
  }

  async function commit() {
    if (!preview) return;
    setBusy(true);
    try {
      if (preview.kind === 'csv') {
        const n = await commitCsv(db(), preview);
        toast({ text: `Imported ${n} matches (snapshot saved first)` });
      } else {
        await commitJson(db(), preview, mode);
        toast({ text: mode === 'replace' ? 'Data replaced from backup (snapshot saved first)' : 'Backup merged (snapshot saved first)' });
      }
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const canCommit =
    preview &&
    (preview.kind === 'csv' ? preview.toAdd.length > 0 : mode === 'replace' ? true : preview.toAdd.length + preview.toUpdate.length > 0);

  return (
    <Sheet title="Import" onClose={onClose}>
      {!preview && (
        <>
          <p className="small muted">
            Choose a Padel Performance backup (.json) or a CSV exported from Google Sheets. Dates are read as UK format (DD/MM/YYYY).
            Nothing changes until you confirm, and a snapshot is saved first.
          </p>
          <label className="pill primary" style={{ width: '100%', marginBottom: 14 }}>
            Choose file…
            <input
              type="file"
              accept=".json,.csv,.tsv,.txt,application/json,text/csv"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) await load(await f.text(), f.name);
                e.target.value = '';
              }}
            />
          </label>
          <div className="field">
            <label htmlFor="paste">…or paste rows from a spreadsheet</label>
            <textarea
              id="paste"
              rows={6}
              placeholder={'Date\tHours\tSets Played\tSets Won\tAvg Opponent\tAvg Personal\n03/02/2025\t1.5\t3\t2\t4.5\t7'}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              className="mono small"
            />
            <span className="small muted">Include the header row. Without one, columns are read as: date, sets played, sets won, hours, opponent, personal, partner, notes.</span>
          </div>
          <button className="pill" style={{ width: '100%' }} disabled={!paste.trim()} onClick={() => void load(paste)}>
            Preview pasted rows
          </button>
        </>
      )}
      {error && <p className="errors" role="alert">{error}</p>}
      {preview?.kind === 'csv' && (
        <div>
          {!preview.headerDetected && <p className="banner info small">No header row found — using the default column order.</p>}
          <div className="grid3" style={{ margin: '12px 0' }}>
            <div className="stat"><span className="label">New</span><span className="value">{preview.toAdd.length}</span></div>
            <div className="stat"><span className="label">Duplicates</span><span className="value">{preview.duplicates.length}</span><span className="sub">skipped</span></div>
            <div className="stat"><span className="label">Invalid</span><span className="value">{preview.invalid.length}</span><span className="sub">skipped</span></div>
          </div>
          <Skipped title="Invalid rows" rows={preview.invalid} />
          <Skipped title="Duplicates" rows={preview.duplicates} />
          <Skipped title="Adjusted values" rows={preview.warnings} />
          {preview.toAdd.length > 0 && (
            <p className="small muted">
              First new match: {formatDate(preview.toAdd[0]!.date)} · {preview.toAdd[0]!.setsWon}–{preview.toAdd[0]!.setsPlayed - preview.toAdd[0]!.setsWon}
            </p>
          )}
        </div>
      )}
      {preview?.kind === 'json' && (
        <div>
          <p className="small muted">
            Backup{preview.exportedAt ? ` from ${new Date(preview.exportedAt).toLocaleString('en-GB')}` : ''} · schema v{preview.sourceSchemaVersion}
            {preview.sourceSchemaVersion < preview.incoming.schemaVersion ? ' (will be upgraded)' : ''}
          </p>
          <div className="seg" role="group" aria-label="Import mode" style={{ margin: '8px 0 12px' }}>
            <button type="button" aria-pressed={mode === 'merge'} onClick={() => setMode('merge')}>Merge</button>
            <button type="button" aria-pressed={mode === 'replace'} onClick={() => setMode('replace')}>Replace</button>
          </div>
          {mode === 'merge' ? (
            <div className="grid3" style={{ marginBottom: 12 }}>
              <div className="stat"><span className="label">New</span><span className="value">{preview.toAdd.length}</span>{preview.toUpdate.length > 0 && <span className="sub">+{preview.toUpdate.length} updated</span>}</div>
              <div className="stat"><span className="label">Duplicates</span><span className="value">{preview.duplicates.length}</span><span className="sub">skipped</span></div>
              <div className="stat"><span className="label">Invalid</span><span className="value">{preview.invalid.length}</span><span className="sub">skipped</span></div>
            </div>
          ) : (
            <p className="banner small" style={{ marginBottom: 12 }}>
              Replace all current data ({preview.currentCount} matches) with this backup ({preview.replaceCount} matches). A snapshot of your current data is saved first.
            </p>
          )}
          <Skipped title="Invalid" rows={preview.invalid} />
          {mode === 'merge' && <Skipped title="Duplicates" rows={preview.duplicates} />}
        </div>
      )}
      {preview && (
        <div className="row" style={{ marginTop: 12 }}>
          <button className="pill ghost" onClick={() => setPreview(null)}>Back</button>
          <button className={`pill ${preview.kind === 'json' && mode === 'replace' ? 'danger' : 'primary'}`} style={{ flex: 1 }} disabled={!canCommit || busy} onClick={() => void commit()}>
            {preview.kind === 'csv' ? `Import ${preview.toAdd.length} matches` : mode === 'replace' ? 'Replace my data' : 'Merge backup'}
          </button>
        </div>
      )}
    </Sheet>
  );
}
