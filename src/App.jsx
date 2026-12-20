import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import {
  classNames,
  formatClock,
  formatDate,
  formatDateTime,
  formatDuration,
  isOpen,
  isOverdue,
  liveMs,
  todayStamp
} from './utils.js';

const PAGES = [
  ['dashboard', 'Dashboard'],
  ['tasks', 'My tasks'],
  ['team', 'Team board'],
  ['modules', 'Modules'],
  ['updates', 'System updates'],
  ['time', 'Time report'],
  ['settings', 'Settings']
];

export default function App() {
  const [meta, setMeta] = useState(null);
  const [user, setUser] = useState(null);
  const [data, setData] = useState(null);
  const [page, setPage] = useState('dashboard');
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [selectedModule, setSelectedModule] = useState(null);
  const [showNewTask, setShowNewTask] = useState(false);
  const [showNewUpdate, setShowNewUpdate] = useState(false);
  const [stopOpen, setStopOpen] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [booting, setBooting] = useState(true);

  async function refresh() {
    const next = await api.bootstrap();
    setData(next);
    setUser(next.me);
    return next;
  }

  useEffect(() => {
    api.meta().then(setMeta).catch(() => {});
    api
      .me()
      .then(() => refresh())
      .catch(() => setUser(null))
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    const id = setInterval(() => refresh().catch(() => {}), 15000);
    return () => clearInterval(id);
  }, [user]);

  const selectedTask = data?.tasks.find((t) => t.id === selectedTaskId) || null;
  const myTimer = data?.timers?.[user?.id] || null;

  async function run(fn) {
    setError('');
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  if (booting) return <div className="login-panel">Loading tracker…</div>;
  if (!user) {
    return (
      <Login
        meta={meta}
          onLogin={async (creds) => {
          await api.login(creds);
          setPage('dashboard');
          setSelectedTaskId(null);
          setSelectedModule(null);
          await refresh();
        }}
      />
    );
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div>
          <div className="brand-kicker">Team work tracker</div>
          <h1>Issam & Ali</h1>
        </div>
        <nav className="nav">
          {PAGES.map(([id, label]) => (
            <button
              key={id}
              className={page === id && !selectedTask && !selectedModule ? 'active' : ''}
              onClick={() => {
                setPage(id);
                setSelectedTaskId(null);
                setSelectedModule(null);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="side-user">
          <div className={classNames('avatar', user.id)}>{user.initials}</div>
          <div>
            <b>{user.name}</b>
            <div className="tiny">Signed in</div>
          </div>
        </div>
      </aside>
      <main className="main">
        <div className="topbar">
          <div>
            <div className="tiny">{selectedTask ? selectedTask.taskId : selectedModule || 'Workspace'}</div>
            <h2>
              {selectedTask
                ? selectedTask.title
                : selectedModule
                  ? selectedModule
                  : PAGES.find((p) => p[0] === page)?.[1]}
            </h2>
          </div>
          <div className="top-actions">
            {myTimer && (
              <div className="timer-pill">
                <span>{myTimer.task?.taskId}</span>
                <strong>{formatClock(now - new Date(myTimer.startedAt).getTime())}</strong>
                <button className="btn btn-copper" onClick={() => setStopOpen(true)}>
                  Stop
                </button>
              </div>
            )}
            <button className={classNames('btn', user.id === 'ali' ? 'btn-teal' : 'btn-copper')} onClick={() => setShowNewTask(true)}>
              New task
            </button>
          </div>
        </div>
        {error && <p className="error">{error}</p>}
        {selectedTask ? (
          <TaskDetail
            task={selectedTask}
            data={data}
            meta={meta}
            user={user}
            now={now}
            onBack={() => setSelectedTaskId(null)}
            run={run}
            onStop={() => setStopOpen(true)}
          />
        ) : selectedModule ? (
          <ModulePage
            moduleName={selectedModule}
            data={data}
            now={now}
            onBack={() => setSelectedModule(null)}
            onOpen={setSelectedTaskId}
          />
        ) : page === 'dashboard' ? (
          <Dashboard data={data} now={now} onOpen={setSelectedTaskId} onPage={setPage} />
        ) : page === 'tasks' ? (
          <TaskList
            title="My tasks"
            tasks={data.tasks.filter((t) => t.ownerId === user.id)}
            now={now}
            onOpen={setSelectedTaskId}
          />
        ) : page === 'team' ? (
          <TaskList title="All team tasks" tasks={data.tasks} now={now} onOpen={setSelectedTaskId} showOwner />
        ) : page === 'modules' ? (
          <Modules data={data} onOpen={setSelectedModule} />
        ) : page === 'updates' ? (
          <Updates data={data} user={user} onNew={() => setShowNewUpdate(true)} run={run} />
        ) : page === 'time' ? (
          <TimeReport data={data} now={now} onOpen={setSelectedTaskId} />
        ) : (
          <Settings user={user} meta={meta} onLogout={async () => { await api.logout(); setUser(null); setData(null); setPage('dashboard'); setSelectedTaskId(null); setSelectedModule(null); }} run={run} />
        )}
      </main>
      {showNewTask && (
        <TaskModal
          meta={meta}
          user={user}
          onClose={() => setShowNewTask(false)}
          onSave={async (body) => {
            const created = await api.createTask(body);
            setShowNewTask(false);
            await refresh();
            setSelectedTaskId(created.task.id);
          }}
        />
      )}
      {showNewUpdate && (
        <UpdateModal
          meta={meta}
          user={user}
          tasks={data.tasks}
          onClose={() => setShowNewUpdate(false)}
          onSave={async (body) => {
            await api.createUpdate(body);
            setShowNewUpdate(false);
            await refresh();
            setPage('updates');
          }}
        />
      )}
      {stopOpen && myTimer && (
        <StopModal
          meta={meta}
          timer={myTimer}
          now={now}
          onClose={() => setStopOpen(false)}
          onSave={async (body) => {
            await api.stopTimer(body);
            setStopOpen(false);
            await refresh();
          }}
        />
      )}
    </div>
  );
}

function Login({ meta, onLogin }) {
  const [username, setUsername] = useState('ali');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="login-wrap">
      <section className="login-hero">
        <div>
          <div className="brand-kicker">Modules v2 · live tracker</div>
          <h1>Work, logged the moment it happens.</h1>
          <p>
            Ali and Issam sign in, open a new task with every tracker field, then keep a live timer on each piece of work so effort stays current.
          </p>
          <div className="hero-points">
            <div><b>01</b><div>New task captures module, priority, dates, blockers, remarks, and next action.</div></div>
            <div><b>02</b><div>Start, pause, and log time against the exact task you are working on.</div></div>
            <div><b>03</b><div>Dashboard, module pages, and system updates follow the original sheet rules.</div></div>
          </div>
        </div>
        <div className="tiny">Source workbook: Team Work Tracker Ali Issam - Modules v2</div>
      </section>
      <section className="login-panel">
        <form
          className="login-card"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            try {
              await onLogin({ username, password });
            } catch (err) {
              setError(err.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2>Sign in</h2>
          <p className="muted">Choose your name, then enter your password.</p>
          <div className="user-pick">
            {(meta?.users || [
              { id: 'ali', username: 'ali', name: 'Ali Abdullah', initials: 'AA' },
              { id: 'issam', username: 'issam', name: 'Issam', initials: 'IS' }
            ]).map((person) => (
              <button
                type="button"
                key={person.id}
                className={classNames(username === person.username && 'active', person.id)}
                onClick={() => setUsername(person.username)}
              >
                <div className={classNames('avatar', person.id)}>{person.initials}</div>
                <b>{person.name}</b>
              </button>
            ))}
          </div>
          <div className="field">
            <label>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          </div>
          {error && <p className="error">{error}</p>}
          <button className="btn btn-primary btn-wide" disabled={busy}>
            {busy ? 'Signing in…' : 'Enter workspace'}
          </button>
          <p className="hint">First-time passwords: Ali uses <b>ali-work</b>, Issam uses <b>issam-work</b>. Change them in Settings after login.</p>
        </form>
      </section>
    </div>
  );
}

function Dashboard({ data, now, onOpen, onPage }) {
  const d = data.dashboard;
  return (
    <div className="stack">
      <div className="grid stats">
        <Stat label="Ali open" value={d.aliOpen} />
        <Stat label="Issam open" value={d.issamOpen} />
        <Stat label="Urgent" value={d.urgent} warn />
        <Stat label="Overdue" value={d.overdue} warn />
        <Stat label="Updates awaiting" value={d.updatesAwaiting} amber />
        <Stat label="Critical open" value={d.critical} warn />
      </div>
      <div className="grid two">
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3>Urgent tasks</h3>
            <button className="btn btn-ghost" onClick={() => onPage('team')}>Open board</button>
          </div>
          <TaskTable tasks={d.urgentTasks} now={now} onOpen={onOpen} empty="No urgent tasks" />
        </div>
        <div className="card">
          <h3>Hours this week</h3>
          {data.users.map((person) => (
            <div key={person.id} className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <div className="row">
                <div className={classNames('avatar', person.id)}>{person.initials}</div>
                <div>
                  <b>{person.shortName}</b>
                  <div className="tiny">Today {formatDuration(data.hours[person.id].todayMs)}</div>
                </div>
              </div>
              <b>{formatDuration(data.hours[person.id].weekMs)}</b>
            </div>
          ))}
          <h3 style={{ marginTop: 18 }}>Recent activity</h3>
          <ul className="activity">
            {data.activity.slice(0, 8).map((item) => (
              <li key={item.id}>
                {item.message}
                <div className="tiny">{formatDateTime(item.at)}</div>
              </li>
            ))}
            {!data.activity.length && <li>No activity yet. Create the first task.</li>}
          </ul>
        </div>
      </div>
      <div className="card">
        <h3>System updates needing attention</h3>
        <UpdateTable updates={d.attentionUpdates} empty="None pending" />
      </div>
    </div>
  );
}

function Stat({ label, value, warn, amber }) {
  return (
    <div className={classNames('stat', warn && 'warn', amber && 'amber')}>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

function TaskList({ tasks, now, onOpen, showOwner, title }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('open');
  const [module, setModule] = useState('all');
  const modules = [...new Set(tasks.map((t) => t.module))];
  const filtered = tasks.filter((t) => {
    const matchQ = `${t.taskId} ${t.title} ${t.remarks} ${t.nextAction}`.toLowerCase().includes(q.toLowerCase());
    const matchStatus = status === 'all' ? true : status === 'open' ? isOpen(t) : t.status === status;
    const matchModule = module === 'all' || t.module === module;
    return matchQ && matchStatus && matchModule;
  });
  return (
    <div className="card">
      <h3>{title}</h3>
      <div className="filters">
        <input className="search" placeholder="Search tasks" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">Open</option>
          <option value="all">All</option>
          {['Not Started', 'In Progress', 'Blocked', 'Under Review', 'On Hold', 'Completed'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select value={module} onChange={(e) => setModule(e.target.value)}>
          <option value="all">All modules</option>
          {modules.map((m) => <option key={m}>{m}</option>)}
        </select>
      </div>
      <TaskTable tasks={filtered} now={now} onOpen={onOpen} showOwner={showOwner} empty="No tasks match these filters." />
    </div>
  );
}

function TaskTable({ tasks, now, onOpen, showOwner, empty }) {
  if (!tasks.length) return <div className="empty">{empty}</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {showOwner && <th>Owner</th>}
            <th>Task ID</th>
            <th>Task</th>
            <th>Module</th>
            <th>Priority</th>
            <th>Status</th>
            <th>Due</th>
            <th>Time</th>
            <th>Next action</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => (
            <tr key={task.id} className="clickable" onClick={() => onOpen(task.id)}>
              {showOwner && <td>{task.ownerName}</td>}
              <td>{task.taskId}</td>
              <td>
                {task.title}
                {task.urgent === 'Yes' && <div><span className="badge urgent">Urgent</span></div>}
                {isOverdue(task) && <div><span className="badge urgent">Overdue</span></div>}
              </td>
              <td>{task.module}</td>
              <td><span className={classNames('badge', task.priority)}>{task.priority}</span></td>
              <td><span className={classNames('badge', task.status.replaceAll(' ', ''))}>{task.status}</span></td>
              <td>{formatDate(task.dueDate)}</td>
              <td>{formatDuration(liveMs(task, now))}</td>
              <td>{task.nextAction || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TaskDetail({ task, data, meta, user, now, onBack, run, onStop }) {
  const [form, setForm] = useState(task);
  const [note, setNote] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [manualNote, setManualNote] = useState('');
  useEffect(() => setForm(task), [task]);
  const mineRunning = data.timers[user.id]?.taskId === task.id;
  const elapsed = liveMs(task, now);
  const estimateMs = (task.estimateHours || 0) * 3600000;

  return (
    <div className="stack">
      <button className="btn btn-ghost" onClick={onBack}>Back</button>
      <div className="task-layout">
        <div className="stack">
          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div className="tiny">{task.ownerName} · {task.module}</div>
                <div className="clock">{formatClock(elapsed)}</div>
                <div className="tiny">
                  {task.sessionCount} session{task.sessionCount === 1 ? '' : 's'}
                  {estimateMs ? ` · estimate ${task.estimateHours}h · ${Math.min(100, Math.round((elapsed / estimateMs) * 100))}%` : ''}
                </div>
              </div>
              <div className="row">
                {mineRunning ? (
                  <button className="btn btn-copper" onClick={onStop}>Stop timer</button>
                ) : (
                  <button className="btn btn-teal" onClick={() => run(() => api.startTimer(task.id))}>Start timer</button>
                )}
              </div>
            </div>
          </div>
          <div className="card">
            <h3>Task details</h3>
            <div className="split">
              <Field label="Task / deliverable"><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
              <Field label="Owner">
                <select value={form.ownerId} onChange={(e) => setForm({ ...form, ownerId: e.target.value })}>
                  {data.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </Field>
              <Field label="System / module">
                <select value={form.module} onChange={(e) => setForm({ ...form, module: e.target.value })}>
                  {meta.modules.map((m) => <option key={m.id}>{m.id}</option>)}
                </select>
              </Field>
              <Field label="Priority">
                <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                  {meta.priorities.map((p) => <option key={p}>{p}</option>)}
                </select>
              </Field>
              <Field label="Status">
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  {meta.statuses.map((s) => <option key={s}>{s}</option>)}
                </select>
              </Field>
              <Field label="Urgent attention?">
                <select value={form.urgent} onChange={(e) => setForm({ ...form, urgent: e.target.value })}>
                  <option>No</option><option>Yes</option>
                </select>
              </Field>
              <Field label="Start date"><input type="date" value={form.startDate || ''} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
              <Field label="Due date"><input type="date" value={form.dueDate || ''} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
              <Field label="Action / update type">
                <select value={form.actionType} onChange={(e) => setForm({ ...form, actionType: e.target.value })}>
                  {meta.actionTypes.map((s) => <option key={s}>{s}</option>)}
                </select>
              </Field>
              <Field label="Estimate (hours)"><input type="number" min="0" step="0.25" value={form.estimateHours || 0} onChange={(e) => setForm({ ...form, estimateHours: e.target.value })} /></Field>
            </div>
            <Field label="Blocked / dependency"><input value={form.blocked || ''} onChange={(e) => setForm({ ...form, blocked: e.target.value })} /></Field>
            <Field label="Next action"><input value={form.nextAction || ''} onChange={(e) => setForm({ ...form, nextAction: e.target.value })} /></Field>
            <Field label="Remarks – detailed work done"><textarea value={form.remarks || ''} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
            <div className="row">
              <button className="btn btn-primary" onClick={() => run(() => api.updateTask(task.id, form))}>Save changes</button>
              <button className="btn btn-danger" onClick={() => { if (confirm('Delete this task and its time log?')) run(async () => { await api.deleteTask(task.id); onBack(); }); }}>Delete</button>
              <span className="tiny">Last updated {formatDate(task.lastUpdated)}</span>
            </div>
          </div>
        </div>
        <div className="stack">
          <div className="card">
            <h3>Log work done</h3>
            <Field label="What did you just finish or decide?">
              <textarea value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <button className="btn btn-primary" onClick={() => run(async () => { await api.addNote(task.id, { note, nextAction: form.nextAction, actionType: form.actionType }); setNote(''); })}>Add remark</button>
          </div>
          <div className="card">
            <h3>Add time manually</h3>
            <Field label="Minutes"><input type="number" min="1" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></Field>
            <Field label="Note"><input value={manualNote} onChange={(e) => setManualNote(e.target.value)} /></Field>
            <button className="btn btn-ghost" onClick={() => run(async () => { await api.addTime(task.id, { minutes: Number(minutes), note: manualNote }); setManualNote(''); })}>Add time</button>
          </div>
          <div className="card">
            <h3>Time sessions</h3>
            {(task.sessions || []).map((session) => (
              <div className="session" key={session.id}>
                <div>
                  <b>{session.userName}</b> · {session.source === 'manual' ? 'Manual' : session.endedAt ? 'Timer' : 'Running'}
                  <div className="tiny">{formatDateTime(session.startedAt)} → {session.endedAt ? formatDateTime(session.endedAt) : 'now'}</div>
                  {session.note && <div>{session.note}</div>}
                </div>
                <div>
                  <b>{formatDuration(session.endedAt ? session.durationMs : now - new Date(session.startedAt).getTime())}</b>
                  {session.userId === user.id && session.endedAt && (
                    <div><button className="btn btn-ghost" onClick={() => run(() => api.deleteSession(session.id))}>Remove</button></div>
                  )}
                </div>
              </div>
            ))}
            {!task.sessions?.length && <div className="empty">No time logged yet. Start the timer when work begins.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

function Modules({ data, onOpen }) {
  return (
    <div className="grid module-grid">
      {data.modules.map((mod) => (
        <button key={mod.id} className="card module-card" onClick={() => onOpen(mod.id)} style={{ textAlign: 'left' }}>
          <div className="tiny">{mod.scope}</div>
          <h3>{mod.name}</h3>
          <div className="row">
            <span className="badge">Ali {mod.openAli}</span>
            <span className="badge">Issam {mod.openIssam}</span>
            <span className="badge urgent">Urgent {mod.urgent}</span>
            <span className="badge amber">Updates {mod.updatesAwaiting}</span>
          </div>
        </button>
      ))}
    </div>
  );
}

function ModulePage({ moduleName, data, now, onBack, onOpen }) {
  const mod = data.modules.find((m) => m.id === moduleName);
  const tasks = data.tasks.filter((t) => t.module === moduleName);
  const updates = data.updates.filter((u) => u.module === moduleName);
  return (
    <div className="stack">
      <button className="btn btn-ghost" onClick={onBack}>All modules</button>
      <div className="grid stats">
        <Stat label="Open tasks" value={mod.openAli + mod.openIssam} />
        <Stat label="Overdue" value={mod.overdue} warn />
        <Stat label="Urgent" value={mod.urgent} warn />
        <Stat label="Blocked" value={mod.blocked} warn />
        <Stat label="Updates awaiting" value={mod.updatesAwaiting} amber />
        <Stat label="Logged tasks" value={mod.taskCount} />
      </div>
      <div className="card">
        <h3>Tasks – Ali Abdullah & Issam</h3>
        <TaskTable tasks={tasks} now={now} onOpen={onOpen} showOwner empty="No tasks logged for this module yet" />
      </div>
      <div className="card">
        <h3>System updates</h3>
        <UpdateTable updates={updates} empty="No system updates for this module yet" />
      </div>
    </div>
  );
}

function Updates({ data, user, onNew, run }) {
  return (
    <div className="stack">
      <div className="row">
        <button className="btn btn-primary" onClick={onNew}>Log system update</button>
      </div>
      <div className="card">
        <h3>System update register</h3>
        {data.updates.map((update) => (
          <div key={update.id} className="session">
            <div>
              <b>{update.updateId}</b> · {update.module} · {update.updateType}
              <div>{update.change}</div>
              <div className="tiny">{update.reason || 'No reason recorded'} · Owner {update.owner} · {formatDate(update.date)}</div>
              {update.actionRequired && <div>Action required: {update.actionRequired}</div>}
              {update.acknowledgedBy && <div className="tiny">Acknowledged by {update.acknowledgedBy} on {formatDate(update.acknowledgedDate)}</div>}
            </div>
            <div className="stack">
              <span className={classNames('badge', update.status.replaceAll(' ', ''))}>{update.status}</span>
              {update.urgent === 'Yes' && <span className="badge urgent">Urgent</span>}
              {update.status === 'Needs Acknowledgement' && (
                <button className="btn btn-teal" onClick={() => run(() => api.ackUpdate(update.id, {}))}>Acknowledge</button>
              )}
              {update.status === 'Acknowledged' && (
                <button className="btn btn-ghost" onClick={() => run(() => api.patchUpdate(update.id, { status: 'Implemented' }))}>Mark implemented</button>
              )}
            </div>
          </div>
        ))}
        {!data.updates.length && <div className="empty">No system updates logged yet. Record every change the other person needs to know.</div>}
      </div>
    </div>
  );
}

function UpdateTable({ updates, empty }) {
  if (!updates.length) return <div className="empty">{empty}</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Update ID</th>
            <th>Date</th>
            <th>Module</th>
            <th>Update / change made</th>
            <th>Status</th>
            <th>Action required</th>
          </tr>
        </thead>
        <tbody>
          {updates.map((u) => (
            <tr key={u.id}>
              <td>{u.updateId}</td>
              <td>{formatDate(u.date)}</td>
              <td>{u.module}</td>
              <td>{u.change}</td>
              <td><span className={classNames('badge', u.status.replaceAll(' ', ''))}>{u.status}</span></td>
              <td>{u.actionRequired || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TimeReport({ data, now, onOpen }) {
  const rows = data.tasks
    .map((task) => ({ ...task, live: liveMs(task, now) }))
    .sort((a, b) => b.live - a.live);
  const total = rows.reduce((sum, t) => sum + t.live, 0);
  return (
    <div className="stack">
      <div className="grid stats">
        <Stat label="Team hours" value={formatDuration(total)} />
        <Stat label="Ali today" value={formatDuration(data.hours.ali.todayMs)} />
        <Stat label="Issam today" value={formatDuration(data.hours.issam.todayMs)} />
        <Stat label="Ali week" value={formatDuration(data.hours.ali.weekMs)} />
        <Stat label="Issam week" value={formatDuration(data.hours.issam.weekMs)} />
        <Stat label="Running timers" value={Object.values(data.timers).filter(Boolean).length} />
      </div>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3>Effort by task</h3>
          <a className="btn btn-ghost" href="/api/export.csv">Export CSV</a>
        </div>
        <TaskTable tasks={rows} now={now} onOpen={onOpen} showOwner empty="No time logged yet." />
      </div>
    </div>
  );
}

function Settings({ user, meta, onLogout, run }) {
  const [currentPassword, setCurrent] = useState('');
  const [nextPassword, setNext] = useState('');
  const [ok, setOk] = useState('');
  return (
    <div className="grid two">
      <div className="card">
        <h3>Change password</h3>
        <Field label="Current password"><input type="password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <Field label="New password"><input type="password" value={nextPassword} onChange={(e) => setNext(e.target.value)} /></Field>
        <button className="btn btn-primary" onClick={() => run(async () => { await api.password({ currentPassword, nextPassword }); setOk('Password updated.'); setCurrent(''); setNext(''); })}>Save password</button>
        {ok && <p className="tiny">{ok}</p>}
      </div>
      <div className="card">
        <h3>Workspace</h3>
        <p>Signed in as {user.name}.</p>
        <p className="muted">This app follows the Modules v2 tracker: task fields, module pages, urgent flags, and the system update register. Tasks and time logs are saved in MongoDB.</p>
        <p><a href={meta.sheetUrl} target="_blank" rel="noreferrer">Open the original Google Sheet</a></p>
        <button className="btn btn-ghost" onClick={onLogout}>Sign out</button>
      </div>
    </div>
  );
}

function TaskModal({ meta, user, onClose, onSave }) {
  const [form, setForm] = useState({
    title: '',
    ownerId: user.id,
    module: 'Operations',
    priority: 'Medium',
    status: 'Not Started',
    startDate: todayStamp(),
    dueDate: '',
    urgent: 'No',
    blocked: '',
    remarks: '',
    nextAction: '',
    actionType: 'Started',
    estimateHours: ''
  });
  const [error, setError] = useState('');
  return (
    <div className="modal-back" onClick={onClose}>
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await onSave(form);
          } catch (err) {
            setError(err.message);
          }
        }}
      >
        <h3>New task</h3>
        <p className="muted">Every field from the tracker is captured here. A task ID is assigned automatically.</p>
        <Field label="Task / deliverable"><input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
        <div className="split">
          <Field label="Owner">
            <select value={form.ownerId} onChange={(e) => setForm({ ...form, ownerId: e.target.value })}>
              <option value="ali">Ali Abdullah</option>
              <option value="issam">Issam</option>
            </select>
          </Field>
          <Field label="System / module">
            <select value={form.module} onChange={(e) => setForm({ ...form, module: e.target.value })}>
              {meta.modules.map((m) => <option key={m.id}>{m.id}</option>)}
            </select>
          </Field>
          <Field label="Priority">
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
              {meta.priorities.map((p) => <option key={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Status">
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              {meta.statuses.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Start date"><input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
          <Field label="Due date"><input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
          <Field label="Urgent attention?">
            <select value={form.urgent} onChange={(e) => setForm({ ...form, urgent: e.target.value })}>
              <option>No</option><option>Yes</option>
            </select>
          </Field>
          <Field label="Action / update type">
            <select value={form.actionType} onChange={(e) => setForm({ ...form, actionType: e.target.value })}>
              {meta.actionTypes.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Blocked / dependency"><input value={form.blocked} onChange={(e) => setForm({ ...form, blocked: e.target.value })} /></Field>
        <Field label="Next action"><input value={form.nextAction} onChange={(e) => setForm({ ...form, nextAction: e.target.value })} /></Field>
        <Field label="Remarks – detailed work done"><textarea value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
        <Field label="Estimate (hours, optional)"><input type="number" min="0" step="0.25" value={form.estimateHours} onChange={(e) => setForm({ ...form, estimateHours: e.target.value })} /></Field>
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button className="btn btn-primary">Create task</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

function UpdateModal({ meta, user, tasks, onClose, onSave }) {
  const [form, setForm] = useState({
    date: todayStamp(),
    module: 'Operations',
    change: '',
    reason: '',
    affectedTaskIds: '',
    owner: user.id === 'ali' ? 'Ali Abdullah' : 'Issam',
    impact: '',
    actionRequired: '',
    status: 'Needs Acknowledgement',
    urgent: 'No',
    remarks: '',
    updateType: 'New Feature'
  });
  const [error, setError] = useState('');
  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={async (e) => { e.preventDefault(); try { await onSave(form); } catch (err) { setError(err.message); } }}>
        <h3>Log system update</h3>
        <div className="split">
          <Field label="Date"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="System / module">
            <select value={form.module} onChange={(e) => setForm({ ...form, module: e.target.value })}>
              {meta.modules.map((m) => <option key={m.id}>{m.id}</option>)}
            </select>
          </Field>
          <Field label="Owner">
            <select value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })}>
              {meta.updateOwners.map((o) => <option key={o}>{o}</option>)}
            </select>
          </Field>
          <Field label="Update type">
            <select value={form.updateType} onChange={(e) => setForm({ ...form, updateType: e.target.value })}>
              {meta.updateTypes.map((o) => <option key={o}>{o}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Update / change made"><textarea required value={form.change} onChange={(e) => setForm({ ...form, change: e.target.value })} /></Field>
        <Field label="Reason / requirement"><textarea value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
        <Field label="Affected task ID(s)"><input value={form.affectedTaskIds} onChange={(e) => setForm({ ...form, affectedTaskIds: e.target.value })} placeholder={tasks.slice(0, 3).map((t) => t.taskId).join(', ') || 'A-001, I-001'} /></Field>
        <Field label="Impact / compatibility notes"><textarea value={form.impact} onChange={(e) => setForm({ ...form, impact: e.target.value })} /></Field>
        <Field label="Action required from other person"><textarea value={form.actionRequired} onChange={(e) => setForm({ ...form, actionRequired: e.target.value })} /></Field>
        <div className="split">
          <Field label="Status">
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              {meta.updateStatuses.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Urgent attention?">
            <select value={form.urgent} onChange={(e) => setForm({ ...form, urgent: e.target.value })}>
              <option>No</option><option>Yes</option>
            </select>
          </Field>
        </div>
        <Field label="Remarks"><textarea value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button className="btn btn-primary">Save update</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

function StopModal({ meta, timer, now, onClose, onSave }) {
  const [note, setNote] = useState('');
  const [nextAction, setNextAction] = useState(timer.task?.nextAction || '');
  const [status, setStatus] = useState(timer.task?.status || 'In Progress');
  const [actionType, setActionType] = useState('Progress Update');
  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={async (e) => { e.preventDefault(); await onSave({ note, nextAction, status, actionType }); }}>
        <h3>Stop timer</h3>
        <p className="muted">{timer.task?.taskId} · {timer.task?.title}</p>
        <div className="clock">{formatClock(now - new Date(timer.startedAt).getTime())}</div>
        <Field label="What was done in this session?"><textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field label="Next action"><input value={nextAction} onChange={(e) => setNextAction(e.target.value)} /></Field>
        <div className="split">
          <Field label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              {meta.statuses.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Action / update type">
            <select value={actionType} onChange={(e) => setActionType(e.target.value)}>
              {meta.actionTypes.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
        </div>
        <div className="row">
          <button className="btn btn-copper">Save time</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Keep running</button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
    </div>
  );
}
