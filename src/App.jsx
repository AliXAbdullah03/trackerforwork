import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import GanttBoard from './GanttBoard.jsx';
import Workspace from './Workspace.jsx';
import QuickDesk from './QuickDesk.jsx';
import AnalogClock from './AnalogClock.jsx';
import FocusDock from './FocusDock.jsx';
import NoteClip, { readPinnedNoteClip } from './NoteClip.jsx';
import DailyCards from './DailyCards.jsx';
import {
  classNames,
  formatClock,
  formatDate,
  formatDateTime,
  formatDuration,
  isOpen,
  isOverdue,
  liveMs,
  moduleShortName,
  todayStamp
} from './utils.js';

const PAGES = [
  ['workspace', '00  Workspace', '/workspace'],
  ['dashboard', '01  Command', '/command'],
  ['gantt', '02  Gantt board', '/gantt-board'],
  ['tasks', '03  My queue', '/my-queue'],
  ['team', '04  Team board', '/team-board'],
  ['projects', '05  Project Management', '/project-management'],
  ['modules', '06  Modules', '/modules'],
  ['updates', '07  Change log', '/change-log'],
  ['time', '08  Effort log', '/effort-log'],
  ['settings', '09  Access', '/access']
];

function cleanPath(pathname = window.location.pathname) {
  return pathname.replace(/\/+$/, '') || '/';
}

function pageFromPath(pathname = window.location.pathname) {
  const path = cleanPath(pathname);
  if (path === '/') return 'dashboard';
  return PAGES.find((item) => item[2] === path)?.[0] || 'dashboard';
}

function pathForPage(pageId) {
  return PAGES.find((item) => item[0] === pageId)?.[2] || '/command';
}

export default function App() {
  const [meta, setMeta] = useState(null);
  const [user, setUser] = useState(null);
  const [data, setData] = useState(null);
  const [page, setPage] = useState(() => pageFromPath());
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [selectedModule, setSelectedModule] = useState(null);
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [showNewTask, setShowNewTask] = useState(false);
  const [showNewUpdate, setShowNewUpdate] = useState(false);
  const [finish, setFinish] = useState(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [booting, setBooting] = useState(true);
  const [navClosed, setNavClosed] = useState(() => localStorage.getItem('tracker_nav_closed') === '1');
  const [profileMenu, setProfileMenu] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState('today');
  const [deskRequest, setDeskRequest] = useState({ section: '', nonce: 0 });
  const [noteClipOpen, setNoteClipOpen] = useState(false);
  const [noteClipPinned, setNoteClipPinned] = useState(false);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [dailyView, setDailyView] = useState({ hourKey: null, label: 'This hour' });
  const noteClipPinnedRef = useRef(false);
  noteClipPinnedRef.current = noteClipPinned;

  async function refresh() {
    const [next, nextMeta] = await Promise.all([api.bootstrap(), api.meta()]);
    setData(next);
    setUser(next.me);
    setMeta(nextMeta);
    return next;
  }

  useEffect(() => {
    api.meta().then(setMeta).catch(() => {});
    api
      .me()
      .then(async () => {
        const next = await refresh();
        if (next?.me?.id && readPinnedNoteClip(next.me.id)) setNoteClipOpen(true);
      })
      .catch(() => setUser(null))
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    const id = setInterval(() => refresh().catch(() => {}), chatOpen ? 3000 : 15000);
    return () => clearInterval(id);
  }, [user, chatOpen]);

  useEffect(() => {
    localStorage.setItem('tracker_nav_closed', navClosed ? '1' : '0');
  }, [navClosed]);

  useEffect(() => {
    if (!user) {
      setDailyOpen(false);
      return undefined;
    }
    let hour = Math.floor(Date.now() / 3_600_000);
    setDailyView({ hourKey: hour, label: 'This hour' });
    setDailyOpen(true);
    const id = setInterval(() => {
      const next = Math.floor(Date.now() / 3_600_000);
      if (next !== hour) {
        hour = next;
        setDailyView({ hourKey: next, label: 'This hour' });
        setDailyOpen(true);
      }
    }, 15000);
    return () => clearInterval(id);
  }, [user?.id]);

  useEffect(() => {
    function syncFromHistory() {
      setPage(pageFromPath());
      setSelectedTaskId(null);
      setSelectedModule(null);
      setSelectedProjectId(null);
      setProfileMenu(false);
      setNoteClipOpen((open) => open && noteClipPinnedRef.current);
    }
    window.addEventListener('popstate', syncFromHistory);
    return () => window.removeEventListener('popstate', syncFromHistory);
  }, []);

  useEffect(() => {
    if (!user) return;
    const path = cleanPath();
    const known = path === '/' || PAGES.some((item) => item[2] === path);
    if (!known || path === '/') {
      window.history.replaceState({ page: 'dashboard' }, '', '/command');
      setPage('dashboard');
    }
    const label = PAGES.find((item) => item[0] === page)?.[1].replace(/^\d+\s+/, '') || 'Command';
    document.title = `${label} // Issam & Ali`;
  }, [user, page]);

  function goToPage(pageId) {
    const nextPath = pathForPage(pageId);
    if (cleanPath() !== nextPath) {
      window.history.pushState({ page: pageId }, '', nextPath);
    }
    setPage(pageId);
    setSelectedTaskId(null);
    setSelectedModule(null);
    setSelectedProjectId(null);
    setProfileMenu(false);
    if (pageId === 'workspace') setWorkspaceTab('today');
    if (!noteClipPinned) setNoteClipOpen(false);
  }

  const selectedTask = data?.tasks.find((t) => t.id === selectedTaskId) || null;
  const myTimer = data?.timers?.[user?.id] || null;
  const myFocus = data?.workspace?.runningFocus || null;
  const finishTask = finish ? data?.tasks.find((t) => t.id === finish.taskId) || null : null;

  async function run(fn) {
    setError('');
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function signOut() {
    await api.logout();
    setUser(null);
    setData(null);
    setPage('dashboard');
    window.history.replaceState({ page: 'dashboard' }, '', '/command');
    setSelectedTaskId(null);
    setSelectedModule(null);
    setSelectedProjectId(null);
    setProfileMenu(false);
    setProfileOpen(false);
    setChatOpen(false);
    setNoteClipOpen(false);
  }

  async function toggleChat() {
    setProfileMenu(false);
    if (chatOpen) {
      setChatOpen(false);
      return;
    }
    setChatOpen(true);
    try {
      await api.readChat();
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  if (booting) return <div className="boot">Loading operations console…</div>;
  if (!user) {
    return (
      <Login
        meta={meta}
          onLogin={async (creds) => {
          await api.login(creds);
          const nextPage = pageFromPath();
          setPage(nextPage);
          if (cleanPath() === '/') window.history.replaceState({ page: nextPage }, '', pathForPage(nextPage));
          setSelectedTaskId(null);
          setSelectedModule(null);
          setSelectedProjectId(null);
          setChatOpen(false);
          const next = await refresh();
          if (next?.me?.id && readPinnedNoteClip(next.me.id)) setNoteClipOpen(true);
        }}
      />
    );
  }

  return (
    <div className={classNames('app', navClosed && 'nav-closed', chatOpen && 'chat-open')}>
      {!navClosed && (
      <aside className="sidebar">
        <div className="sidebar-head">
          <div>
            <div className="brand-kicker">OPS CONSOLE / MODULES V2</div>
            <h1>Issam & Ali</h1>
          </div>
          <button className="sidebar-close" onClick={() => { setNavClosed(true); setProfileMenu(false); }}>
            Close
          </button>
        </div>
        <nav className="nav">
          {PAGES.map(([id, label, path]) => (
            <a
              key={id}
              href={path}
              className={page === id && !selectedTask && !selectedModule && !selectedProjectId ? 'active' : ''}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                goToPage(id);
              }}
            >
              {label}
            </a>
          ))}
          <button className={chatOpen ? 'active' : ''} onClick={toggleChat}>
            10  Team chat{data?.unreadChat ? `  ${data.unreadChat}` : ''}
          </button>
        </nav>
        <div className="side-user-wrap">
          {profileMenu && (
            <div className="profile-menu">
              <button onClick={() => { setProfileMenu(false); setProfileOpen(true); }}>Change profile</button>
              <button onClick={toggleChat}>Team chat</button>
              <button onClick={signOut}>Sign out</button>
            </div>
          )}
          <button className="side-user" onClick={() => setProfileMenu((open) => !open)}>
            <div className={classNames('avatar', user.id)}>{user.initials}</div>
            <div>
              <b>{user.name}</b>
              <div className="tiny">ON SHIFT</div>
            </div>
          </button>
        </div>
      </aside>
      )}
      {navClosed && (
        <button className="sidebar-reopen" onClick={() => setNavClosed(false)}>
          Menu
        </button>
      )}
      <main className="main">
        <QuickDesk
          user={user}
          data={data}
          now={now}
          run={run}
          openSection={deskRequest.section}
          openNonce={deskRequest.nonce}
          onOpenHour={(hour) => {
            setDailyView({ hourKey: hour.hourKey, label: hour.label || 'Saved hour' });
            setDailyOpen(true);
          }}
          onOpenWorkspace={(section) => {
            if (section === 'notes') {
              setNoteClipOpen(true);
              return;
            }
            goToPage('workspace');
            setWorkspaceTab('today');
          }}
        />
        <div className="topbar">
          <div className="topbar-title">
            <div className="tiny">{selectedTask ? selectedTask.taskId : selectedProjectId ? 'PROJECT' : selectedModule ? ((data.modules || []).find((mod) => mod.id === selectedModule)?.group || 'MODULE') : 'LIVE OPERATIONS'}</div>
            <h2>
              {selectedTask
                ? selectedTask.title
                : selectedProjectId
                  ? (data.projects || []).find((project) => project.id === selectedProjectId)?.name || 'Project'
                  : selectedModule
                    ? moduleShortName((data.modules || []).find((mod) => mod.id === selectedModule) || { id: selectedModule })
                    : PAGES.find((p) => p[0] === page)?.[1].replace(/^\d+\s+/, '')}
            </h2>
          </div>
          <FocusDock
            focus={myFocus}
            now={now}
            run={run}
            onOpen={() => setDeskRequest((current) => ({ section: 'focus', nonce: current.nonce + 1 }))}
          />
          <div className="top-actions">
            <AnalogClock now={now} />
            {myTimer && (
              <div className="timer-pill">
                <span>{myTimer.task?.taskId}</span>
                <strong>{formatClock(now - new Date(myTimer.startedAt).getTime())}</strong>
                <button className="btn btn-copper" onClick={() => setFinish({ taskId: myTimer.taskId, complete: false })}>
                  Finish
                </button>
              </div>
            )}
            <button
              className={classNames('btn btn-ghost', dailyOpen && 'active')}
              aria-pressed={dailyOpen}
              onClick={() => {
                setDailyView({ hourKey: Math.floor(Date.now() / 3_600_000), label: 'This hour' });
                setDailyOpen(true);
              }}
            >
              Daily
            </button>
            <button
              className={classNames('btn btn-ghost', noteClipOpen && 'active')}
              aria-pressed={noteClipOpen}
              onClick={() => setNoteClipOpen(true)}
            >
              Notes
            </button>
            <button
              className={classNames('btn btn-ghost', chatOpen && 'active')}
              aria-pressed={chatOpen}
              onClick={toggleChat}
            >
              Team chat{data?.unreadChat ? ` ${data.unreadChat}` : ''}
            </button>
            <button className="btn btn-primary" onClick={() => setShowNewTask(true)}>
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
            onFinish={(complete = false) => setFinish({ taskId: selectedTask.id, complete })}
          />
        ) : selectedModule ? (
          <ModulePage
            moduleName={selectedModule}
            data={data}
            now={now}
            onBack={() => setSelectedModule(null)}
            onOpen={setSelectedTaskId}
          />
        ) : page === 'workspace' ? (
          <Workspace
            user={user}
            data={data}
            now={now}
            run={run}
            startTab={workspaceTab}
            onOpenNotes={() => setNoteClipOpen(true)}
            onOpenDesk={(section) => setDeskRequest((current) => ({ section, nonce: current.nonce + 1 }))}
            onTabChange={() => {
              if (!noteClipPinned) setNoteClipOpen(false);
            }}
          />
        ) : page === 'dashboard' ? (
          <Dashboard data={data} now={now} onOpen={setSelectedTaskId} onPage={goToPage} />
        ) : page === 'gantt' ? (
          <GanttBoard
            tasks={data.tasks}
            user={user}
            onOpen={setSelectedTaskId}
            onUpdate={(id, body) => run(() => api.updateTask(id, body))}
            onComplete={(task) => setFinish({ taskId: task.id, complete: true })}
          />
        ) : page === 'tasks' ? (
          <TaskList
            title="My tasks"
            tasks={data.tasks.filter((t) => t.ownerId === user.id)}
            now={now}
            onOpen={setSelectedTaskId}
          />
        ) : page === 'team' ? (
          <TaskList title="All team tasks" tasks={data.tasks} now={now} onOpen={setSelectedTaskId} showOwner />
        ) : page === 'projects' ? (
          <ProjectManagement
            data={data}
            meta={meta}
            selectedProjectId={selectedProjectId}
            onSelect={setSelectedProjectId}
            onOpenTask={setSelectedTaskId}
            onOpenModule={setSelectedModule}
            onChanged={refresh}
          />
        ) : page === 'modules' ? (
          <Modules data={data} onOpen={setSelectedModule} />
        ) : page === 'updates' ? (
          <Updates data={data} user={user} onNew={() => setShowNewUpdate(true)} run={run} />
        ) : page === 'time' ? (
          <TimeReport data={data} now={now} onOpen={setSelectedTaskId} />
        ) : (
          <Settings user={user} meta={meta} onLogout={signOut} run={run} />
        )}
      </main>
      <DailyCards
        open={dailyOpen}
        hourKey={dailyView.hourKey}
        hourLabel={dailyView.label}
        onClose={() => setDailyOpen(false)}
      />
      <NoteClip
        user={user}
        notes={data.workspace?.notes || []}
        open={noteClipOpen}
        onOpenChange={setNoteClipOpen}
        onPinnedChange={setNoteClipPinned}
        onChanged={() => refresh().catch(() => {})}
      />
      {chatOpen && (
        <ChatPanel
          user={user}
          users={data.users}
          messages={data.messages || []}
          onClose={() => setChatOpen(false)}
          onSend={async (text) => {
            await api.sendChat({ text });
            await refresh();
          }}
        />
      )}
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
            goToPage('updates');
          }}
        />
      )}
      {profileOpen && (
        <ProfileModal
          user={user}
          onClose={() => setProfileOpen(false)}
          onSave={async (name) => {
            await api.profile({ name });
            setProfileOpen(false);
            await refresh();
            const nextMeta = await api.meta();
            setMeta(nextMeta);
          }}
        />
      )}
      {finishTask && (
        <FinishModal
          meta={meta}
          task={finishTask}
          timer={myTimer?.taskId === finishTask.id ? myTimer : null}
          now={now}
          complete={Boolean(finish?.complete)}
          onClose={() => setFinish(null)}
          onSave={async (body) => {
            await api.finishTask(finishTask.id, body);
            setFinish(null);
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
          <div className="brand-kicker">STATION ACCESS / MODULES V2</div>
          <h1>Log the work. Keep the clock running.</h1>
          <p>
            Ali and Issam operate from one console. Open a task, record every field, and keep effort time attached to the job until it is closed.
          </p>
          <div className="hero-points">
            <div><b>01</b><div>New task captures module, priority, dates, blockers, remarks, and next action.</div></div>
            <div><b>02</b><div>Start the timer on a task, log updates while you work, then finish with what you did, what was achieved, and what it will do.</div></div>
            <div><b>03</b><div>Command board, module pages, and the change log follow the original tracker rules.</div></div>
          </div>
        </div>
        <div className="tiny">SOURCE: TEAM WORK TRACKER ALI ISSAM — MODULES V2</div>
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
          <h2>Shift access</h2>
          <p className="muted">Select operator, then authenticate.</p>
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
            {busy ? 'Authorizing…' : 'Enter console'}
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
              <td className="mono">{task.taskId}</td>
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

function TaskDetail({ task, data, meta, user, now, onBack, run, onFinish }) {
  const [form, setForm] = useState(task);
  const [note, setNote] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [manualNote, setManualNote] = useState('');
  useEffect(() => setForm(task), [task]);
  const mineRunning = data.timers[user.id]?.taskId === task.id;
  const elapsed = liveMs(task, now);
  const estimateMs = (task.estimateHours || 0) * 3600000;
  const workLog = task.workLog || [];

  return (
    <div className="stack">
      <button className="btn btn-ghost" onClick={onBack}>Back</button>
      <div className="task-layout">
        <div className="stack">
          <div className="card timer-board">
            <div className="row" style={{ justifyContent: 'space-between', width: '100%' }}>
              <div>
                <div className="tiny">{task.ownerName} · {task.module} · {mineRunning ? 'WORK SESSION RUNNING' : 'EFFORT CLOCK'}</div>
                <div className="clock">{mineRunning ? formatClock(now - new Date(data.timers[user.id].startedAt).getTime()) : formatClock(elapsed)}</div>
                <div className="tiny">
                  {mineRunning ? `Session live · total ${formatDuration(elapsed)}` : `${task.sessionCount} session${task.sessionCount === 1 ? '' : 's'}`}
                  {estimateMs ? ` · estimate ${task.estimateHours}h · ${Math.min(100, Math.round((elapsed / estimateMs) * 100))}%` : ''}
                </div>
              </div>
              <div className="row">
                {task.status !== 'Completed' && !mineRunning && (
                  <button className="btn btn-teal" onClick={() => run(() => api.startTimer(task.id))}>Start work</button>
                )}
                {mineRunning && (
                  <button className="btn btn-copper" onClick={() => onFinish(false)}>Finish work</button>
                )}
                {task.status !== 'Completed' && (
                  <button className="btn btn-primary" onClick={() => onFinish(true)}>Complete task</button>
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
                <ModuleSelect modules={meta.modules} value={form.module} onChange={(module) => setForm({ ...form, module })} />
              </Field>
              <Field label="Priority">
                <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                  {meta.priorities.map((p) => <option key={p}>{p}</option>)}
                </select>
              </Field>
              <Field label="Status">
                <select
                  value={form.status}
                  onChange={(e) => {
                    if (e.target.value === 'Completed' && task.status !== 'Completed') {
                      onFinish(true);
                      return;
                    }
                    setForm({ ...form, status: e.target.value });
                  }}
                >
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
              <button
                className="btn btn-primary"
                onClick={() => {
                  if (form.status === 'Completed' && task.status !== 'Completed') {
                    onFinish(true);
                    return;
                  }
                  run(() => api.updateTask(task.id, form));
                }}
              >
                Save changes
              </button>
              <button className="btn btn-danger" onClick={() => { if (confirm('Delete this task and its time log?')) run(async () => { await api.deleteTask(task.id); onBack(); }); }}>Delete</button>
              <span className="tiny">Last updated {formatDate(task.lastUpdated)}</span>
            </div>
          </div>
        </div>
        <div className="stack">
          <div className="card">
            <h3>Work updates</h3>
            <p className="muted">{mineRunning ? 'Log what changed while this session is running.' : 'Start work to track this session, and keep updates on the task as you go.'}</p>
            <Field label="Update on this task">
              <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed, what you decided, or what is blocked." />
            </Field>
            <button className="btn btn-primary" onClick={() => run(async () => { await api.addNote(task.id, { note, nextAction: form.nextAction, actionType: form.actionType }); setNote(''); })}>Log update</button>
            <div className="work-log">
              {workLog.map((entry) => (
                <article className="work-entry" key={entry.id}>
                  <div className="tiny">{formatDateTime(entry.at)} · {entry.userName} · {entry.kind === 'closeout' ? 'Finished' : 'Update'}</div>
                  {entry.kind === 'closeout' ? (
                    <>
                      <div><b>Did:</b> {entry.did}</div>
                      <div><b>Achieved:</b> {entry.achieved}</div>
                      <div><b>What it will do:</b> {entry.impact}</div>
                    </>
                  ) : (
                    <div>{entry.text}</div>
                  )}
                </article>
              ))}
              {!workLog.length && <div className="empty">No updates yet. Start work and log progress on this task.</div>}
            </div>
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
            {!task.sessions?.length && <div className="empty">No time logged yet. Start work when you begin.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

function blankModuleRow() {
  return { name: '', scope: '' };
}

function blankProjectForm() {
  return {
    name: '',
    client: '',
    description: '',
    status: 'Planning',
    startDate: todayStamp(),
    dueDate: '',
    owner: 'Both',
    modules: [blankModuleRow()]
  };
}

function projectFormFrom(project) {
  return {
    name: project.name || '',
    client: project.client || '',
    description: project.description || '',
    status: project.status || 'Planning',
    startDate: project.startDate || todayStamp(),
    dueDate: project.dueDate || '',
    owner: project.owner || 'Both',
    modules: [blankModuleRow()]
  };
}

function ProjectFields({ form, setForm, meta, includeModules }) {
  const statuses = meta?.projectStatuses || ['Planning', 'Active', 'On Hold', 'Completed'];
  const owners = meta?.updateOwners || ['Ali Abdullah', 'Issam', 'Both'];
  function setModule(index, patch) {
    setForm({
      ...form,
      modules: form.modules.map((row, i) => (i === index ? { ...row, ...patch } : row))
    });
  }
  return (
    <>
      <div className="split">
        <Field label="Project name">
          <input required minLength={2} maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Client / organisation">
          <input required minLength={2} value={form.client} onChange={(e) => setForm({ ...form, client: e.target.value })} />
        </Field>
        <Field label="Status">
          <select required value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
            {statuses.map((status) => <option key={status}>{status}</option>)}
          </select>
        </Field>
        <Field label="Owner">
          <select required value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })}>
            {owners.map((owner) => <option key={owner}>{owner}</option>)}
          </select>
        </Field>
        <Field label="Start date">
          <input required type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
        </Field>
        <Field label="Target date">
          <input required={includeModules} type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
        </Field>
      </div>
      <Field label="Scope / description">
        <textarea required minLength={8} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </Field>
      {includeModules && (
        <div className="stack">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <div className="tiny">SYSTEM / MODULES</div>
              <p className="muted">Each project needs at least one module. These appear under the project name in New task.</p>
            </div>
            <button type="button" className="btn btn-ghost" onClick={() => setForm({ ...form, modules: [...form.modules, blankModuleRow()] })}>
              Add module
            </button>
          </div>
          {form.modules.map((row, index) => (
            <div className="module-row" key={index}>
              <Field label={`Module ${index + 1} name`}>
                <input required={index === 0} value={row.name} onChange={(e) => setModule(index, { name: e.target.value })} placeholder="Header" />
              </Field>
              <Field label="Module scope">
                <input required={index === 0} value={row.scope} onChange={(e) => setModule(index, { scope: e.target.value })} placeholder="What this module covers" />
              </Field>
              {form.modules.length > 1 && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setForm({ ...form, modules: form.modules.filter((_, i) => i !== index) })}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function ProjectManagement({ data, meta, selectedProjectId, onSelect, onOpenTask, onOpenModule, onChanged }) {
  const projects = data.projects || [];
  const selected = projects.find((project) => project.id === selectedProjectId) || null;
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(blankProjectForm);
  const [moduleDraft, setModuleDraft] = useState(blankModuleRow);
  const [editingModuleId, setEditingModuleId] = useState(null);
  const [moduleEdit, setModuleEdit] = useState(blankModuleRow);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const moduleIds = new Set((selected?.modules || []).map((mod) => mod.id));
  const projectTasks = selected ? data.tasks.filter((task) => moduleIds.has(task.module)) : [];
  const openTasks = projectTasks.filter(isOpen);

  async function save(action) {
    setBusy(true);
    setError('');
    try {
      await action();
      await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (selected) {
    return (
      <div className="stack">
        <div className="row">
          <button className="btn btn-ghost" onClick={() => { onSelect(null); setEditing(false); setError(''); }}>All projects</button>
          <button className="btn btn-primary" onClick={() => { setForm(projectFormFrom(selected)); setEditing(true); setError(''); }}>Edit project</button>
        </div>
        {error && <p className="error">{error}</p>}
        {editing ? (
          <form
            className="card"
            onSubmit={(e) => {
              e.preventDefault();
              save(async () => {
                await api.updateProject(selected.id, form);
                setEditing(false);
              });
            }}
          >
            <h3>Edit {selected.name}</h3>
            <ProjectFields form={form} setForm={setForm} meta={meta} includeModules={false} />
            <div className="row">
              <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save project'}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </form>
        ) : (
          <div className="card">
            <div className="tiny">{selected.client}</div>
            <h3>{selected.name}</h3>
            <p>{selected.description}</p>
            <div className="row">
              <span className={classNames('badge', selected.status?.replace(/\s+/g, ''))}>{selected.status}</span>
              <span className="badge">Owner {selected.owner}</span>
              <span className="badge">Start {formatDate(selected.startDate)}</span>
              <span className="badge">Target {selected.dueDate ? formatDate(selected.dueDate) : 'Not set'}</span>
              <span className="badge">{selected.modules?.length || 0} modules</span>
              <span className="badge amber">Open tasks {openTasks.length}</span>
            </div>
          </div>
        )}
        <div className="grid stats">
          <div className="card stat"><span>Modules</span><b>{selected.modules?.length || 0}</b></div>
          <div className="card stat"><span>Tasks</span><b>{projectTasks.length}</b></div>
          <div className="card stat"><span>Open</span><b>{openTasks.length}</b></div>
          <div className="card stat warn"><span>Overdue</span><b>{openTasks.filter((task) => isOverdue(task)).length}</b></div>
        </div>
        <div className="card">
          <h3>Modules in this project</h3>
          <p className="muted">Add or edit modules for {selected.name}. New modules appear under {selected.name} in New task.</p>
          <form
            className="module-add"
            onSubmit={(e) => {
              e.preventDefault();
              save(async () => {
                await api.addProjectModule(selected.id, moduleDraft);
                setModuleDraft(blankModuleRow());
              });
            }}
          >
            <Field label="New module name">
              <input required value={moduleDraft.name} onChange={(e) => setModuleDraft({ ...moduleDraft, name: e.target.value })} placeholder="Payroll" />
            </Field>
            <Field label="New module scope">
              <input required value={moduleDraft.scope} onChange={(e) => setModuleDraft({ ...moduleDraft, scope: e.target.value })} placeholder="What this module covers" />
            </Field>
            <button className="btn btn-primary" disabled={busy}>Add module</button>
          </form>
          <div className="grid module-grid">
            {(selected.modules || []).map((mod) => {
              const stats = data.modules.find((item) => item.id === mod.id);
              const shortName = moduleShortName({ ...mod, group: selected.name });
              if (editingModuleId === mod.id) {
                return (
                  <form
                    key={mod.id}
                    className="card"
                    onSubmit={(e) => {
                      e.preventDefault();
                      save(async () => {
                        await api.updateProjectModule(selected.id, mod.id, moduleEdit);
                        setEditingModuleId(null);
                      });
                    }}
                  >
                    <Field label="Module name">
                      <input required value={moduleEdit.name} onChange={(e) => setModuleEdit({ ...moduleEdit, name: e.target.value })} />
                    </Field>
                    <Field label="Module scope">
                      <input required value={moduleEdit.scope} onChange={(e) => setModuleEdit({ ...moduleEdit, scope: e.target.value })} />
                    </Field>
                    <div className="row">
                      <button className="btn btn-primary" disabled={busy}>Save module</button>
                      <button type="button" className="btn btn-ghost" onClick={() => setEditingModuleId(null)}>Cancel</button>
                    </div>
                  </form>
                );
              }
              return (
                <div key={mod.id} className="card module-card">
                  <button className="module-open" onClick={() => onOpenModule(mod.id)} style={{ textAlign: 'left' }}>
                    <div className="tiny">{mod.scope}</div>
                    <h3>{shortName}</h3>
                    <div className="row">
                      <span className="badge">Open {(stats?.openAli || 0) + (stats?.openIssam || 0)}</span>
                      <span className="badge">Logged {stats?.taskCount || 0}</span>
                    </div>
                  </button>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        setEditingModuleId(mod.id);
                        setModuleEdit({ name: shortName, scope: mod.scope || '' });
                        setError('');
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={busy}
                      onClick={() => {
                        if (!window.confirm(`Remove ${shortName} from ${selected.name}?`)) return;
                        save(async () => {
                          await api.deleteProjectModule(selected.id, mod.id);
                        });
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="card">
          <h3>Project tasks</h3>
          <TaskTable tasks={projectTasks} now={Date.now()} onOpen={onOpenTask} showOwner empty="No tasks logged for this project yet" />
        </div>
        <button
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => {
            if (!window.confirm(`Remove ${selected.name}? This is only allowed when the project has no tasks or updates.`)) return;
            save(async () => {
              await api.deleteProject(selected.id);
              onSelect(null);
            });
          }}
        >
          Remove project
        </button>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <div className="tiny">DELIVERY PORTFOLIO</div>
          <h3 style={{ margin: '4px 0 0' }}>Projects</h3>
        </div>
        <button className="btn btn-primary" onClick={() => { setForm(blankProjectForm()); setCreating(true); setError(''); }}>
          Add project
        </button>
      </div>
      {error && !creating && <p className="error">{error}</p>}
      <div className="grid module-grid">
        {projects.map((project) => {
          const ids = new Set((project.modules || []).map((mod) => mod.id));
          const tasks = data.tasks.filter((task) => ids.has(task.module));
          const open = tasks.filter(isOpen);
          return (
            <button key={project.id} className="card module-card" onClick={() => onSelect(project.id)} style={{ textAlign: 'left' }}>
              <div className="tiny">{project.client}</div>
              <h3>{project.name}</h3>
              <p className="muted">{project.description}</p>
              <div className="row">
                <span className={classNames('badge', project.status?.replace(/\s+/g, ''))}>{project.status}</span>
                <span className="badge">{project.owner}</span>
                <span className="badge">{project.modules?.length || 0} modules</span>
                <span className="badge amber">Open {open.length}</span>
              </div>
              <div className="tiny">Open to add or edit modules</div>
            </button>
          );
        })}
      </div>
      {!projects.length && <div className="empty">No projects yet. Add the first project to unlock task modules.</div>}
      {creating && (
        <div className="modal-back" onClick={() => setCreating(false)}>
          <form
            className="modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              save(async () => {
                const created = await api.createProject(form);
                setCreating(false);
                onSelect(created.project.id);
              });
            }}
          >
            <h3>Add project</h3>
            <p className="muted">Capture the project record and its modules. The project name becomes the header in New task.</p>
            <ProjectFields form={form} setForm={setForm} meta={meta} includeModules />
            {error && <p className="error">{error}</p>}
            <div className="row">
              <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Create project'}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setCreating(false)}>Cancel</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function Modules({ data, onOpen }) {
  return (
    <div className="grid module-grid">
      {data.modules.map((mod) => (
        <button key={mod.id} className="card module-card" onClick={() => onOpen(mod.id)} style={{ textAlign: 'left' }}>
          <div className="tiny">{mod.group || 'Project'}</div>
          <h3>{moduleShortName(mod)}</h3>
          <div className="tiny">{mod.scope}</div>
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
              <td className="mono">{u.updateId}</td>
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
    module: meta.modules?.[0]?.id || '',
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
            <ModuleSelect modules={meta.modules} value={form.module} onChange={(module) => setForm({ ...form, module })} />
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
    module: meta.modules?.[0]?.id || '',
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
            <ModuleSelect modules={meta.modules} value={form.module} onChange={(module) => setForm({ ...form, module })} />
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

function FinishModal({ meta, task, timer, now, complete, onClose, onSave }) {
  const [did, setDid] = useState('');
  const [achieved, setAchieved] = useState('');
  const [impact, setImpact] = useState('');
  const [nextAction, setNextAction] = useState(task.nextAction || '');
  const [status, setStatus] = useState(complete ? 'Completed' : task.status || 'In Progress');
  const [actionType, setActionType] = useState(complete ? 'Completed' : 'Progress Update');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <div className="modal-back" onClick={onClose}>
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!did.trim() || !achieved.trim() || !impact.trim()) {
            setError('Fill in what you did, what was achieved, and what it will do.');
            return;
          }
          setBusy(true);
          setError('');
          try {
            await onSave({ did, achieved, impact, nextAction, status, actionType });
          } catch (err) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <h3>{complete ? 'Complete task' : 'Finish work'}</h3>
        <p className="muted">{task.taskId} · {task.title}</p>
        {timer && <div className="clock">{formatClock(now - new Date(timer.startedAt).getTime())}</div>}
        <p className="muted">Close this work with the three remarks. They stay on the task.</p>
        <Field label="What did you do?">
          <textarea value={did} onChange={(e) => setDid(e.target.value)} required />
        </Field>
        <Field label="What did we achieve from it?">
          <textarea value={achieved} onChange={(e) => setAchieved(e.target.value)} required />
        </Field>
        <Field label="What will it do?">
          <textarea value={impact} onChange={(e) => setImpact(e.target.value)} required />
        </Field>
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
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button className="btn btn-copper" disabled={busy}>{busy ? 'Saving…' : complete ? 'Save and complete' : 'Save finish remarks'}</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{timer ? 'Keep working' : 'Cancel'}</button>
        </div>
      </form>
    </div>
  );
}

function ProfileModal({ user, onClose, onSave }) {
  const [name, setName] = useState(user.name);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="modal-back" onClick={onClose}>
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await onSave(name);
          } catch (err) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <h3>Change profile</h3>
        <p className="muted">This name appears on tasks, time logs, and team chat.</p>
        <Field label="Display name">
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

function ChatPanel({ user, users, messages, onClose, onSend }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const teammate = users.find((person) => person.id !== user.id);
  return (
    <aside className="chat-bar">
      <div className="chat-head">
        <div>
          <div className="tiny">TEAM CHAT</div>
          <h3>{teammate ? `${user.shortName} and ${teammate.shortName}` : 'Team chat'}</h3>
        </div>
        <button className="sidebar-close" onClick={onClose}>Close</button>
      </div>
      <div className="chat-log">
        {messages.map((message) => (
          <article key={message.id} className={classNames('chat-msg', message.fromId === user.id && 'mine')}>
            <div className="tiny">{message.fromName} · {formatDateTime(message.at)}</div>
            <div>{message.text}</div>
          </article>
        ))}
        {!messages.length && <div className="empty">No messages yet. Write to the other operator here.</div>}
      </div>
      <form
        className="chat-compose"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          setBusy(true);
          setError('');
          try {
            await onSend(text);
            setText('');
          } catch (err) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Message the team" />
        {error && <p className="error">{error}</p>}
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
      </form>
    </aside>
  );
}

function ModuleSelect({ modules, value, onChange }) {
  const rootRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState({});
  const groups = [];
  for (const mod of modules || []) {
    const group = mod.group || 'Modules';
    let bucket = groups.find((item) => item.group === group);
    if (!bucket) {
      bucket = { group, items: [] };
      groups.push(bucket);
    }
    bucket.items.push(mod);
  }
  const selected = (modules || []).find((mod) => mod.id === value) || null;

  useEffect(() => {
    if (!open) return undefined;
    function onPointer(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    function onKey(event) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="module-select" ref={rootRef}>
      <button
        type="button"
        className="module-select-trigger"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{selected ? `${selected.group || 'Modules'} · ${moduleShortName(selected)}` : 'Choose module'}</span>
        <span className="module-select-caret">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="module-select-menu" role="listbox">
          {groups.map((bucket) => {
            const closed = Boolean(collapsed[bucket.group]);
            return (
              <div className="module-select-group" key={bucket.group}>
                <button
                  type="button"
                  className="module-select-header"
                  aria-expanded={!closed}
                  onClick={() => setCollapsed((current) => ({ ...current, [bucket.group]: !current[bucket.group] }))}
                >
                  <span>{closed ? '▸' : '▾'}</span>
                  <span>{bucket.group}</span>
                </button>
                {!closed && bucket.items.map((mod) => (
                  <button
                    type="button"
                    role="option"
                    key={mod.id}
                    aria-selected={mod.id === value}
                    className={classNames('module-select-option', mod.id === value && 'active')}
                    onClick={() => {
                      onChange(mod.id);
                      setOpen(false);
                    }}
                  >
                    {moduleShortName(mod)}
                  </button>
                ))}
              </div>
            );
          })}
          {!groups.length && <div className="module-select-empty">No modules yet. Add a project first.</div>}
        </div>
      )}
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
