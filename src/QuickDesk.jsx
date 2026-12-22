import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { classNames, formatClock, formatDateTime, formatDuration, todayStamp } from './utils.js';
import MentionField from './MentionField.jsx';
import { mentionedUserIds, reminderAudience } from './mentions.js';

const SECTIONS = [
  ['notes', 'Notes'],
  ['reminders', 'Reminders'],
  ['focus', 'Focus'],
  ['tomorrow', 'Tomorrow'],
  ['hours', 'Hours']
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

export default function QuickDesk({ user, data, now, run, onOpenWorkspace, onOpenHour, openSection, openNonce }) {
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
                <strong>Notes, reminders, focus, tomorrow, hours</strong>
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
            {section === 'notes' && <QuickNotes notes={workspace.notes || []} user={user} run={run} />}
            {section === 'reminders' && <QuickReminders reminders={workspace.reminders || []} now={now} run={run} user={user} users={data.users || []} />}
            {section === 'focus' && <QuickFocus workspace={workspace} now={now} run={run} user={user} />}
            {section === 'tomorrow' && <QuickTomorrow plan={workspace.tomorrowPlan} run={run} user={user} />}
            {section === 'hours' && <QuickHours now={now} onOpenHour={onOpenHour} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function canDeleteNote(note, userId) {
  if (!note) return false;
  if (note.userId && note.userId !== userId) return false;
  if (note.createdBy && note.createdBy !== userId) return false;
  return true;
}

function taggedByOther(item, userId) {
  return Boolean(item?.createdBy && item.createdBy !== userId && (!item.userId || item.userId === userId));
}

function canDeleteReminder(reminder, userId) {
  if (!reminder) return false;
  if (reminder.userId !== userId && reminder.createdBy !== userId) return false;
  return !taggedByOther(reminder, userId);
}

function canDeleteFocus(session, userId) {
  if (!session || session.userId !== userId || !session.endedAt) return false;
  return !taggedByOther(session, userId);
}

function canDeletePlanItem(item, userId) {
  return Boolean(item) && !taggedByOther(item, userId);
}

function useDeskMenu() {
  const [menu, setMenu] = useState(null);
  useEffect(() => {
    if (!menu) return undefined;
    function close() {
      setMenu(null);
    }
    function onKey(event) {
      if (event.key === 'Escape') close();
    }
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  function openMenu(event, id) {
    event.preventDefault();
    event.stopPropagation();
    setMenu({
      id,
      x: Math.min(event.clientX, window.innerWidth - 220),
      y: Math.min(event.clientY, window.innerHeight - 180)
    });
  }

  return { menu, setMenu, openMenu };
}

function DeskSelectBar({ count, onSelectAll, onDelete, onCancel }) {
  return (
    <div className="note-select-bar">
      <span>{count} selected</span>
      <button className="btn btn-ghost" type="button" onClick={onSelectAll}>Select all</button>
      <button className="btn btn-danger" type="button" disabled={!count} onClick={onDelete}>Delete selected</button>
      <button className="btn btn-ghost" type="button" onClick={onCancel}>Cancel</button>
    </div>
  );
}

function DeskMenu({ menu, canDelete, blockedText, pickedCount, deletableCount, onDelete, onSelectMultiple, onDeleteSelected, onDeleteAll }) {
  if (!menu) return null;
  return (
    <div
      className="note-menu"
      style={{ left: menu.x, top: menu.y }}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <button type="button" disabled={!canDelete} onClick={onDelete}>Delete</button>
      <button type="button" onClick={onSelectMultiple}>Select multiple</button>
      <button type="button" disabled={!pickedCount} onClick={onDeleteSelected}>Delete selected</button>
      <button type="button" disabled={!deletableCount} onClick={onDeleteAll}>Delete all</button>
      {!canDelete && blockedText ? <p>{blockedText}</p> : null}
    </div>
  );
}

function QuickNotes({ notes, user, run }) {
  const [selectedId, setSelectedId] = useState(notes[0]?.id || null);
  const selected = notes.find((note) => note.id === selectedId) || null;
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [menu, setMenu] = useState(null);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState([]);
  const deletableIds = notes.filter((note) => canDeleteNote(note, user.id)).map((note) => note.id);
  const pickedDeletable = picked.filter((id) => deletableIds.includes(id));

  useEffect(() => {
    if (!menu) return undefined;
    function close() {
      setMenu(null);
    }
    function onKey(event) {
      if (event.key === 'Escape') close();
    }
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  function openMenu(event, note) {
    event.preventDefault();
    event.stopPropagation();
    setSelectedId(note.id);
    setMenu({
      noteId: note.id,
      x: Math.min(event.clientX, window.innerWidth - 220),
      y: Math.min(event.clientY, window.innerHeight - 180)
    });
  }

  function togglePick(id) {
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function deleteIds(ids) {
    const allowed = ids.filter((id) => deletableIds.includes(id));
    if (!allowed.length) {
      window.alert('You cannot delete a note another user tagged you in.');
      return;
    }
    const label = allowed.length === 1 ? 'Delete this note?' : `Delete ${allowed.length} notes?`;
    if (!window.confirm(label)) return;
    await run(async () => {
      if (allowed.length === 1) await api.deleteNote(allowed[0]);
      else await api.deleteNotes(allowed);
      setPicked([]);
      setSelecting(false);
      setSelectedId((current) => (allowed.includes(current) ? null : current));
    });
  }

  const menuNote = menu ? notes.find((note) => note.id === menu.noteId) : null;

  return (
    <div className="quick-desk-grid">
      <div className="quick-desk-list">
        {selecting && (
          <div className="note-select-bar">
            <span>{pickedDeletable.length} selected</span>
            <button className="btn btn-ghost" onClick={() => setPicked(deletableIds)}>Select all</button>
            <button className="btn btn-danger" disabled={!pickedDeletable.length} onClick={() => deleteIds(pickedDeletable)}>
              Delete selected
            </button>
            <button className="btn btn-ghost" onClick={() => { setSelecting(false); setPicked([]); }}>Cancel</button>
          </div>
        )}
        {notes.map((note) => (
          <button
            key={note.id}
            className={classNames('note-item', selectedId === note.id && 'active', picked.includes(note.id) && 'picked')}
            onClick={() => {
              setSelectedId(note.id);
              if (selecting && canDeleteNote(note, user.id)) togglePick(note.id);
            }}
            onContextMenu={(event) => openMenu(event, note)}
          >
            <b>{selecting ? `${picked.includes(note.id) ? '☑' : '☐'} ` : ''}{note.pinned ? 'PIN · ' : ''}{note.title}</b>
            <small>{canDeleteNote(note, user.id) ? ((note.tags || []).join(' · ') || 'Note') : 'Tagged by another user'}</small>
          </button>
        ))}
        {!notes.length && <div className="empty">No notes yet.</div>}
      </div>
      <div
        className="quick-desk-use"
        onContextMenu={(event) => {
          if (selected) openMenu(event, selected);
        }}
      >
        {selected ? (
          <>
            <b>{selected.title}</b>
            <p>{selected.body || 'No body yet.'}</p>
            <div className="row">
              <button className="btn btn-ghost" onClick={() => run(() => api.updateNote(selected.id, { pinned: !selected.pinned }))}>
                {selected.pinned ? 'Unpin' : 'Pin'}
              </button>
            </div>
            {!canDeleteNote(selected, user.id) && <p className="muted">You cannot delete a note another user tagged you in.</p>}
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
      {menu && menuNote && (
        <div
          className="note-menu"
          style={{ left: menu.x, top: menu.y }}
          onClick={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
        >
          <button
            type="button"
            disabled={!canDeleteNote(menuNote, user.id)}
            onClick={() => {
              setMenu(null);
              deleteIds([menuNote.id]);
            }}
          >
            Delete
          </button>
          <button
            type="button"
            onClick={() => {
              setMenu(null);
              setSelecting(true);
              if (canDeleteNote(menuNote, user.id)) setPicked([menuNote.id]);
            }}
          >
            Select multiple
          </button>
          <button
            type="button"
            disabled={!pickedDeletable.length}
            onClick={() => {
              setMenu(null);
              deleteIds(pickedDeletable);
            }}
          >
            Delete selected
          </button>
          <button
            type="button"
            disabled={!deletableIds.length}
            onClick={() => {
              setMenu(null);
              setSelecting(true);
              setPicked(deletableIds);
              deleteIds(deletableIds);
            }}
          >
            Delete all
          </button>
          {!canDeleteNote(menuNote, user.id) && <p>Tagged by another user. This note stays.</p>}
        </div>
      )}
    </div>
  );
}

function QuickHours({ now, onOpenHour }) {
  const hourKey = Math.floor(now / 3_600_000);
  const [hours, setHours] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setError('');
    api.dailyHours()
      .then((payload) => {
        if (!cancelled) setHours(payload);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'The saved hours could not be loaded.');
      });
    return () => {
      cancelled = true;
    };
  }, [hourKey]);

  if (error) return <div className="empty">{error}</div>;
  if (!hours) return <div className="empty">Loading saved hours…</div>;

  return (
    <div className="quick-hours">
      <p className="tiny">Each saved hour keeps that hour&apos;s cards. After 24, the oldest hour leaves this row and stays in earlier hours.</p>
      <div className="hour-strip">
        {(hours.recent || []).map((hour) => (
          <button
            key={hour.hourKey}
            type="button"
            className={classNames('btn btn-ghost', hour.current && 'active')}
            onClick={() => onOpenHour?.({ hourKey: hour.hourKey, label: hour.label })}
          >
            {hour.label}
          </button>
        ))}
      </div>
      {!!hours.preserved?.length && (
        <div className="hour-preserved">
          <div className="tiny">Earlier hours</div>
          {hours.preserved.slice().reverse().map((hour) => (
            <button
              key={hour.hourKey}
              type="button"
              className="btn btn-ghost"
              onClick={() => onOpenHour?.({ hourKey: hour.hourKey, label: formatDateTime(hour.startedAt) })}
            >
              {formatDateTime(hour.startedAt)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function QuickReminders({ reminders, now, run, user, users }) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueAt, setDueAt] = useState(defaultReminderValue);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState([]);
  const { menu, setMenu, openMenu } = useDeskMenu();
  const open = reminders.filter((item) => !item.done);
  const done = reminders.filter((item) => item.done).slice().reverse();
  const deletableIds = reminders.filter((item) => canDeleteReminder(item, user.id)).map((item) => item.id);
  const pickedDeletable = picked.filter((id) => deletableIds.includes(id));
  const menuReminder = menu ? reminders.find((item) => item.id === menu.id) : null;

  function togglePick(id) {
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function deleteIds(ids) {
    const allowed = ids.filter((id) => deletableIds.includes(id));
    if (!allowed.length) {
      window.alert('You cannot delete a reminder another user tagged you in.');
      return;
    }
    const label = allowed.length === 1 ? 'Delete this reminder?' : `Delete ${allowed.length} reminders?`;
    if (!window.confirm(label)) return;
    await run(async () => {
      if (allowed.length === 1) await api.deleteReminder(allowed[0]);
      else await api.deleteReminders(allowed);
      setPicked([]);
      setSelecting(false);
    });
  }

  return (
    <div className="quick-desk-grid">
      <div className="quick-desk-list">
        {selecting && (
          <DeskSelectBar
            count={pickedDeletable.length}
            onSelectAll={() => setPicked(deletableIds)}
            onDelete={() => deleteIds(pickedDeletable)}
            onCancel={() => { setSelecting(false); setPicked([]); }}
          />
        )}
        {open.map((reminder) => {
          const due = reminder.dueAt && new Date(reminder.dueAt).getTime() <= now;
          const audience = reminderAudience(reminder, user?.id, users);
          const allowed = canDeleteReminder(reminder, user.id);
          return (
            <div
              key={reminder.id}
              className={classNames('quick-reminder', due && 'due', picked.includes(reminder.id) && 'picked')}
              onClick={() => {
                if (selecting && allowed) togglePick(reminder.id);
              }}
              onContextMenu={(event) => openMenu(event, reminder.id)}
            >
              <div>
                <b>{selecting ? `${picked.includes(reminder.id) ? '☑' : '☐'} ` : ''}{reminder.title}</b>
                <div className="tiny">{formatDateTime(reminder.dueAt)}{audience ? ` · ${audience}` : ''}{allowed ? '' : ' · Tagged by another user'}</div>
                {reminder.notes && <p>{reminder.notes}</p>}
              </div>
              {!selecting && (
                <div className="row">
                  <button className="btn btn-primary" onClick={() => run(() => api.updateReminder(reminder.id, { done: true }))}>Done</button>
                  <button className="btn btn-ghost" onClick={() => run(() => api.snoozeReminder(reminder.id, { minutes: 60 }))}>1h</button>
                  <button className="btn btn-danger" disabled={!allowed} onClick={() => run(() => api.deleteReminder(reminder.id))}>Delete</button>
                </div>
              )}
            </div>
          );
        })}
        {!open.length && <div className="empty">No open reminders.</div>}
        {done.map((reminder) => {
          const allowed = canDeleteReminder(reminder, user.id);
          return (
            <div
              key={reminder.id}
              className={classNames('quick-reminder', picked.includes(reminder.id) && 'picked')}
              onClick={() => {
                if (selecting && allowed) togglePick(reminder.id);
              }}
              onContextMenu={(event) => openMenu(event, reminder.id)}
            >
              <div>
                <b>{selecting ? `${picked.includes(reminder.id) ? '☑' : '☐'} ` : ''}{reminder.title}</b>
                <div className="tiny">Done · {formatDateTime(reminder.dueAt)}{allowed ? '' : ' · Tagged by another user'}</div>
              </div>
              {!selecting && (
                <button className="btn btn-ghost" onClick={() => run(() => api.updateReminder(reminder.id, { done: false }))}>Reopen</button>
              )}
            </div>
          );
        })}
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
      <DeskMenu
        menu={menuReminder ? menu : null}
        canDelete={canDeleteReminder(menuReminder, user.id)}
        blockedText="Tagged by another user. This reminder stays."
        pickedCount={pickedDeletable.length}
        deletableCount={deletableIds.length}
        onDelete={() => {
          setMenu(null);
          deleteIds([menuReminder.id]);
        }}
        onSelectMultiple={() => {
          setMenu(null);
          setSelecting(true);
          if (canDeleteReminder(menuReminder, user.id)) setPicked([menuReminder.id]);
        }}
        onDeleteSelected={() => {
          setMenu(null);
          deleteIds(pickedDeletable);
        }}
        onDeleteAll={() => {
          setMenu(null);
          setSelecting(true);
          setPicked(deletableIds);
          deleteIds(deletableIds);
        }}
      />
    </div>
  );
}

function QuickFocus({ workspace, now, run, user }) {
  const running = workspace.runningFocus;
  const [intention, setIntention] = useState('');
  const [note, setNote] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState([]);
  const { menu, setMenu, openMenu } = useDeskMenu();
  const today = workspace.focusTodayMs || 0;
  const extra = running ? Math.max(0, now - new Date(running.startedAt).getTime() - (running.elapsedMs || 0)) : 0;
  const sessions = workspace.focusSessions || [];
  const deletableIds = sessions.filter((session) => canDeleteFocus(session, user.id)).map((session) => session.id);
  const pickedDeletable = picked.filter((id) => deletableIds.includes(id));
  const menuSession = menu ? sessions.find((session) => session.id === menu.id) : null;

  function togglePick(id) {
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function focusBlockText(session) {
    if (taggedByOther(session, user.id)) return 'Tagged by another user. This session stays.';
    if (session && !session.endedAt) return 'Stop focus before deleting this session.';
    return '';
  }

  async function deleteIds(ids) {
    const allowed = ids.filter((id) => deletableIds.includes(id));
    if (!allowed.length) {
      window.alert(focusBlockText(menuSession) || 'You cannot delete a focus session another user tagged you in.');
      return;
    }
    const label = allowed.length === 1 ? 'Delete this focus session?' : `Delete ${allowed.length} focus sessions?`;
    if (!window.confirm(label)) return;
    await run(async () => {
      if (allowed.length === 1) await api.deleteFocus(allowed[0]);
      else await api.deleteFocusSessions(allowed);
      setPicked([]);
      setSelecting(false);
    });
  }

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
        {selecting && (
          <DeskSelectBar
            count={pickedDeletable.length}
            onSelectAll={() => setPicked(deletableIds)}
            onDelete={() => deleteIds(pickedDeletable)}
            onCancel={() => { setSelecting(false); setPicked([]); }}
          />
        )}
        {sessions.map((session) => {
          const end = session.endedAt ? new Date(session.endedAt).getTime() : now;
          const ms = Math.max(0, end - new Date(session.startedAt).getTime());
          const allowed = canDeleteFocus(session, user.id);
          return (
            <div
              key={session.id}
              className={classNames('session', picked.includes(session.id) && 'picked')}
              onClick={() => {
                if (selecting && allowed) togglePick(session.id);
              }}
              onContextMenu={(event) => openMenu(event, session.id)}
            >
              <div>
                <b>{selecting ? `${picked.includes(session.id) ? '☑' : '☐'} ` : ''}{session.intention}</b>
                <div className="tiny">{formatDateTime(session.startedAt)} · {formatDuration(ms)}{allowed || !session.endedAt ? '' : ' · Tagged by another user'}</div>
                {session.note && <p>{session.note}</p>}
              </div>
              {session.endedAt && !selecting && (
                <button className="btn btn-ghost" disabled={!allowed} onClick={() => run(() => api.deleteFocus(session.id))}>Delete</button>
              )}
            </div>
          );
        })}
      </div>
      <DeskMenu
        menu={menuSession ? menu : null}
        canDelete={canDeleteFocus(menuSession, user.id)}
        blockedText={focusBlockText(menuSession)}
        pickedCount={pickedDeletable.length}
        deletableCount={deletableIds.length}
        onDelete={() => {
          setMenu(null);
          deleteIds([menuSession.id]);
        }}
        onSelectMultiple={() => {
          setMenu(null);
          setSelecting(true);
          if (canDeleteFocus(menuSession, user.id)) setPicked([menuSession.id]);
        }}
        onDeleteSelected={() => {
          setMenu(null);
          deleteIds(pickedDeletable);
        }}
        onDeleteAll={() => {
          setMenu(null);
          setSelecting(true);
          setPicked(deletableIds);
          deleteIds(deletableIds);
        }}
      />
    </div>
  );
}

function QuickTomorrow({ plan, run, user }) {
  const date = tomorrowStamp();
  const [notes, setNotes] = useState(plan?.notes || '');
  const [item, setItem] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState([]);
  const { menu, setMenu, openMenu } = useDeskMenu();
  const items = plan?.items || [];
  const deletableIds = items.filter((row) => canDeletePlanItem(row, user.id)).map((row) => row.id);
  const pickedDeletable = picked.filter((id) => deletableIds.includes(id));
  const menuItem = menu ? items.find((row) => row.id === menu.id) : null;

  useEffect(() => {
    setNotes(plan?.notes || '');
  }, [date]);

  function togglePick(id) {
    setPicked((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));
  }

  async function deleteIds(ids) {
    const allowed = ids.filter((id) => deletableIds.includes(id));
    if (!allowed.length) {
      window.alert('You cannot delete a tomorrow item another user tagged you in.');
      return;
    }
    const label = allowed.length === 1 ? 'Delete this tomorrow item?' : `Delete ${allowed.length} tomorrow items?`;
    if (!window.confirm(label)) return;
    await run(async () => {
      await api.deletePlanItems(date, allowed);
      setPicked([]);
      setSelecting(false);
    });
  }

  return (
    <div className="quick-desk-use wide">
      <div className="field">
        <label>Tomorrow notes</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What should be waiting for you tomorrow?" />
      </div>
      <div className="stack tight">
        {selecting && (
          <DeskSelectBar
            count={pickedDeletable.length}
            onSelectAll={() => setPicked(deletableIds)}
            onDelete={() => deleteIds(pickedDeletable)}
            onCancel={() => { setSelecting(false); setPicked([]); }}
          />
        )}
        {items.map((row) => {
          const allowed = canDeletePlanItem(row, user.id);
          return (
            <label
              key={row.id}
              className={classNames('check-row', picked.includes(row.id) && 'picked')}
              onClick={(event) => {
                if (!selecting) return;
                event.preventDefault();
                if (allowed) togglePick(row.id);
              }}
              onContextMenu={(event) => openMenu(event, row.id)}
            >
              <input
                type="checkbox"
                checked={selecting ? picked.includes(row.id) : row.done}
                disabled={selecting && !allowed}
                onChange={() => {
                  if (selecting) return;
                  const next = items.map((entry) => entry.id === row.id ? { ...entry, done: !entry.done } : entry);
                  run(() => api.savePlan(date, { notes, items: next }));
                }}
              />
              <span className={row.done ? 'done-text' : ''}>{row.text}{allowed ? '' : ' · Tagged by another user'}</span>
            </label>
          );
        })}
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
      <DeskMenu
        menu={menuItem ? menu : null}
        canDelete={canDeletePlanItem(menuItem, user.id)}
        blockedText="Tagged by another user. This item stays."
        pickedCount={pickedDeletable.length}
        deletableCount={deletableIds.length}
        onDelete={() => {
          setMenu(null);
          deleteIds([menuItem.id]);
        }}
        onSelectMultiple={() => {
          setMenu(null);
          setSelecting(true);
          if (canDeletePlanItem(menuItem, user.id)) setPicked([menuItem.id]);
        }}
        onDeleteSelected={() => {
          setMenu(null);
          deleteIds(pickedDeletable);
        }}
        onDeleteAll={() => {
          setMenu(null);
          setSelecting(true);
          setPicked(deletableIds);
          deleteIds(deletableIds);
        }}
      />
    </div>
  );
}
