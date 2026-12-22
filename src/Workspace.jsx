import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { classNames, formatClock, formatDate, formatDateTime, formatDuration, todayStamp } from './utils.js';
import { reminderAudience } from './mentions.js';

const TABS = [
  ['today', 'Today']
];

function reminderState(reminder, now) {
  if (reminder.done) return 'done';
  if (reminder.dueAt && new Date(reminder.dueAt).getTime() <= now) return 'due';
  return 'upcoming';
}

function liveFocusTotals(workspace, now) {
  const running = workspace.runningFocus;
  if (!running) {
    return {
      today: workspace.focusTodayMs || 0,
      week: workspace.focusWeekMs || 0
    };
  }
  const liveElapsed = Math.max(0, now - new Date(running.startedAt).getTime());
  const extra = Math.max(0, liveElapsed - (running.elapsedMs || 0));
  return {
    today: (workspace.focusTodayMs || 0) + extra,
    week: (workspace.focusWeekMs || 0) + extra
  };
}

export default function Workspace({ user, data, now, run, startTab = 'today', onOpenNotes, onTabChange, onOpenDesk }) {
  const workspace = data.workspace || {};
  const [tab, setTab] = useState('today');
  const [notesOpen, setNotesOpen] = useState(false);
  const running = workspace.runningFocus;
  const focusTotals = liveFocusTotals(workspace, now);

  useEffect(() => {
    if (startTab === 'notes') {
      setTab('today');
      onOpenNotes?.();
      return;
    }
    setTab('today');
  }, [startTab]);

  function changeTab(next) {
    setNotesOpen(false);
    setTab(next);
    onTabChange?.(next);
  }

  return (
    <div className="workspace">
      <div className="workspace-hero card">
        <div>
          <div className="tiny">PRIVATE COMPANY WORKSPACE</div>
          <h3>{user.shortName} workspace</h3>
          <p className="muted">Notes, focus time, tomorrow’s plan, and reminders stay with {user.name} only.</p>
        </div>
        <div className="workspace-hero-stats">
          <div>
            <span className="tiny">FOCUS TODAY</span>
            <b>{formatDuration(focusTotals.today)}</b>
          </div>
          <div>
            <span className="tiny">OPEN REMINDERS</span>
            <b>{workspace.openReminders || 0}</b>
          </div>
          <div>
            <span className="tiny">DUE NOW</span>
            <b className={workspace.dueReminders ? 'warn-text' : ''}>{workspace.dueReminders || 0}</b>
          </div>
        </div>
      </div>

      {running && (
        <div className="timer-board card">
          <div>
            <div className="tiny">FOCUS RUNNING</div>
            <div className="clock">{formatClock(now - new Date(running.startedAt).getTime())}</div>
            <div>{running.intention}</div>
          </div>
          <button className="btn btn-copper" onClick={() => onOpenDesk?.('focus')}>Open focus</button>
        </div>
      )}

      <div className="workspace-tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={classNames('btn btn-ghost', tab === id && 'active')} onClick={() => changeTab(id)}>
            {label}
            {id === 'reminders' && workspace.dueReminders ? ` ${workspace.dueReminders}` : ''}
          </button>
        ))}
      </div>

      {notesOpen ? (
        <NotesPanel notes={workspace.notes || []} run={run} onClose={() => setNotesOpen(false)} />
      ) : (
        <>
          {tab === 'today' && <TodayPanel workspace={workspace} focusTotals={focusTotals} now={now} run={run} onOpenDesk={onOpenDesk} onOpenNotes={() => setNotesOpen(true)} user={user} users={data.users || []} />}
        </>
      )}
    </div>
  );
}

function TodayPanel({ workspace, focusTotals, now, run, onOpenDesk, onOpenNotes, user, users }) {
  const due = (workspace.reminders || []).filter((item) => reminderState(item, now) === 'due');
  const upcoming = (workspace.reminders || []).filter((item) => reminderState(item, now) === 'upcoming').slice(0, 5);
  const pinned = (workspace.notes || []).filter((note) => note.pinned).slice(0, 4);
  const todayPlan = workspace.todayPlan || { notes: '', items: [] };

  return (
    <div className="grid two">
      <div className="stack">
        <PlanPanel title="Today’s plan" date={todayStamp()} plan={todayPlan} run={run} hint="This is the plan saved for today, including notes written yesterday for tomorrow." />
        <div className="card">
          <div className="row space">
            <h3>Pinned notes</h3>
            <button className="btn btn-ghost" onClick={() => onOpenNotes?.()}>All notes</button>
          </div>
          {pinned.length ? pinned.map((note) => (
            <article key={note.id} className="note-preview">
              <b>{note.title}</b>
              <p>{note.body || 'No body yet.'}</p>
            </article>
          )) : <div className="empty">Pin a note to keep it on today’s desk.</div>}
        </div>
      </div>
      <div className="stack">
        <div className="card">
          <div className="row space">
            <h3>Due reminders</h3>
            <button className="btn btn-ghost" onClick={() => onOpenDesk?.('reminders')}>Manage</button>
          </div>
          {due.length ? due.map((reminder) => (
            <ReminderRow key={reminder.id} reminder={reminder} now={now} run={run} user={user} users={users} />
          )) : <div className="empty">Nothing is due right now.</div>}
        </div>
        <div className="card">
          <h3>Coming up</h3>
          {upcoming.length ? upcoming.map((reminder) => (
            <ReminderRow key={reminder.id} reminder={reminder} now={now} run={run} user={user} users={users} />
          )) : <div className="empty">No upcoming reminders.</div>}
        </div>
        <div className="card">
          <h3>Focus this week</h3>
          <div className="clock compact">{formatDuration(focusTotals.week)}</div>
          <p className="muted">Today {formatDuration(focusTotals.today)}</p>
          <button className="btn btn-primary" onClick={() => onOpenDesk?.('focus')}>Start focus</button>
        </div>
      </div>
    </div>
  );
}

function NotesPanel({ notes, run, onClose }) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(notes[0]?.id || null);
  const selected = notes.find((note) => note.id === selectedId) || null;
  const [draft, setDraft] = useState({ title: '', body: '', tags: '', pinned: false });
  const [creating, setCreating] = useState(!notes.length);

  useEffect(() => {
    if (creating) return;
    const note = notes.find((item) => item.id === selectedId);
    if (!note) return;
    setDraft({
      title: note.title || '',
      body: note.body || '',
      tags: (note.tags || []).join(', '),
      pinned: Boolean(note.pinned)
    });
  }, [creating, selectedId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((note) => `${note.title} ${note.body} ${(note.tags || []).join(' ')}`.toLowerCase().includes(q));
  }, [notes, query]);

  function startNew() {
    setCreating(true);
    setSelectedId(null);
    setDraft({ title: '', body: '', tags: '', pinned: false });
  }

  return (
    <div className="stack">
      <button className="btn btn-ghost" onClick={onClose}>Back to today</button>
      <div className="notes-layout">
        <div className="card notes-list">
          <div className="row space">
            <h3>Notes</h3>
            <button className="btn btn-primary" onClick={startNew}>New note</button>
          </div>
          <input className="search wide" placeholder="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="stack tight">
            {filtered.map((note) => (
              <button
                key={note.id}
                className={classNames('note-item', selectedId === note.id && !creating && 'active')}
                onClick={() => { setCreating(false); setSelectedId(note.id); }}
              >
                <b>{note.pinned ? 'PIN · ' : ''}{note.title}</b>
                <small>{(note.tags || []).join(' · ') || formatDateTime(note.updatedAt)}</small>
              </button>
            ))}
            {!filtered.length && <div className="empty">No notes yet.</div>}
          </div>
        </div>
        <div className="card">
          <h3>{creating ? 'New note' : 'Edit note'}</h3>
          <div className="field">
            <label>Title</label>
            <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Meeting notes, decision, follow-up…" />
          </div>
          <div className="field">
            <label>Note</label>
            <textarea className="note-body" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} placeholder="Write the full note here." />
          </div>
          <div className="field">
            <label>Tags</label>
            <input value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} placeholder="client, finance, follow-up" />
          </div>
          <label className="check-row">
            <input type="checkbox" checked={draft.pinned} onChange={(e) => setDraft({ ...draft, pinned: e.target.checked })} />
            Pin to today
          </label>
          <div className="row">
            <button
              className="btn btn-primary"
              onClick={() => run(async () => {
                const body = { title: draft.title, body: draft.body, tags: draft.tags, pinned: draft.pinned };
                if (creating) {
                  const created = await api.createNote(body);
                  setCreating(false);
                  setSelectedId(created.note.id);
                } else if (selected) {
                  await api.updateNote(selected.id, body);
                }
              })}
            >
              Save note
            </button>
            {!creating && selected && (
              <>
                <button className="btn btn-ghost" onClick={() => run(() => api.updateNote(selected.id, { pinned: !selected.pinned }))}>
                  {selected.pinned ? 'Unpin' : 'Pin'}
                </button>
                <button
                  className="btn btn-danger"
                  onClick={() => run(async () => {
                    await api.deleteNote(selected.id);
                    setSelectedId(null);
                    setCreating(true);
                  })}
                >
                  Delete
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function PlanPanel({ title, date, plan, run, hint }) {
  const [notes, setNotes] = useState(plan?.notes || '');
  const [items, setItems] = useState(plan?.items || []);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    setNotes(plan?.notes || '');
    setItems(plan?.items || []);
  }, [date]);

  async function save(nextNotes = notes, nextItems = items) {
    await api.savePlan(date, { notes: nextNotes, items: nextItems });
  }

  return (
    <div className="card">
      <div className="row space">
        <h3>{title}</h3>
        <span className="tiny">{formatDate(date)}</span>
      </div>
      {hint && <p className="muted">{hint}</p>}
      <div className="field">
        <label>Notes</label>
        <textarea className="note-body" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Write the notes you want waiting for this day." />
      </div>
      <div className="stack tight">
        {items.map((item) => (
          <label key={item.id} className="check-row">
            <input
              type="checkbox"
              checked={item.done}
              onChange={() => {
                const next = items.map((row) => row.id === item.id ? { ...row, done: !row.done } : row);
                setItems(next);
                run(() => save(notes, next));
              }}
            />
            <span className={item.done ? 'done-text' : ''}>{item.text}</span>
            <button
              className="btn btn-ghost"
              onClick={() => {
                const next = items.filter((row) => row.id !== item.id);
                setItems(next);
                run(() => save(notes, next));
              }}
            >
              Remove
            </button>
          </label>
        ))}
      </div>
      <div className="row plan-add">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a checklist item" />
        <button
          className="btn btn-ghost"
          onClick={() => {
            const text = draft.trim();
            if (!text) return;
            const next = [...items, { id: crypto.randomUUID(), text, done: false }];
            setItems(next);
            setDraft('');
            run(() => save(notes, next));
          }}
        >
          Add
        </button>
      </div>
      <button className="btn btn-primary" onClick={() => run(() => save())}>Save notes</button>
    </div>
  );
}

function ReminderRow({ reminder, now, run, user, users }) {
  const state = reminderState(reminder, now);
  const audience = reminderAudience(reminder, user?.id, users);
  return (
    <div className={classNames('reminder-row', state)}>
      <div className="reminder-copy">
        <b>{reminder.title}</b>
        <div className="reminder-meta">
          <span>{formatDateTime(reminder.dueAt)}</span>
          {audience && <span>{audience}</span>}
        </div>
        {reminder.notes && <p>{reminder.notes}</p>}
      </div>
      <div className="reminder-actions">
        {!reminder.done && (
          <>
            <button className="btn btn-primary" onClick={() => run(() => api.updateReminder(reminder.id, { done: true }))}>Done</button>
            <button className="btn btn-ghost" onClick={() => run(() => api.snoozeReminder(reminder.id, { minutes: 60 }))}>Snooze 1h</button>
          </>
        )}
        {reminder.done && (
          <button className="btn btn-ghost" onClick={() => run(() => api.updateReminder(reminder.id, { done: false }))}>Reopen</button>
        )}
        <button
          className="btn btn-danger"
          disabled={Boolean(reminder.createdBy && reminder.createdBy !== user?.id && reminder.userId === user?.id)}
          onClick={() => run(() => api.deleteReminder(reminder.id))}
        >
          Delete
        </button>
      </div>
    </div>
  );
}
