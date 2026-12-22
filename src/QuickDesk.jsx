import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { classNames, formatClock, formatDateTime, formatDuration, todayStamp } from './utils.js';
import MentionField from './MentionField.jsx';
import { mentionedUserIds, reminderAudience } from './mentions.js';

const SECTIONS = [
  ['notes', 'Notes'],
  ['reminders', 'Reminders'],
  ['focus', 'Focus'],
  ['tomorrow', 'Tomorrow']
];

function tomorrowStamp(from = todayStamp()) {
  const d = new Date(`${from}T00:00:00`);
  d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function defaultReminderValue() {
  const d = new Date(Date.now() + 60 * 60000);
  d.setMinutes(0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function QuickDesk({ user, data, now, run, onOpenWorkspace, openSection, openNonce }) {
  const workspace = data.workspace || {};
  const [open, setOpen] = useState(false);
  const [held, setHeld] = useState(false);
  const [section, setSection] = useState('notes');
  const closeTimer = useRef(null);
  const panelRef = useRef(null);
  const dueCount = workspace.dueReminders || 0;
  const showing = open || held;

  function clearClose() {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }

  function openDesk() {
    clearClose();
    setOpen(true);
  }

  function closeDeskSoon() {
    if (held) return;
    clearClose();
    closeTimer.current = setTimeout(() => setOpen(false), 180);
  }

  useEffect(() => () => clearClose(), []);

  useEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [showing, section]);

  useEffect(() => {
    if (!openSection) return;
    setSection(openSection);
    setHeld(true);
    setOpen(true);
  }, [openSection, openNonce]);

  return (
    <div
      className={classNames('quick-desk', showing && 'open')}
      onMouseEnter={openDesk}
      onMouseLeave={closeDeskSoon}
    >
      <button
        className="quick-desk-tab"
        aria-expanded={showing}
        aria-controls="quick-desk-panel"
        onClick={() => {
          setHeld((value) => !value);
          setOpen(true);
        }}
      >
        <span>Desk</span>
        {dueCount ? <b>{dueCount}</b> : null}
        <i />
      </button>
      <div className="quick-desk-roll" id="quick-desk-panel">
        <div className="quick-desk-clip">
          <div className="quick-desk-panel" ref={panelRef}>
            <div className="quick-desk-head">
              <div>
                <div className="tiny">{user.shortName} QUICK DESK</div>
                <strong>Notes, reminders, focus, tomorrow</strong>
              </div>
              <button className="btn btn-ghost" onClick={() => onOpenWorkspace(section)}>
                Open workspace
              </button>
            </div>
            <div className="quick-desk-tabs">
              {SECTIONS.map(([id, label]) => (
                <button
                  key={id}
                  className={classNames('btn btn-ghost', section === id && 'active')}
                  onClick={() => setSection(id)}
                >
                  {label}
                  {id === 'reminders' && dueCount ? ` ${dueCount}` : ''}
                </button>
              ))}
            </div>
            {section === 'notes' && <QuickNotes notes={workspace.notes || []} run={run} />}
            {section === 'reminders' && <QuickReminders reminders={workspace.reminders || []} now={now} run={run} user={user} users={data.users || []} />}
            {section === 'focus' && <QuickFocus workspace={workspace} now={now} run={run} />}
            {section === 'tomorrow' && <QuickTomorrow plan={workspace.tomorrowPlan} run={run} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function QuickNotes({ notes, run }) {
  const [selectedId, setSelectedId] = useState(notes[0]?.id || null);
  const selected = notes.find((note) => note.id === selectedId) || null;
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  return (
    <div className="quick-desk-grid">
      <div className="quick-desk-list">
        {notes.map((note) => (
          <button
            key={note.id}
            className={classNames('note-item', selectedId === note.id && 'active')}
            onClick={() => setSelectedId(note.id)}
          >
            <b>{note.pinned ? 'PIN · ' : ''}{note.title}</b>
            <small>{(note.tags || []).join(' · ') || 'Note'}</small>
          </button>
        ))}
        {!notes.length && <div className="empty">No notes yet.</div>}
      </div>
      <div className="quick-desk-use">
        {selected ? (
          <>
            <b>{selected.title}</b>
            <p>{selected.body || 'No body yet.'}</p>
            <div className="row">
              <button className="btn btn-ghost" onClick={() => run(() => api.updateNote(selected.id, { pinned: !selected.pinned }))}>
                {selected.pinned ? 'Unpin' : 'Pin'}
              </button>
            </div>
          </>
        ) : (
          <p className="muted">Select a note to read it here.</p>
        )}
        <div className="field">
          <label>Quick note</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" />
        </div>
        <div className="field">
          <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a note without leaving this page." />
        </div>
        <button
          className="btn btn-primary"
          onClick={() => run(async () => {
            const created = await api.createNote({ title, body, pinned: false });
            setTitle('');
            setBody('');
            setSelectedId(created.note.id);
          })}
        >
          Save note
        </button>
      </div>
    </div>
  );
}

function QuickReminders({ reminders, now, run, user, users }) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueAt, setDueAt] = useState(defaultReminderValue);
  const open = reminders.filter((item) => !item.done);
  const done = reminders.filter((item) => item.done).slice().reverse().slice(0, 4);

  return (
    <div className="quick-desk-grid">
      <div className="quick-desk-list">
        {open.map((reminder) => {
          const due = reminder.dueAt && new Date(reminder.dueAt).getTime() <= now;
          const audience = reminderAudience(reminder, user?.id, users);
          return (
            <div key={reminder.id} className={classNames('quick-reminder', due && 'due')}>
              <div>
                <b>{reminder.title}</b>
                <div className="tiny">{formatDateTime(reminder.dueAt)}{audience ? ` · ${audience}` : ''}</div>
                {reminder.notes && <p>{reminder.notes}</p>}
              </div>
              <div className="row">
                <button className="btn btn-primary" onClick={() => run(() => api.updateReminder(reminder.id, { done: true }))}>Done</button>
                <button className="btn btn-ghost" onClick={() => run(() => api.snoozeReminder(reminder.id, { minutes: 60 }))}>1h</button>
                <button className="btn btn-danger" onClick={() => run(() => api.deleteReminder(reminder.id))}>Delete</button>
              </div>
            </div>
          );
        })}
        {!open.length && <div className="empty">No open reminders.</div>}
        {done.map((reminder) => (
          <div key={reminder.id} className="quick-reminder">
            <div>
              <b>{reminder.title}</b>
              <div className="tiny">Done · {formatDateTime(reminder.dueAt)}</div>
            </div>
            <button className="btn btn-ghost" onClick={() => run(() => api.updateReminder(reminder.id, { done: false }))}>Reopen</button>
          </div>
        ))}
      </div>
      <div className="quick-desk-use">
        <MentionField
          label="New reminder"
          value={title}
          onChange={setTitle}
          users={users}
          placeholder="Call finance, send pack… @Ali"
          hint
        />
        <div className="field">
          <label>When</label>
          <input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
        </div>
        <MentionField
          label="Notes"
          value={notes}
          onChange={setNotes}
          users={users}
          placeholder="Optional details. Type @ to mention someone."
          multiline
        />
        <button
          className="btn btn-primary"
          onClick={() => run(async () => {
            await api.createReminder({
              title,
              notes,
              dueAt: new Date(dueAt).toISOString(),
              assigneeIds: mentionedUserIds(`${title} ${notes}`, users)
            });
            setTitle('');
            setNotes('');
            setDueAt(defaultReminderValue());
          })}
        >
          Save reminder
        </button>
      </div>
    </div>
  );
}

function QuickFocus({ workspace, now, run }) {
  const running = workspace.runningFocus;
  const [intention, setIntention] = useState('');
  const [note, setNote] = useState('');
  const today = workspace.focusTodayMs || 0;
  const extra = running ? Math.max(0, now - new Date(running.startedAt).getTime() - (running.elapsedMs || 0)) : 0;
  const sessions = workspace.focusSessions || [];

  return (
    <div className="quick-desk-use wide">
      <div className="tiny">{running ? 'FOCUSING' : 'FOCUS CLOCK'}</div>
      <div className="clock compact">{running ? formatClock(now - new Date(running.startedAt).getTime()) : '00:00:00'}</div>
      <p className="muted">{running ? running.intention : `Today ${formatDuration(today + extra)}`}</p>
      {running ? (
        <>
          <div className="field">
            <label>Session note</label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What moved during this block?" />
          </div>
          <button className="btn btn-copper" onClick={() => run(async () => { await api.stopFocus({ note }); setNote(''); })}>Stop focus</button>
        </>
      ) : (
        <>
          <div className="field">
            <label>Intention</label>
            <input value={intention} onChange={(e) => setIntention(e.target.value)} placeholder="What are you focusing on?" />
          </div>
          <button className="btn btn-primary" onClick={() => run(async () => { await api.startFocus({ intention }); setIntention(''); })}>
            Start focus
          </button>
        </>
      )}
      <div className="stack tight">
        {sessions.slice(0, 5).map((session) => {
          const end = session.endedAt ? new Date(session.endedAt).getTime() : now;
          const ms = Math.max(0, end - new Date(session.startedAt).getTime());
          return (
            <div key={session.id} className="session">
              <div>
                <b>{session.intention}</b>
                <div className="tiny">{formatDateTime(session.startedAt)} · {formatDuration(ms)}</div>
                {session.note && <p>{session.note}</p>}
              </div>
              {session.endedAt && (
                <button className="btn btn-ghost" onClick={() => run(() => api.deleteFocus(session.id))}>Delete</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function QuickTomorrow({ plan, run }) {
  const date = tomorrowStamp();
  const [notes, setNotes] = useState(plan?.notes || '');
  const [item, setItem] = useState('');
  const items = plan?.items || [];

  useEffect(() => {
    setNotes(plan?.notes || '');
  }, [date]);

  return (
    <div className="quick-desk-use wide">
      <div className="field">
        <label>Tomorrow notes</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What should be waiting for you tomorrow?" />
      </div>
      <div className="stack tight">
        {items.map((row) => (
          <label key={row.id} className="check-row">
            <input
              type="checkbox"
              checked={row.done}
              onChange={() => {
                const next = items.map((entry) => entry.id === row.id ? { ...entry, done: !entry.done } : entry);
                run(() => api.savePlan(date, { notes, items: next }));
              }}
            />
            <span className={row.done ? 'done-text' : ''}>{row.text}</span>
          </label>
        ))}
      </div>
      <div className="row plan-add">
        <input value={item} onChange={(e) => setItem(e.target.value)} placeholder="Add a tomorrow item" />
        <button
          className="btn btn-ghost"
          onClick={() => {
            const text = item.trim();
            if (!text) return;
            const next = [...items, { id: crypto.randomUUID(), text, done: false }];
            setItem('');
            run(() => api.savePlan(date, { notes, items: next }));
          }}
        >
          Add
        </button>
      </div>
      <button className="btn btn-primary" onClick={() => run(() => api.savePlan(date, { notes, items }))}>Save tomorrow</button>
    </div>
  );
}
