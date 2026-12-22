import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { classNames, formatClock, formatDate, formatDateTime, formatDuration, todayStamp } from './utils.js';
import MentionField from './MentionField.jsx';
import { mentionedUserIds, reminderAudience } from './mentions.js';

const TABS = [
  ['today', 'Today'],
  ['focus', 'Focus time'],
  ['tomorrow', 'Tomorrow'],
  ['reminders', 'Reminders']
];

function tomorrowStamp(from = todayStamp()) {
  const d = new Date(`${from}T00:00:00`);
  d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toLocalInput(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultReminderValue() {
  const d = new Date(Date.now() + 60 * 60000);
  d.setMinutes(0, 0, 0);
  return toLocalInput(d.toISOString());
}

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

export default function Workspace({ user, data, now, run, startTab = 'today', onOpenNotes, onTabChange }) {
  const workspace = data.workspace || {};
  const [tab, setTab] = useState(startTab === 'notes' ? 'today' : startTab);
  const [notesOpen, setNotesOpen] = useState(false);
  const running = workspace.runningFocus;
  const focusTotals = liveFocusTotals(workspace, now);

  useEffect(() => {
    if (startTab === 'notes') {
      setTab('today');
      onOpenNotes?.();
      return;
    }
    setTab(startTab || 'today');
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
          <button className="btn btn-copper" onClick={() => changeTab('focus')}>Open focus</button>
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
          {tab === 'today' && <TodayPanel workspace={workspace} focusTotals={focusTotals} now={now} run={run} onTab={changeTab} onOpenNotes={() => setNotesOpen(true)} user={user} users={data.users || []} />}
          {tab === 'focus' && <FocusPanel workspace={workspace} focusTotals={focusTotals} now={now} run={run} />}
          {tab === 'tomorrow' && <PlanPanel title="Tomorrow notes" date={tomorrowStamp()} plan={workspace.tomorrowPlan} run={run} hint="Write what you need to remember for tomorrow. This becomes today’s plan after midnight." />}
          {tab === 'reminders' && <RemindersPanel reminders={workspace.reminders || []} now={now} run={run} user={user} users={data.users || []} />}
        </>
      )}
    </div>
  );
}

function TodayPanel({ workspace, focusTotals, now, run, onTab, onOpenNotes, user, users }) {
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
            <button className="btn btn-ghost" onClick={() => onTab('reminders')}>Manage</button>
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
          <button className="btn btn-primary" onClick={() => onTab('focus')}>Start focus</button>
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

function FocusPanel({ workspace, focusTotals, now, run }) {
  const running = workspace.runningFocus;
  const [intention, setIntention] = useState('');
  const [note, setNote] = useState('');
  const sessions = workspace.focusSessions || [];

  return (
    <div className="grid two">
      <div className="stack">
        <div className="card timer-board">
          <div>
            <div className="tiny">{running ? 'FOCUSING' : 'FOCUS CLOCK'}</div>
            <div className="clock">{running ? formatClock(now - new Date(running.startedAt).getTime()) : '00:00:00'}</div>
            <div>{running ? running.intention : 'Start a block for company work.'}</div>
          </div>
        </div>
        <div className="card">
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
                <input value={intention} onChange={(e) => setIntention(e.target.value)} placeholder="Finish payroll review, write client update…" />
              </div>
              <button className="btn btn-primary" onClick={() => run(async () => { await api.startFocus({ intention }); setIntention(''); })}>Start focus</button>
            </>
          )}
        </div>
      </div>
      <div className="card">
        <h3>Focus log</h3>
        <p className="muted">Today {formatDuration(focusTotals.today)} · Week {formatDuration(focusTotals.week)}</p>
        {sessions.length ? sessions.map((session) => {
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
        }) : <div className="empty">No focus sessions yet.</div>}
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

function RemindersPanel({ reminders, now, run, user, users }) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueAt, setDueAt] = useState(defaultReminderValue);
  const due = reminders.filter((item) => reminderState(item, now) === 'due');
  const upcoming = reminders.filter((item) => reminderState(item, now) === 'upcoming');
  const done = reminders.filter((item) => item.done).slice().reverse();

  return (
    <div className="grid two">
      <div className="card">
        <h3>New reminder</h3>
        <MentionField
          label="Title"
          value={title}
          onChange={setTitle}
          users={users}
          placeholder="Call the client, send invoice… @Issam"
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
      <div className="stack">
        <div className="card">
          <h3>Due now</h3>
          {due.length ? due.map((reminder) => <ReminderRow key={reminder.id} reminder={reminder} now={now} run={run} user={user} users={users} />) : <div className="empty">No reminders due.</div>}
        </div>
        <div className="card">
          <h3>Upcoming</h3>
          {upcoming.length ? upcoming.map((reminder) => <ReminderRow key={reminder.id} reminder={reminder} now={now} run={run} user={user} users={users} />) : <div className="empty">No upcoming reminders.</div>}
        </div>
        <div className="card">
          <h3>Done</h3>
          {done.length ? done.map((reminder) => <ReminderRow key={reminder.id} reminder={reminder} now={now} run={run} user={user} users={users} />) : <div className="empty">No completed reminders.</div>}
        </div>
      </div>
    </div>
  );
}

function ReminderRow({ reminder, now, run, user, users }) {
  const state = reminderState(reminder, now);
  const audience = reminderAudience(reminder, user?.id, users);
  return (
    <div className={classNames('reminder-row', state)}>
      <div>
        <b>{reminder.title}</b>
        <div className="tiny">{formatDateTime(reminder.dueAt)}{audience ? ` · ${audience}` : ''}</div>
        {reminder.notes && <p>{reminder.notes}</p>}
      </div>
      <div className="row">
        {!reminder.done && (
          <>
            <button className="btn btn-primary" onClick={() => run(() => api.updateReminder(reminder.id, { done: true }))}>Done</button>
            <button className="btn btn-ghost" onClick={() => run(() => api.snoozeReminder(reminder.id, { minutes: 60 }))}>Snooze 1h</button>
          </>
        )}
        {reminder.done && (
          <button className="btn btn-ghost" onClick={() => run(() => api.updateReminder(reminder.id, { done: false }))}>Reopen</button>
        )}
        <button className="btn btn-danger" onClick={() => run(() => api.deleteReminder(reminder.id))}>Delete</button>
      </div>
    </div>
  );
}
