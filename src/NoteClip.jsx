import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { classNames } from './utils.js';

const MIN_SIZE = 240;
const DEFAULT_SIZE = 336;

function clipKey(userId) {
  return `tracker_note_clip_${userId}`;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function readClipState(userId) {
  try {
    const saved = JSON.parse(localStorage.getItem(clipKey(userId)) || 'null');
    if (!saved || typeof saved !== 'object') return null;
    return saved;
  } catch {
    return null;
  }
}

function defaultBox() {
  const size = DEFAULT_SIZE;
  return {
    width: size,
    height: size,
    x: Math.max(16, window.innerWidth - size - 56),
    y: 148
  };
}

function fitBox(box) {
  const width = clamp(box.width || DEFAULT_SIZE, MIN_SIZE, Math.max(MIN_SIZE, window.innerWidth - 16));
  const height = clamp(box.height || DEFAULT_SIZE, MIN_SIZE, Math.max(MIN_SIZE, window.innerHeight - 16));
  return {
    width,
    height,
    x: clamp(box.x ?? 16, 8, Math.max(8, window.innerWidth - width - 8)),
    y: clamp(box.y ?? 148, 8, Math.max(8, window.innerHeight - 48))
  };
}

export default function NoteClip({ user, notes, open, onOpenChange, onPinnedChange, onChanged }) {
  const saved = readClipState(user.id);
  const [pinned, setPinned] = useState(() => Boolean(saved?.pinned));
  const [collapsed, setCollapsed] = useState(() => Boolean(saved?.collapsed));
  const [box, setBox] = useState(() => fitBox(saved?.box || defaultBox()));
  const [noteId, setNoteId] = useState(saved?.noteId || null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState('');
  const [loadedId, setLoadedId] = useState(null);
  const dragRef = useRef(null);
  const saveTimer = useRef(null);
  const draftRef = useRef({ title: '', body: '', noteId: null });
  draftRef.current = { title, body, noteId };

  useEffect(() => {
    onPinnedChange?.(pinned);
  }, [pinned, onPinnedChange]);

  useEffect(() => {
    if (!open || loadedId === noteId) return;
    const note = notes.find((item) => item.id === noteId);
    if (note) {
      setTitle(note.title === 'Untitled note' ? '' : note.title || '');
      setBody(note.body || '');
      setLoadedId(note.id);
      return;
    }
    if (!noteId) {
      setTitle('');
      setBody('');
      setLoadedId(null);
    }
  }, [open, noteId, notes, loadedId]);

  useEffect(() => {
    localStorage.setItem(clipKey(user.id), JSON.stringify({
      pinned,
      collapsed,
      box,
      noteId,
      open: open && pinned
    }));
  }, [user.id, pinned, collapsed, box, noteId, open]);

  useEffect(() => {
    function onResize() {
      setBox((current) => fitBox(current));
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
  }, []);

  async function persist(nextTitle = title, nextBody = body, nextId = noteId) {
    const cleanTitle = nextTitle.trim();
    const cleanBody = nextBody.trim();
    if (!cleanTitle && !cleanBody) return nextId;
    setStatus('Saving');
    try {
      if (nextId) {
        await api.updateNote(nextId, { title: cleanTitle || 'Untitled note', body: cleanBody });
        setStatus('Saved');
        onChanged?.();
        return nextId;
      }
      const created = await api.createNote({ title: cleanTitle, body: cleanBody });
      setNoteId(created.note.id);
      setLoadedId(created.note.id);
      setStatus('Saved');
      onChanged?.();
      return created.note.id;
    } catch (err) {
      setStatus(err.message || 'Could not save');
      return nextId;
    }
  }

  function scheduleSave(nextTitle, nextBody) {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setStatus('Unsaved');
    saveTimer.current = setTimeout(() => {
      persist(nextTitle, nextBody, draftRef.current.noteId);
    }, 500);
  }

  function startDrag(event) {
    if (event.button !== 0) return;
    if (event.target.closest('button, input, textarea')) return;
    event.preventDefault();
    const start = { x: event.clientX, y: event.clientY, box };
    dragRef.current = start;
    function move(moveEvent) {
      const next = fitBox({
        ...start.box,
        x: start.box.x + (moveEvent.clientX - start.x),
        y: start.box.y + (moveEvent.clientY - start.y)
      });
      setBox(next);
    }
    function up() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function startResize(edge, event) {
    if (event.button !== 0 || collapsed) return;
    event.preventDefault();
    event.stopPropagation();
    const start = { x: event.clientX, y: event.clientY, box };
    function move(moveEvent) {
      const dx = moveEvent.clientX - start.x;
      const dy = moveEvent.clientY - start.y;
      setBox(fitBox({
        ...start.box,
        width: edge.includes('e') ? start.box.width + dx : start.box.width,
        height: edge.includes('s') ? start.box.height + dy : start.box.height
      }));
    }
    function up() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  async function closeClip() {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    await persist();
    onOpenChange(false);
  }

  function startNew() {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    persist();
    setNoteId(null);
    setLoadedId(null);
    setTitle('');
    setBody('');
    setStatus('');
  }

  if (!open) return null;

  const height = collapsed ? 52 : box.height;

  return (
    <section
      className={classNames('note-clip', pinned && 'pinned', collapsed && 'collapsed')}
      style={{ left: box.x, top: box.y, width: box.width, height }}
      aria-label="Note clip"
    >
      <header className="note-clip-head" onPointerDown={startDrag}>
        <div>
          <div className="tiny">NOTE CLIP</div>
          <strong>{title.trim() || body.trim() || (collapsed ? 'Empty note' : 'Write a note')}</strong>
        </div>
        <div className="note-clip-actions">
          <button
            type="button"
            className={classNames('btn btn-ghost', pinned && 'active')}
            aria-pressed={pinned}
            onClick={() => setPinned((value) => !value)}
          >
            {pinned ? 'Pinned' : 'Pin'}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? 'Expand' : 'Collapse'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={closeClip}>Close</button>
        </div>
      </header>
      {!collapsed && (
        <div className="note-clip-body">
          <input
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              scheduleSave(event.target.value, body);
            }}
            placeholder="Title"
          />
          <textarea
            value={body}
            onChange={(event) => {
              setBody(event.target.value);
              scheduleSave(title, event.target.value);
            }}
            placeholder="Write the note here."
          />
          {notes.length > 0 && (
            <select
              value={noteId || ''}
              onChange={(event) => {
                const nextId = event.target.value || null;
                if (saveTimer.current) clearTimeout(saveTimer.current);
                persist();
                setNoteId(nextId);
                setLoadedId(null);
                if (!nextId) {
                  setTitle('');
                  setBody('');
                  setStatus('');
                }
              }}
            >
              <option value="">New note</option>
              {notes.map((note) => (
                <option key={note.id} value={note.id}>{note.title || 'Untitled note'}</option>
              ))}
            </select>
          )}
          <div className="note-clip-foot">
            <span className="tiny">{status || 'Drag an edge to change length or width.'}</span>
            <div className="row">
              {noteId && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={async () => {
                    const note = notes.find((item) => item.id === noteId);
                    if (!note) return;
                    await api.updateNote(noteId, { pinned: !note.pinned });
                    onChanged?.();
                  }}
                >
                  {notes.find((item) => item.id === noteId)?.pinned ? 'Unpin today' : 'Pin today'}
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={startNew}>New</button>
              <button type="button" className="btn btn-primary" onClick={() => persist()}>Save</button>
            </div>
          </div>
        </div>
      )}
      {!collapsed && (
        <>
          <button type="button" className="note-clip-resize east" aria-label="Change width" onPointerDown={(event) => startResize('e', event)} />
          <button type="button" className="note-clip-resize south" aria-label="Change length" onPointerDown={(event) => startResize('s', event)} />
          <button type="button" className="note-clip-resize corner" aria-label="Change width and length" onPointerDown={(event) => startResize('se', event)} />
        </>
      )}
    </section>
  );
}

export function readPinnedNoteClip(userId) {
  const saved = readClipState(userId);
  return Boolean(saved?.pinned && saved?.open);
}
