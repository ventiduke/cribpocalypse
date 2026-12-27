import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FEEDBACK_KINDS, FeedbackKind, StoredNote, loadNotes, noteText } from '../../cloud';
import { loadNotesSeen, saveNotesReader, saveNotesSeen } from '../storage';

type Loaded =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'refused'; uid: string }
  | { status: 'ready'; notes: StoredNote[] };

const KIND_NAMES: Record<FeedbackKind, string> = { bug: 'Bugs', idea: 'Ideas', balance: 'Balance', other: 'Other' };
const KIND_NAME: Record<FeedbackKind, string> = { bug: 'Bug', idea: 'Idea', balance: 'Balance', other: 'Other' };

const when = (at: number) => new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Copies text, and says whether it worked. */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** What went with a note, set out for reading: the settings, what was held, the last lines of the log. */
function Details({ note }: { note: StoredNote }) {
  let parsed: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(note.details || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) parsed = value as Record<string, unknown>;
  } catch {
    parsed = { details: note.details };
  }
  const { log, ...rest } = parsed;
  const lines = Array.isArray(log) ? log.filter((line): line is string => typeof line === 'string') : [];
  const facts: [string, string][] = [
    ...Object.entries(rest).map(([key, value]): [string, string] => [key, typeof value === 'string' ? value : JSON.stringify(value)]),
    ['seed', note.seed > 0 ? String(note.seed) : ''], ['screen', note.screen], ['device', note.uid], ['browser', note.agent],
  ];
  return (
    <details className="note-more">
      <summary>Details</summary>
      <dl>
        {facts.filter(([, value]) => value !== '').map(([key, value]) => (
          <div key={key}><dt>{key}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      {lines.length > 0 && (
        <>
          <p className="field-label">The game's log before the note</p>
          <ol className="note-log">{lines.map((line, i) => <li key={i}>{line}</li>)}</ol>
        </>
      )}
    </details>
  );
}

/**
 * The playtest notes, for whoever keeps the game. Anyone can open the page,
 * but the database only hands the notes to a device on its readers' list;
 * any other device is shown its id, which is what has to be added there.
 */
export function Notes({ onExit }: { onExit: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [kind, setKind] = useState<FeedbackKind | 'all'>('all');
  const [copied, setCopied] = useState('');
  /** What had been seen before this visit: anything newer is marked. */
  const seen = useRef(loadNotesSeen());

  const load = useCallback(() => {
    setLoaded({ status: 'loading' });
    loadNotes().then(({ uid, allowed, notes }) => {
      saveNotesReader(allowed);
      if (!allowed) { setLoaded({ status: 'refused', uid }); return; }
      setLoaded({ status: 'ready', notes });
      if (!notes.length) return;
      const newest = Math.max(...notes.map((n) => n.createdAt));
      saveNotesSeen(newest);
      // On a first visit nothing is new; whatever a later Refresh brings is.
      if (seen.current === 0) seen.current = newest;
    }, () => setLoaded({ status: 'failed' }));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(''), 2500);
    return () => clearTimeout(timer);
  }, [copied]);

  const notes = loaded.status === 'ready' ? loaded.notes : null;
  const counts = useMemo(() => {
    const by: Record<string, number> = { all: notes?.length ?? 0 };
    for (const k of FEEDBACK_KINDS) by[k] = notes?.filter((n) => n.kind === k).length ?? 0;
    return by;
  }, [notes]);
  const shown = useMemo(() => (notes ?? []).filter((n) => kind === 'all' || n.kind === kind), [notes, kind]);
  const fresh = (note: StoredNote) => seen.current > 0 && note.createdAt > seen.current;
  const news = shown.filter(fresh);

  const copyNotes = async (which: StoredNote[], label: string) => {
    const done = await copy(which.map(noteText).join('\n\n'));
    setCopied(done ? `Copied ${label}` : 'Could not copy: select the text instead');
  };

  return (
    <main className="stats notes">
      <header className="drill-top">
        <button type="button" data-back="" className="icon-btn text" onClick={onExit}>‹ Back</button>
        <span className="title">Playtest notes</span>
        <button type="button" className="icon-btn text" onClick={load} disabled={loaded.status === 'loading'}>Refresh</button>
      </header>

      {loaded.status === 'loading' && <p className="muted stats-state" role="status">Loading the notes…</p>}
      {loaded.status === 'failed' && (
        <div className="stats-state">
          <p className="muted">The notes could not be loaded. Check your connection and try again.</p>
          <button type="button" className="btn" onClick={load}>Try again</button>
        </div>
      )}
      {loaded.status === 'refused' && (
        <div className="stats-state notes-refused">
          <p>This device is not on the list of those who may read the notes.</p>
          <p className="muted small">
            To add it, open the Firebase console, go to Firestore, and in the collection <b>readers</b> add
            a document whose id is this, with no fields. Then press Refresh here.
          </p>
          <code className="device-id">{loaded.uid}</code>
          <button type="button" className="btn" onClick={() => { void copy(loaded.uid).then((ok) => setCopied(ok ? 'Copied the id' : 'Could not copy: select the id instead')); }}>
            Copy the id
          </button>
          <p className="muted small">The id belongs to this browser on this device. Another phone or browser has its own.</p>
        </div>
      )}

      {notes && (
        <>
          <div className="segmented notes-kinds" role="tablist" aria-label="Which notes">
            {(['all', ...FEEDBACK_KINDS] as const).map((value) => (
              <button key={value} type="button" role="tab" aria-selected={value === kind}
                className={value === kind ? 'on' : ''} onClick={() => setKind(value)}>
                {value === 'all' ? 'All' : KIND_NAMES[value]} <small>{counts[value]}</small>
              </button>
            ))}
          </div>
          <div className="stats-head">
            <p className="muted small">
              {shown.length === 0 ? 'No notes here yet.' : `${shown.length} note${shown.length === 1 ? '' : 's'}, newest first.`}
              {news.length > 0 && ` ${news.length} new since you last looked.`}
            </p>
            <span className="notes-copy">
              {news.length > 0 && news.length < shown.length && (
                <button type="button" className="link" onClick={() => { void copyNotes(news, `${news.length} new`); }}>Copy the new ones</button>
              )}
              {shown.length > 0 && (
                <button type="button" className="link" onClick={() => { void copyNotes(shown, `${shown.length} note${shown.length === 1 ? '' : 's'}`); }}>Copy all</button>
              )}
            </span>
          </div>
          <ul className="note-list">
            {shown.map((note) => (
              <li key={note.id} className={`note-item kind-${note.kind}`}>
                <p className="note-head">
                  <span className="note-kind">{KIND_NAME[note.kind]}</span>
                  {fresh(note) && <span className="note-new">New</span>}
                  <span className="note-who">{note.name || 'No name'}</span>
                  <time dateTime={new Date(note.createdAt).toISOString()}>{when(note.createdAt)}</time>
                </p>
                <p className="note-text">{note.text}</p>
                <p className="note-where muted small">
                  {[
                    note.where, note.round > 0 ? `round ${note.round}` : '', note.scores ? `score ${note.scores}` : '',
                    note.build ? `build ${note.build}` : '',
                  ].filter(Boolean).join(' · ')}
                </p>
                <Details note={note} />
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="notes-said" role="status">{copied}</p>
    </main>
  );
}
