import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { GameDetail, ImportMode, PlayerIdentity } from '@war-machines/shared';
import { errorText, get } from '../../lib/api.js';
import { useApp } from '../../lib/app-state.js';
import { REJECTION_INFO, REJECTION_LABELS, pct, plural } from '../../lib/format.js';
import { Link } from '../../lib/router.js';
import { RulesChangedNotice, locatorText, modesText, uploadDeadlineText } from '../../components/Rules.js';
import { Explained, InfoTip } from '../../components/InfoTip.js';
import {
  buildPreview,
  newImportToken,
  parseFile,
  sendImport,
  type ImportOutcome,
  type ImportPreview,
  type ImportProgress,
  type ParsedFile,
} from './importer.js';

type Phase = 'idle' | 'parsing' | 'preview' | 'sending' | 'done' | 'failed';

/** One preview number; hovering anywhere on the box shows its explanation. */
function PreviewStat({ label, value, info }: { label: string; value: number; info: string }) {
  return (
    <div data-tip-host="">
      <dt>
        {label}
        <InfoTip label={label} floating>
          {info}
        </InfoTip>
      </dt>
      <dd>{value.toLocaleString('en-GB')}</dd>
    </div>
  );
}

/** A rejection reason's short label, with its longer explanation on hover. */
function RejectionReason({ code }: { code: string }) {
  const label = REJECTION_LABELS[code] ?? code;
  const info = REJECTION_INFO[code];
  return info ? (
    <Explained label={label} info={info}>
      {label}
    </Explained>
  ) : (
    <>{label}</>
  );
}

export interface UploadFlowProps {
  /** Identity used for the local preview (callsign + approved aliases). */
  identity: PlayerIdentity | null;
  submitLabel: string;
  /** Runs before sending (e.g. registration). Return false to abort. */
  beforeSend?: () => Promise<boolean>;
  onComplete?: (o: ImportOutcome) => void;
  disabledReason?: string | null;
}

export function UploadFlow({ identity, submitLabel, beforeSend, onComplete, disabledReason }: UploadFlowProps) {
  const { config } = useApp();
  const [phase, setPhase] = useState<Phase>('idle');
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
  const [games, setGames] = useState<GameDetail[]>([]);
  const [parseProgress, setParseProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ImportMode>('merge');
  const [replaceGame, setReplaceGame] = useState<string>('');
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const token = useRef<string>(newImportToken());
  const importId = useRef<string | undefined>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!config) return;
    let alive = true;
    void Promise.all(config.openGames.map((g) => get<GameDetail>(`/games/${g.id}`))).then(
      (gs) => alive && setGames(gs),
      (e) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
    };
  }, [config]);

  const preview: ImportPreview | null = parsed && identity && games.length ? buildPreview(parsed, identity, games) : null;

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    setOutcome(null);
    setPhase('parsing');
    setParseProgress(0);
    token.current = newImportToken();
    importId.current = undefined;
    try {
      const p = await parseFile(file, (_n, f) => setParseProgress(f));
      setParsed(p);
      setPhase('preview');
    } catch (e) {
      setError(errorText(e));
      setPhase('failed');
    }
  }

  async function submit() {
    if (!preview || !parsed) return;
    setError(null);
    if (beforeSend && !(await beforeSend())) return;
    setPhase('sending');
    try {
      const replaceGames = mode === 'replace' ? [replaceGame || games[games.length - 1]!.id] : undefined;
      const records =
        mode === 'replace' ? preview.records.filter((r) => replaceGames!.some((g) => `${r.date.slice(0, 4)}-${r.date.slice(4, 6)}` === g)) : preview.records;
      const o = await sendImport({
        records,
        importToken: token.current,
        mode,
        replaceGames,
        source: parsed.name,
        knownImportId: importId.current,
        onProgress: setProgress,
      });
      importId.current = o.status.id;
      setOutcome(o);
      setPhase('done');
      onComplete?.(o);
    } catch (e) {
      setError(errorText(e));
      setPhase('failed');
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    void choose(e.dataTransfer.files[0]);
  };

  return (
    <section className="upload" aria-labelledby="upload-heading">
      <h2 id="upload-heading" className="h3">
        ADIF log
      </h2>
      <div
        className={`dropzone${dragOver ? ' dropzone--over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        <p>
          <strong>Drag and drop</strong> your <span className="mono">.adi</span> / <span className="mono">.adif</span> file here, or
        </p>
        <button type="button" className="btn" onClick={() => inputRef.current?.click()} disabled={phase === 'parsing' || phase === 'sending'}>
          Choose file…
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".adi,.adif"
          className="visually-hidden"
          aria-label="ADIF log file"
          data-testid="adif-input"
          onChange={(e) => void choose(e.target.files?.[0] ?? undefined)}
        />
        <p className="small muted">Your log is read in this browser. Only contacts that count for the open competition month are sent, never the whole file.</p>
      </div>

      {phase === 'parsing' ? (
        <div className="progress" role="status">
          <span>Reading log… {Math.round(parseProgress * 100)}%</span>
          <progress max={1} value={parseProgress} />
        </div>
      ) : null}

      {parsed && phase !== 'parsing' ? (
        <div className="preview" role="region" aria-label="Import preview">
          <h3 className="h4">Preview: {parsed.name}</h3>
          {parsed.errorCount > 0 ? (
            <p className="notice notice--warn">
              {plural(parsed.errorCount, 'problem')} found while reading the file (e.g. {parsed.errors[0]?.message}). Valid records were kept.
            </p>
          ) : null}
          {!identity ? <p className="muted">Enter your callsign above to see which contacts count.</p> : null}
          {preview ? (
            <>
              <dl className="stats">
                <PreviewStat
                  label="Records in file"
                  value={preview.totalRecords}
                  info="Every contact record found in the file, before any checks. The whole file stays in your browser."
                />
                <PreviewStat
                  label="Mode or band not counted"
                  value={preview.wrongModeRecords}
                  info="Contacts in an open month whose mode or band that month's rules do not count. They are not uploaded."
                />
                <PreviewStat
                  label="Eligible in open month(s)"
                  value={preview.acceptedInOpenGames}
                  info="Contacts that count for a month currently accepting uploads: right month, mode, band and station. Only the earliest ones up to the month's allowance are used."
                />
                <PreviewStat
                  label="Outside open months"
                  value={preview.outsideOpenGames}
                  info="Valid contacts from other months (older logs, for example). They are ignored, so you can upload your whole log without trimming it."
                />
              </dl>
              {preview.games.map((g) => (
                <div key={g.gameId} className="preview__game">
                  <h4 className="h5">{g.name}</h4>
                  {(() => {
                    const detail = games.find((d) => d.id === g.gameId);
                    return detail ? (
                      <>
                        <RulesChangedNotice game={detail} />
                        <p className="small">
                          What counts: <strong>{modesText(detail.rules.modes)}</strong>; your earliest {detail.rules.qsoAllowance} QSOs.{' '}
                          {locatorText(detail.rules)}
                          {detail.rules.uploadWithinHours !== undefined ? ` ${uploadDeadlineText(detail.rules.uploadWithinHours)}` : ''}
                        </p>
                        {g.pastDeadline ? (
                          <p className="notice notice--warn small" role="note">
                            {plural(g.pastDeadline, 'contact')} in this file {g.pastDeadline === 1 ? 'was' : 'were'} made more than{' '}
                            {plural(detail.rules.uploadWithinHours ?? 0, 'hour')} ago. {g.pastDeadline === 1 ? 'It counts' : 'They count'} only if you uploaded{' '}
                            {g.pastDeadline === 1 ? 'it' : 'them'} in time before; your board shows how many were too late.
                          </p>
                        ) : null}
                      </>
                    ) : null;
                  })()}
                  <p>
                    {plural(g.eligible, 'eligible QSO')}; the earliest {Math.min(g.eligible, g.allowance)} count (allowance {g.allowance}).{' '}
                    {g.ignoredNoLocator
                      ? `${plural(g.ignoredNoLocator, 'contact')} without a valid locator ${g.ignoredNoLocator === 1 ? "doesn't" : "don't"} count and use no allowance.`
                      : `Locators present on ${pct(g.withLocator, g.eligible)}.`}{' '}
                    In this file: <strong>{plural(g.shots, 'distinct square')}</strong> on the board from {plural(g.onBoard, 'on-board contact')}.{' '}
                    <Explained
                      label="which records are uploaded"
                      info={
                        g.ignoredNoLocator || games.find((d) => d.id === g.gameId)?.rules.locatorRequired
                          ? `Only contacts that can count are sent: your earliest ${g.allowance} with a valid locator. Up to ${g.allowance} without one are sent as well, only so your board can show how many were missing a locator. Contacts already uploaded are recognised and not counted twice.`
                          : `Only contacts that can count are sent: your earliest ${g.allowance} for the month. Contacts already uploaded are recognised and not counted twice.`
                      }
                    >
                      {plural(g.toSend, 'record')} will be uploaded.
                    </Explained>
                  </p>
                </div>
              ))}
              {Object.keys(preview.rejected).length ? (
                <details>
                  <summary>Ignored records</summary>
                  <ul>
                    {Object.entries(preview.rejected).map(([k, n]) => (
                      <li key={k}>
                        <RejectionReason code={k} />: {n}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {preview.records.length === 0 ? <p className="notice notice--warn">Nothing in this file counts for the open competition month(s).</p> : null}
              <fieldset className="mode">
                <legend>
                  Upload mode
                  <InfoTip label="the upload modes" floating>
                    Add keeps everything you uploaded before and adds new contacts from this file; contacts you already sent are recognised and skipped. Correct
                    deletes your contacts for the chosen month first and keeps only this file&apos;s, so use it after fixing mistakes in your log.
                  </InfoTip>
                </legend>
                <label>
                  <input type="radio" name="mode" value="merge" checked={mode === 'merge'} onChange={() => setMode('merge')} /> <strong>Add</strong> - merge
                  with what you uploaded before (duplicates are ignored)
                </label>
                <label>
                  <input type="radio" name="mode" value="replace" checked={mode === 'replace'} onChange={() => setMode('replace')} /> <strong>Correct</strong> -
                  replace all my contacts for a month with this file
                </label>
                {mode === 'replace' ? (
                  <label className="mode__month">
                    Month to replace{' '}
                    <select value={replaceGame || games[games.length - 1]?.id} onChange={(e) => setReplaceGame(e.target.value)}>
                      {games.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </fieldset>
              {disabledReason ? <p className="notice notice--warn">{disabledReason}</p> : null}
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void submit()}
                disabled={phase === 'sending' || preview.records.length === 0 || !!disabledReason}
              >
                {phase === 'failed' && importId.current ? 'Retry upload' : submitLabel}
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      {phase === 'sending' && progress ? (
        <div className="progress" role="status" aria-live="polite">
          <span>{progress.status}</span>
          <progress max={Math.max(1, progress.total)} value={progress.sent} />
        </div>
      ) : null}

      {error ? (
        <div className="notice notice--error" role="alert">
          {error}
          {phase === 'failed' && parsed ? ' You can retry - already-received batches are not duplicated.' : ''}
        </div>
      ) : null}

      {outcome ? (
        <div className="notice notice--ok" role="status">
          <h3 className="h4">Upload complete</h3>
          <p>
            <Explained label="new contacts" info="Contacts the server had not seen before. They now count towards your board, up to the month's allowance.">
              {plural(outcome.status.recordsAccepted, 'new contact')}
            </Explained>
            ,{' '}
            <Explained
              label="duplicates"
              info="Contacts the server already had from an earlier upload (same station, worked callsign, time, band and mode). They are skipped, so uploading your whole log again never counts anything twice."
            >
              {plural(outcome.status.recordsDuplicate, 'duplicate')} ignored
            </Explained>
            ,{' '}
            <Explained label="rejected records" info="Records the server refused after its own checks. The reasons are listed below.">
              {plural(outcome.status.recordsRejected, 'record')} rejected
            </Explained>
            {outcome.status.recordsRemoved ? `, ${plural(outcome.status.recordsRemoved, 'old contact')} removed by correction` : ''}.
          </p>
          {Object.keys(outcome.rejections).length ? (
            <ul className="small">
              {Object.entries(outcome.rejections).map(([k, n]) => (
                <li key={k}>
                  <RejectionReason code={k} />: {n}
                </li>
              ))}
            </ul>
          ) : null}
          <ul>
            {outcome.results.map((r) => (
              <li key={r.gameId}>
                {r.gameId}: <strong>{r.score} points</strong> · {r.hits} hits · {r.machinesDestroyed} destroyed · {r.uniqueShots} squares · {r.consumedQsos}{' '}
                QSOs used
              </li>
            ))}
          </ul>
          {outcome.results.length ? <p className="small">Your battle board plays in what is new since you last looked at it.</p> : null}
          <Link className="btn" to="/board">
            View my battle board
          </Link>
        </div>
      ) : null}
    </section>
  );
}
