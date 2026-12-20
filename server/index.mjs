import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ACTION_TYPES,
  MODULES,
  PRIORITIES,
  SHEET_URL,
  TASK_STATUSES,
  UPDATE_OWNERS,
  UPDATE_STATUSES,
  UPDATE_TYPES,
  USERS
} from './constants.mjs';
import {
  addActivity,
  connectDb,
  enrichTask,
  isOpenTask,
  isOverdue,
  isUrgent,
  loadDb,
  nextTaskId,
  nextUpdateId,
  nowIso,
  publicUser,
  runningTimerFor,
  saveDb,
  setPassword,
  todayStamp,
  updateNeedsAttention,
  userTimeMs,
  verifyPassword
} from './store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = 8787;

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

let requestChain = Promise.resolve();
app.use((req, res, next) => {
  const run = requestChain.then(
    () =>
      new Promise((resolve) => {
        res.on('finish', resolve);
        res.on('close', resolve);
        next();
      })
  );
  requestChain = run.catch(() => undefined);
});

function getUserFromReq(req, db) {
  const token = req.cookies?.tracker_session;
  if (!token) return null;
  const session = db.sessions[token];
  if (!session) return null;
  return db.users.find((u) => u.id === session.userId) || null;
}

async function requireAuth(req, res, next) {
  try {
    const db = await loadDb();
    const user = getUserFromReq(req, db);
    if (!user) return res.status(401).json({ error: 'Please sign in.' });
    req.db = db;
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

function stopTimer(db, session, note) {
  if (!session || session.endedAt) return;
  session.endedAt = nowIso();
  session.durationMs = Math.max(0, new Date(session.endedAt) - new Date(session.startedAt));
  if (note) session.note = note;
}

function startOfDay(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function startOfWeek(date = new Date()) {
  const d = new Date(date);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

app.get('/api/meta', (_req, res) => {
  res.json({
    users: USERS.map((u) => ({
      id: u.id,
      username: u.username,
      name: u.name,
      shortName: u.shortName,
      initials: u.initials
    })),
    modules: MODULES,
    priorities: PRIORITIES,
    statuses: TASK_STATUSES,
    actionTypes: ACTION_TYPES,
    updateStatuses: UPDATE_STATUSES,
    updateTypes: UPDATE_TYPES,
    updateOwners: UPDATE_OWNERS,
    sheetUrl: SHEET_URL
  });
});

app.post('/api/login', async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    const db = await loadDb();
    const user = db.users.find((u) => u.username === String(username || '').toLowerCase());
    if (!user || !verifyPassword(user, String(password || ''))) {
      return res.status(401).json({ error: 'Username or password is incorrect.' });
    }
    const token = crypto.randomBytes(24).toString('hex');
    db.sessions[token] = { userId: user.id, createdAt: nowIso() };
    await saveDb(db);
    res.cookie('tracker_session', token, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 24 * 30
    });
    res.json({ user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/logout', async (req, res, next) => {
  try {
    const db = await loadDb();
    const token = req.cookies?.tracker_session;
    if (token) {
      delete db.sessions[token];
      await saveDb(db);
    }
    res.clearCookie('tracker_session');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/me', async (req, res, next) => {
  try {
    const db = await loadDb();
    const user = getUserFromReq(req, db);
    if (!user) return res.status(401).json({ error: 'Please sign in.' });
    res.json({ user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, nextPassword } = req.body || {};
    if (!verifyPassword(req.user, String(currentPassword || ''))) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    if (String(nextPassword || '').length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    setPassword(req.user, nextPassword);
    await saveDb(req.db);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/bootstrap', requireAuth, (req, res) => {
  const db = req.db;
  const now = Date.now();
  const today = todayStamp();
  const tasks = db.tasks.map((t) => enrichTask(db, t, now));
  const open = tasks.filter(isOpenTask);
  const myOpen = open.filter((t) => t.ownerId === req.user.id);
  const updates = [...db.updates].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const awaiting = updates.filter((u) => u.status === 'Needs Acknowledgement');
  const attention = updates.filter(updateNeedsAttention);
  const timers = {};
  for (const user of db.users) {
    const running = runningTimerFor(db, user.id);
    timers[user.id] = running
      ? {
          ...running,
          task: tasks.find((t) => t.id === running.taskId) || null,
          elapsedMs: now - new Date(running.startedAt).getTime()
        }
      : null;
  }

  const dayStart = startOfDay();
  const weekStart = startOfWeek();
  const hours = {};
  for (const user of db.users) {
    hours[user.id] = {
      todayMs: userTimeMs(db, user.id, dayStart),
      weekMs: userTimeMs(db, user.id, weekStart)
    };
  }

  const moduleStats = MODULES.map((mod) => {
    const modTasks = tasks.filter((t) => t.module === mod.id);
    const openTasks = modTasks.filter(isOpenTask);
    return {
      ...mod,
      openAli: openTasks.filter((t) => t.ownerId === 'ali').length,
      openIssam: openTasks.filter((t) => t.ownerId === 'issam').length,
      overdue: openTasks.filter((t) => isOverdue(t, today)).length,
      urgent: openTasks.filter(isUrgent).length,
      blocked: openTasks.filter((t) => t.status === 'Blocked').length,
      updatesAwaiting: awaiting.filter((u) => u.module === mod.id).length,
      taskCount: modTasks.length
    };
  });

  res.json({
    me: publicUser(req.user),
    users: db.users.map(publicUser),
    tasks,
    updates,
    activity: db.activity.slice(0, 80),
    timers,
    hours,
    dashboard: {
      aliOpen: open.filter((t) => t.ownerId === 'ali').length,
      issamOpen: open.filter((t) => t.ownerId === 'issam').length,
      urgent: open.filter(isUrgent).length,
      overdue: open.filter((t) => isOverdue(t, today)).length,
      blocked: open.filter((t) => t.status === 'Blocked').length,
      updatesAwaiting: awaiting.length,
      critical: open.filter((t) => t.priority === 'Critical').length,
      myOpen: myOpen.length,
      urgentTasks: open
        .filter(isUrgent)
        .sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')))
        .slice(0, 15),
      attentionUpdates: attention.slice(0, 8)
    },
    modules: moduleStats
  });
});

app.post('/api/tasks', requireAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    if (!String(body.title || '').trim()) {
      return res.status(400).json({ error: 'Task / deliverable is required.' });
    }
    if (!MODULES.some((m) => m.id === body.module)) {
      return res.status(400).json({ error: 'Choose a system / module.' });
    }
    const db = req.db;
    const ownerId = body.ownerId && db.users.some((u) => u.id === body.ownerId) ? body.ownerId : req.user.id;
    const owner = db.users.find((u) => u.id === ownerId);
    const task = {
      id: crypto.randomUUID(),
      taskId: nextTaskId(db, owner.prefix),
      ownerId,
      ownerName: owner.name,
      title: String(body.title).trim(),
      module: body.module,
      priority: PRIORITIES.includes(body.priority) ? body.priority : 'Medium',
      status: TASK_STATUSES.includes(body.status) ? body.status : 'Not Started',
      startDate: body.startDate || todayStamp(),
      dueDate: body.dueDate || '',
      lastUpdated: todayStamp(),
      urgent: body.urgent === 'Yes' ? 'Yes' : 'No',
      blocked: String(body.blocked || '').trim(),
      remarks: String(body.remarks || '').trim(),
      nextAction: String(body.nextAction || '').trim(),
      actionType: ACTION_TYPES.includes(body.actionType) ? body.actionType : 'Started',
      estimateHours: Number(body.estimateHours) > 0 ? Number(body.estimateHours) : 0,
      createdAt: nowIso(),
      createdBy: req.user.id,
      updatedAt: nowIso()
    };
    db.tasks.unshift(task);
    addActivity(db, {
      type: 'task_created',
      userId: req.user.id,
      userName: req.user.name,
      taskId: task.id,
      taskCode: task.taskId,
      message: `${req.user.shortName} created ${task.taskId}: ${task.title}`
    });
    await saveDb(db);
    res.json({ task: enrichTask(db, task) });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/tasks/:id', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const task = db.tasks.find((t) => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    const body = req.body || {};
    const fields = [
      'title',
      'module',
      'priority',
      'status',
      'startDate',
      'dueDate',
      'urgent',
      'blocked',
      'remarks',
      'nextAction',
      'actionType',
      'estimateHours'
    ];
    for (const field of fields) {
      if (body[field] !== undefined) task[field] = body[field];
    }
    if (body.ownerId && db.users.some((u) => u.id === body.ownerId) && body.ownerId !== task.ownerId) {
      const owner = db.users.find((u) => u.id === body.ownerId);
      task.ownerId = owner.id;
      task.ownerName = owner.name;
    }
    task.lastUpdated = todayStamp();
    task.updatedAt = nowIso();
    if (task.status === 'Completed') {
      const running = db.sessionsLog.find((s) => s.taskId === task.id && !s.endedAt);
      if (running) stopTimer(db, running, 'Stopped because the task was marked completed.');
      task.actionType = task.actionType || 'Completed';
    }
    addActivity(db, {
      type: 'task_updated',
      userId: req.user.id,
      userName: req.user.name,
      taskId: task.id,
      taskCode: task.taskId,
      message: `${req.user.shortName} updated ${task.taskId}`
    });
    await saveDb(db);
    res.json({ task: enrichTask(db, task) });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/tasks/:id', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const idx = db.tasks.findIndex((t) => t.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Task not found.' });
    const [task] = db.tasks.splice(idx, 1);
    db.sessionsLog = db.sessionsLog.filter((s) => s.taskId !== task.id);
    addActivity(db, {
      type: 'task_deleted',
      userId: req.user.id,
      userName: req.user.name,
      message: `${req.user.shortName} deleted ${task.taskId}: ${task.title}`
    });
    await saveDb(db);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/tasks/:id/notes', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const task = db.tasks.find((t) => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    const note = String(req.body?.note || '').trim();
    if (!note) return res.status(400).json({ error: 'Write a work note first.' });
    const stamp = `${todayStamp()} · ${req.user.shortName}: ${note}`;
    task.remarks = task.remarks ? `${task.remarks}\n${stamp}` : stamp;
    task.lastUpdated = todayStamp();
    task.updatedAt = nowIso();
    if (req.body.actionType && ACTION_TYPES.includes(req.body.actionType)) {
      task.actionType = req.body.actionType;
    }
    if (req.body.nextAction !== undefined) task.nextAction = String(req.body.nextAction);
    if (task.status === 'Not Started') task.status = 'In Progress';
    addActivity(db, {
      type: 'note',
      userId: req.user.id,
      userName: req.user.name,
      taskId: task.id,
      taskCode: task.taskId,
      message: `${req.user.shortName} logged work on ${task.taskId}`
    });
    await saveDb(db);
    res.json({ task: enrichTask(db, task) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/tasks/:id/timer/start', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const task = db.tasks.find((t) => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    if (task.status === 'Completed') {
      return res.status(400).json({ error: 'Reopen the task before tracking time.' });
    }
    const current = runningTimerFor(db, req.user.id);
    if (current && current.taskId === task.id) {
      return res.json({ timer: current, task: enrichTask(db, task) });
    }
    if (current) stopTimer(db, current, 'Switched to another task.');
    const session = {
      id: crypto.randomUUID(),
      taskId: task.id,
      taskCode: task.taskId,
      userId: req.user.id,
      userName: req.user.name,
      startedAt: nowIso(),
      endedAt: null,
      durationMs: 0,
      note: '',
      source: 'timer'
    };
    db.sessionsLog.push(session);
    if (task.status === 'Not Started' || task.status === 'On Hold') task.status = 'In Progress';
    task.lastUpdated = todayStamp();
    task.updatedAt = nowIso();
    if (!task.startDate) task.startDate = todayStamp();
    addActivity(db, {
      type: 'timer_start',
      userId: req.user.id,
      userName: req.user.name,
      taskId: task.id,
      taskCode: task.taskId,
      message: `${req.user.shortName} started the timer on ${task.taskId}`
    });
    await saveDb(db);
    res.json({ timer: session, task: enrichTask(db, task) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/timer/stop', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const current = runningTimerFor(db, req.user.id);
    if (!current) return res.status(400).json({ error: 'No timer is running.' });
    const note = String(req.body?.note || '').trim();
    stopTimer(db, current, note);
    const task = db.tasks.find((t) => t.id === current.taskId);
    if (task) {
      task.lastUpdated = todayStamp();
      task.updatedAt = nowIso();
      if (note) {
        const stamp = `${todayStamp()} · ${req.user.shortName} (${formatDuration(current.durationMs)}): ${note}`;
        task.remarks = task.remarks ? `${task.remarks}\n${stamp}` : stamp;
      }
      if (req.body?.nextAction) task.nextAction = String(req.body.nextAction);
      if (req.body?.actionType && ACTION_TYPES.includes(req.body.actionType)) {
        task.actionType = req.body.actionType;
      }
      if (req.body?.status && TASK_STATUSES.includes(req.body.status)) {
        task.status = req.body.status;
      }
    }
    addActivity(db, {
      type: 'timer_stop',
      userId: req.user.id,
      userName: req.user.name,
      taskId: current.taskId,
      taskCode: current.taskCode,
      message: `${req.user.shortName} logged ${formatDuration(current.durationMs)} on ${current.taskCode}`
    });
    await saveDb(db);
    res.json({ timer: current, task: task ? enrichTask(db, task) : null });
  } catch (err) {
    next(err);
  }
});

app.post('/api/tasks/:id/time', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const task = db.tasks.find((t) => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    const minutes = Number(req.body?.minutes);
    if (!Number.isFinite(minutes) || minutes <= 0) {
      return res.status(400).json({ error: 'Enter minutes greater than zero.' });
    }
    const endedAt = req.body?.endedAt ? new Date(req.body.endedAt) : new Date();
    const startedAt = new Date(endedAt.getTime() - minutes * 60 * 1000);
    const session = {
      id: crypto.randomUUID(),
      taskId: task.id,
      taskCode: task.taskId,
      userId: req.user.id,
      userName: req.user.name,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      durationMs: Math.round(minutes * 60 * 1000),
      note: String(req.body?.note || '').trim(),
      source: 'manual'
    };
    db.sessionsLog.push(session);
    task.lastUpdated = todayStamp();
    task.updatedAt = nowIso();
    if (session.note) {
      const stamp = `${todayStamp()} · ${req.user.shortName} (${formatDuration(session.durationMs)}): ${session.note}`;
      task.remarks = task.remarks ? `${task.remarks}\n${stamp}` : stamp;
    }
    addActivity(db, {
      type: 'manual_time',
      userId: req.user.id,
      userName: req.user.name,
      taskId: task.id,
      taskCode: task.taskId,
      message: `${req.user.shortName} added ${formatDuration(session.durationMs)} to ${task.taskId}`
    });
    await saveDb(db);
    res.json({ task: enrichTask(db, task) });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/sessions/:id', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const idx = db.sessionsLog.findIndex((s) => s.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Time entry not found.' });
    const session = db.sessionsLog[idx];
    if (session.userId !== req.user.id) {
      return res.status(403).json({ error: 'You can only remove your own time entries.' });
    }
    db.sessionsLog.splice(idx, 1);
    await saveDb(db);
    const task = db.tasks.find((t) => t.id === session.taskId);
    res.json({ task: task ? enrichTask(db, task) : null });
  } catch (err) {
    next(err);
  }
});

app.post('/api/updates', requireAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    if (!String(body.change || '').trim()) {
      return res.status(400).json({ error: 'Describe the update / change made.' });
    }
    if (!MODULES.some((m) => m.id === body.module)) {
      return res.status(400).json({ error: 'Choose a system / module.' });
    }
    const db = req.db;
    const update = {
      id: crypto.randomUUID(),
      updateId: nextUpdateId(db),
      date: body.date || todayStamp(),
      module: body.module,
      change: String(body.change).trim(),
      reason: String(body.reason || '').trim(),
      affectedTaskIds: String(body.affectedTaskIds || '').trim(),
      owner: UPDATE_OWNERS.includes(body.owner) ? body.owner : req.user.name === 'Ali Abdullah' ? 'Ali Abdullah' : 'Issam',
      impact: String(body.impact || '').trim(),
      actionRequired: String(body.actionRequired || '').trim(),
      acknowledgedBy: '',
      acknowledgedDate: '',
      status: UPDATE_STATUSES.includes(body.status) ? body.status : 'Needs Acknowledgement',
      urgent: body.urgent === 'Yes' ? 'Yes' : 'No',
      remarks: String(body.remarks || '').trim(),
      updateType: UPDATE_TYPES.includes(body.updateType) ? body.updateType : 'Other',
      createdAt: nowIso(),
      createdBy: req.user.id
    };
    db.updates.unshift(update);
    addActivity(db, {
      type: 'update_created',
      userId: req.user.id,
      userName: req.user.name,
      message: `${req.user.shortName} logged ${update.updateId}`
    });
    await saveDb(db);
    res.json({ update });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/updates/:id', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const update = db.updates.find((u) => u.id === req.params.id);
    if (!update) return res.status(404).json({ error: 'System update not found.' });
    const body = req.body || {};
    const fields = [
      'date',
      'module',
      'change',
      'reason',
      'affectedTaskIds',
      'owner',
      'impact',
      'actionRequired',
      'status',
      'urgent',
      'remarks',
      'updateType'
    ];
    for (const field of fields) {
      if (body[field] !== undefined) update[field] = body[field];
    }
    await saveDb(db);
    res.json({ update });
  } catch (err) {
    next(err);
  }
});

app.post('/api/updates/:id/ack', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const update = db.updates.find((u) => u.id === req.params.id);
    if (!update) return res.status(404).json({ error: 'System update not found.' });
    update.acknowledgedBy = req.user.name;
    update.acknowledgedDate = todayStamp();
    update.status = req.body?.status && UPDATE_STATUSES.includes(req.body.status) ? req.body.status : 'Acknowledged';
    addActivity(db, {
      type: 'update_ack',
      userId: req.user.id,
      userName: req.user.name,
      message: `${req.user.shortName} acknowledged ${update.updateId}`
    });
    await saveDb(db);
    res.json({ update });
  } catch (err) {
    next(err);
  }
});

app.get('/api/export.csv', requireAuth, (req, res) => {
  const db = req.db;
  const header = [
    'Owner',
    'Task ID',
    'Task / Deliverable',
    'System / Module',
    'Priority',
    'Status',
    'Start Date',
    'Due Date',
    'Last Updated',
    'Urgent Attention?',
    'Blocked / Dependency',
    'Remarks – Detailed Work Done',
    'Next Action',
    'Action / Update Type',
    'Time Spent (hours)'
  ];
  const rows = db.tasks.map((task) => {
    const enriched = enrichTask(db, task);
    return [
      task.ownerName,
      task.taskId,
      task.title,
      task.module,
      task.priority,
      task.status,
      task.startDate,
      task.dueDate,
      task.lastUpdated,
      task.urgent,
      task.blocked,
      task.remarks,
      task.nextAction,
      task.actionType,
      (enriched.totalMs / 3600000).toFixed(2)
    ];
  });
  const csv = [header, ...rows]
    .map((row) => row.map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`).join(','))
    .join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="team-work-tracker.csv"');
  res.send(csv);
});

function formatDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  if (m) return `${m}m`;
  return `${total}s`;
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'The tracker could not reach the database.' });
});

const dist = path.join(__dirname, '..', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

try {
  await connectDb();
  await loadDb();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Work tracker API running on http://localhost:${PORT}`);
    console.log('MongoDB connected');
  });
} catch (err) {
  console.error('Could not connect to MongoDB.');
  console.error(err.message);
  process.exit(1);
}
