import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ACTION_TYPES,
  PROJECT_STATUSES,
  UPDATE_OWNERS,
  canonicalModule,
  flattenModules,
  isKnownModule,
  moduleIdFor,
  PRIORITIES,
  SHEET_URL,
  TASK_STATUSES,
  UPDATE_STATUSES,
  UPDATE_TYPES,
  USERS
} from './constants.mjs';
import { currentHourKey, getDailyCards, getDailyStudy, hadithCardReady, sameHadithText, withDailyHadith, withHadithStudy } from './dailyCards.mjs';
import {
  hourWindow,
  listSavedHours,
  readSavedHour,
  saveHourCards,
  saveHourStudy,
  updateHourCards,
  updateHourStudy
} from './dailyHours.mjs';
import {
  addActivity,
  connectDb,
  emptyDayPlan,
  enrichTask,
  isOpenTask,
  isOverdue,
  isUrgent,
  loadDb,
  nextTaskId,
  nextUpdateId,
  nowIso,
  publicUser,
  runningFocusFor,
  runningTimerFor,
  saveDb,
  setPassword,
  todayStamp,
  tomorrowStamp,
  updateNeedsAttention,
  userTimeMs,
  verifyPassword,
  workspaceFor
} from './store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = 8787;

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

let requestChain = Promise.resolve();
app.use((req, res, next) => {
  if (req.path.startsWith('/api/daily-cards') || req.path.startsWith('/api/daily-hours')) return next();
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

function ensureWorkLog(task) {
  if (!Array.isArray(task.workLog)) task.workLog = [];
}

function appendRemarks(task, line) {
  task.remarks = task.remarks ? `${task.remarks}\n${line}` : line;
}

function readCloseout(body = {}) {
  const did = String(body.did || '').trim();
  const achieved = String(body.achieved || '').trim();
  const impact = String(body.impact || '').trim();
  if (!did || !achieved || !impact) {
    return { error: 'Finish remarks are required: what you did, what was achieved, and what it will do.' };
  }
  return { did, achieved, impact };
}

function recordWorkUpdate(task, user, text) {
  ensureWorkLog(task);
  task.workLog.unshift({
    id: crypto.randomUUID(),
    at: nowIso(),
    userId: user.id,
    userName: user.name,
    kind: 'update',
    text
  });
  appendRemarks(task, `${todayStamp()} · ${user.shortName}: ${text}`);
}

function recordCloseout(task, user, closeout, durationMs = 0) {
  ensureWorkLog(task);
  task.workLog.unshift({
    id: crypto.randomUUID(),
    at: nowIso(),
    userId: user.id,
    userName: user.name,
    kind: 'closeout',
    did: closeout.did,
    achieved: closeout.achieved,
    impact: closeout.impact,
    durationMs
  });
  const timeBit = durationMs ? ` (${formatDuration(durationMs)})` : '';
  const stamp = `${todayStamp()} · ${user.shortName}${timeBit}`;
  appendRemarks(task, `${stamp} — Did: ${closeout.did}`);
  appendRemarks(task, `${stamp} — Achieved: ${closeout.achieved}`);
  appendRemarks(task, `${stamp} — What it will do: ${closeout.impact}`);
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

app.get('/api/meta', async (_req, res, next) => {
  try {
    const db = await loadDb();
    const users = (db.users.length ? db.users : USERS).map((u) => ({
      id: u.id,
      username: u.username,
      name: u.name,
      shortName: u.shortName,
      initials: u.initials
    }));
    res.json({
    users,
    modules: flattenModules(db.projects?.length ? db.projects : []),
    projects: db.projects || [],
    projectStatuses: PROJECT_STATUSES,
    priorities: PRIORITIES,
    statuses: TASK_STATUSES,
    actionTypes: ACTION_TYPES,
    updateStatuses: UPDATE_STATUSES,
    updateTypes: UPDATE_TYPES,
    updateOwners: UPDATE_OWNERS,
    sheetUrl: SHEET_URL
    });
  } catch (err) {
    next(err);
  }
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
      secure: Boolean(process.env.VERCEL),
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

app.patch('/api/profile', requireAuth, async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (name.length < 2 || name.length > 40) {
      return res.status(400).json({ error: 'Enter a profile name between 2 and 40 characters.' });
    }
    const parts = name.split(/\s+/).filter(Boolean);
    const previousName = req.user.name;
    req.user.name = name;
    req.user.shortName = parts[0];
    req.user.initials = parts.slice(0, 2).map((part) => part[0].toUpperCase()).join('') || req.user.initials;
    for (const task of req.db.tasks) {
      if (task.ownerId === req.user.id) task.ownerName = name;
    }
    for (const session of req.db.sessionsLog) {
      if (session.userId === req.user.id) session.userName = name;
    }
    for (const message of req.db.messages || []) {
      if (message.fromId === req.user.id) message.fromName = name;
    }
    addActivity(req.db, {
      type: 'profile',
      userId: req.user.id,
      userName: name,
      message: `${req.user.shortName} updated the profile name from ${previousName} to ${name}`
    });
    await saveDb(req.db);
    res.json({ user: publicUser(req.user) });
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
  const messages = [...(db.messages || [])].sort((a, b) => new Date(a.at) - new Date(b.at)).slice(-120);
  const chatReadAt = req.user.chatReadAt ? new Date(req.user.chatReadAt).getTime() : 0;
  const unreadChat = messages.filter((message) => message.fromId !== req.user.id && new Date(message.at).getTime() > chatReadAt).length;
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

  const moduleStats = flattenModules(db.projects).map((mod) => {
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
    messages,
    unreadChat,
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
    modules: moduleStats,
    projects: db.projects || [],
    workspace: workspaceFor(db, req.user.id, now)
  });
});

app.post('/api/tasks', requireAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    if (!String(body.title || '').trim()) {
      return res.status(400).json({ error: 'Task / deliverable is required.' });
    }
    const db = req.db;
    if (!isKnownModule(body.module, flattenModules(db.projects))) {
      return res.status(400).json({ error: 'Choose a system / module.' });
    }
    const ownerId = body.ownerId && db.users.some((u) => u.id === body.ownerId) ? body.ownerId : req.user.id;
    const owner = db.users.find((u) => u.id === ownerId);
    const task = {
      id: crypto.randomUUID(),
      taskId: nextTaskId(db, owner.prefix),
      ownerId,
      ownerName: owner.name,
      title: String(body.title).trim(),
      module: canonicalModule(body.module),
      priority: PRIORITIES.includes(body.priority) ? body.priority : 'Medium',
      status: TASK_STATUSES.includes(body.status) ? body.status : 'Not Started',
      startDate: body.startDate || todayStamp(),
      dueDate: body.dueDate || '',
      lastUpdated: todayStamp(),
      urgent: body.urgent === 'Yes' ? 'Yes' : 'No',
      blocked: String(body.blocked || '').trim(),
      remarks: String(body.remarks || '').trim(),
      workLog: [],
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
    if (body.status !== undefined && !TASK_STATUSES.includes(body.status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    const previousStatus = task.status;
    if (body.status === 'Completed' && previousStatus !== 'Completed') {
      const closeout = readCloseout(body);
      if (closeout.error) return res.status(400).json({ error: closeout.error });
    }
    if (body.module !== undefined) {
      if (!isKnownModule(body.module, flattenModules(req.db.projects))) {
        return res.status(400).json({ error: 'Choose a system / module.' });
      }
      body.module = canonicalModule(body.module);
    }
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
    if (task.status === 'Completed' && previousStatus !== 'Completed') {
      const closeout = readCloseout(body);
      const running = db.sessionsLog.find((s) => s.taskId === task.id && !s.endedAt);
      if (running) {
        stopTimer(db, running, closeout.did);
      }
      recordCloseout(task, req.user, closeout, running?.durationMs || 0);
      task.actionType = 'Completed';
      task.nextAction = String(body.nextAction || task.nextAction || '').trim();
    }
    addActivity(db, {
      type: previousStatus !== task.status ? 'task_status' : 'task_updated',
      userId: req.user.id,
      userName: req.user.name,
      taskId: task.id,
      taskCode: task.taskId,
      message:
        previousStatus !== task.status
          ? `${req.user.shortName} moved ${task.taskId} from ${previousStatus} to ${task.status}`
          : `${req.user.shortName} updated ${task.taskId}`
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
    if (!note) return res.status(400).json({ error: 'Write a work update first.' });
    recordWorkUpdate(task, req.user, note);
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
    if (current) {
      return res.status(400).json({
        error: `Finish the work session on ${current.taskCode} before starting another timer.`
      });
    }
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
    const closeout = readCloseout(req.body);
    if (closeout.error) return res.status(400).json({ error: closeout.error });
    stopTimer(db, current, closeout.did);
    const task = db.tasks.find((t) => t.id === current.taskId);
    if (task) {
      recordCloseout(task, req.user, closeout, current.durationMs);
      task.lastUpdated = todayStamp();
      task.updatedAt = nowIso();
      if (req.body?.nextAction !== undefined) task.nextAction = String(req.body.nextAction).trim();
      if (req.body?.actionType && ACTION_TYPES.includes(req.body.actionType)) {
        task.actionType = req.body.actionType;
      }
      if (req.body?.status && TASK_STATUSES.includes(req.body.status)) {
        task.status = req.body.status;
      }
      if (task.status === 'Completed') task.actionType = 'Completed';
    }
    addActivity(db, {
      type: 'timer_stop',
      userId: req.user.id,
      userName: req.user.name,
      taskId: current.taskId,
      taskCode: current.taskCode,
      message: `${req.user.shortName} finished ${formatDuration(current.durationMs)} on ${current.taskCode}`
    });
    await saveDb(db);
    res.json({ timer: current, task: task ? enrichTask(db, task) : null });
  } catch (err) {
    next(err);
  }
});

app.post('/api/tasks/:id/finish', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const task = db.tasks.find((t) => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    const closeout = readCloseout(req.body);
    if (closeout.error) return res.status(400).json({ error: closeout.error });
    const current = runningTimerFor(db, req.user.id);
    if (current && current.taskId !== task.id) {
      return res.status(400).json({
        error: `Finish the work session on ${current.taskCode} before closing another task.`
      });
    }
    let durationMs = 0;
    if (current && current.taskId === task.id) {
      stopTimer(db, current, closeout.did);
      durationMs = current.durationMs;
    }
    recordCloseout(task, req.user, closeout, durationMs);
    if (req.body?.nextAction !== undefined) task.nextAction = String(req.body.nextAction).trim();
    if (req.body?.status && TASK_STATUSES.includes(req.body.status)) task.status = req.body.status;
    if (task.status === 'Completed') task.actionType = 'Completed';
    else if (req.body?.actionType && ACTION_TYPES.includes(req.body.actionType)) task.actionType = req.body.actionType;
    task.lastUpdated = todayStamp();
    task.updatedAt = nowIso();
    addActivity(db, {
      type: task.status === 'Completed' ? 'task_status' : 'timer_stop',
      userId: req.user.id,
      userName: req.user.name,
      taskId: task.id,
      taskCode: task.taskId,
      message:
        task.status === 'Completed'
          ? `${req.user.shortName} completed ${task.taskId}`
          : `${req.user.shortName} finished work on ${task.taskId}`
    });
    await saveDb(db);
    res.json({ task: enrichTask(db, task) });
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
    const db = req.db;
    if (!isKnownModule(body.module, flattenModules(db.projects))) {
      return res.status(400).json({ error: 'Choose a system / module.' });
    }
    const update = {
      id: crypto.randomUUID(),
      updateId: nextUpdateId(db),
      date: body.date || todayStamp(),
      module: canonicalModule(body.module),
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
    if (body.module !== undefined) {
      if (!isKnownModule(body.module, flattenModules(req.db.projects))) {
        return res.status(400).json({ error: 'Choose a system / module.' });
      }
      body.module = canonicalModule(body.module);
    }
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

function readProjectBody(body, projects, currentId = null) {
  const name = String(body.name || '').trim();
  const client = String(body.client || '').trim();
  const description = String(body.description || '').trim();
  const status = String(body.status || '').trim();
  const startDate = String(body.startDate || '').trim();
  const dueDate = String(body.dueDate || '').trim();
  const owner = String(body.owner || '').trim();
  if (name.length < 2 || name.length > 60) return { error: 'Enter a project name between 2 and 60 characters.' };
  if (projects.some((project) => project.id !== currentId && project.name.toLowerCase() === name.toLowerCase())) {
    return { error: 'That project name is already in use.' };
  }
  if (client.length < 2) return { error: 'Enter the client or organisation.' };
  if (description.length < 8) return { error: 'Describe the project scope.' };
  if (!PROJECT_STATUSES.includes(status)) return { error: 'Choose a project status.' };
  if (!startDate) return { error: 'Enter the project start date.' };
  if (!dueDate && !currentId) return { error: 'Enter the project target date.' };
  if (dueDate && dueDate < startDate) return { error: 'Target date must be on or after the start date.' };
  if (!UPDATE_OWNERS.includes(owner)) return { error: 'Choose the project owner.' };
  return { name, client, description, status, startDate, dueDate, owner };
}

function readModules(body, projectName, existing = []) {
  const rows = Array.isArray(body.modules) ? body.modules : [];
  const modules = [];
  const seen = new Set(existing.map((mod) => mod.id.toLowerCase()));
  for (const row of rows) {
    const rawName = String(row?.name || '').trim();
    const scope = String(row?.scope || '').trim();
    if (!rawName && !scope) continue;
    if (rawName.length < 2) return { error: 'Each module needs a name.' };
    if (scope.length < 4) return { error: 'Each module needs a short scope.' };
    const id = moduleIdFor(projectName, rawName);
    if (seen.has(id.toLowerCase())) return { error: `Module ${id} is already on this project.` };
    seen.add(id.toLowerCase());
    modules.push({ id, name: id, scope });
  }
  if (!existing.length && !modules.length) return { error: 'Add at least one module for this project.' };
  return { modules };
}

app.post('/api/projects', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    if (!Array.isArray(db.projects)) db.projects = [];
    const parsed = readProjectBody(req.body || {}, db.projects);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const moduleResult = readModules(req.body || {}, parsed.name);
    if (moduleResult.error) return res.status(400).json({ error: moduleResult.error });
    const taken = new Set(flattenModules(db.projects).map((mod) => mod.id.toLowerCase()));
    if (moduleResult.modules.some((mod) => taken.has(mod.id.toLowerCase()))) {
      return res.status(400).json({ error: 'One of those module names is already used by another project.' });
    }
    const stamp = nowIso();
    const project = {
      id: crypto.randomUUID(),
      ...parsed,
      modules: moduleResult.modules,
      createdAt: stamp,
      updatedAt: stamp
    };
    db.projects.push(project);
    addActivity(db, {
      type: 'project_created',
      userId: req.user.id,
      userName: req.user.name,
      message: `${req.user.shortName} added project ${project.name}`
    });
    await saveDb(db);
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/projects/:id', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const project = (db.projects || []).find((item) => item.id === req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    const parsed = readProjectBody({ ...project, ...(req.body || {}) }, db.projects, project.id);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    Object.assign(project, parsed, { updatedAt: nowIso() });
    addActivity(db, {
      type: 'project_updated',
      userId: req.user.id,
      userName: req.user.name,
      message: `${req.user.shortName} updated project ${project.name}`
    });
    await saveDb(db);
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

app.post('/api/projects/:id/modules', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const project = (db.projects || []).find((item) => item.id === req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    const moduleResult = readModules({ modules: [req.body || {}] }, project.name, project.modules || []);
    if (moduleResult.error) return res.status(400).json({ error: moduleResult.error });
    if (!moduleResult.modules.length) return res.status(400).json({ error: 'Add a module name and scope.' });
    const taken = new Set(flattenModules(db.projects).map((mod) => mod.id.toLowerCase()));
    if (moduleResult.modules.some((mod) => taken.has(mod.id.toLowerCase()))) {
      return res.status(400).json({ error: 'That module name is already used.' });
    }
    project.modules = [...(project.modules || []), ...moduleResult.modules];
    project.updatedAt = nowIso();
    addActivity(db, {
      type: 'project_module',
      userId: req.user.id,
      userName: req.user.name,
      message: `${req.user.shortName} added ${moduleResult.modules[0].name} to ${project.name}`
    });
    await saveDb(db);
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

function moduleDisplayName(projectName, mod) {
  const group = String(projectName || '').trim();
  const name = String(mod?.name || mod?.id || '').trim();
  if (group && name.toLowerCase().startsWith(`${group.toLowerCase()} `)) {
    return name.slice(group.length).trim() || name;
  }
  return name;
}

app.patch('/api/projects/:id/modules/:moduleId', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const project = (db.projects || []).find((item) => item.id === req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    const moduleId = decodeURIComponent(req.params.moduleId);
    const mod = (project.modules || []).find((item) => item.id === moduleId);
    if (!mod) return res.status(404).json({ error: 'Module not found.' });
    const name = String(req.body?.name || '').trim();
    const scope = String(req.body?.scope || '').trim();
    if (name.length < 2) return res.status(400).json({ error: 'Each module needs a name.' });
    if (scope.length < 4) return res.status(400).json({ error: 'Each module needs a short scope.' });
    const clash = (project.modules || []).some((item) => item.id !== mod.id && moduleDisplayName(project.name, item).toLowerCase() === name.toLowerCase());
    if (clash) return res.status(400).json({ error: 'That module name is already on this project.' });
    mod.name = name;
    mod.scope = scope;
    project.updatedAt = nowIso();
    addActivity(db, {
      type: 'project_module_updated',
      userId: req.user.id,
      userName: req.user.name,
      message: `${req.user.shortName} updated ${name} on ${project.name}`
    });
    await saveDb(db);
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/projects/:id/modules/:moduleId', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const project = (db.projects || []).find((item) => item.id === req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    const moduleId = decodeURIComponent(req.params.moduleId);
    const mod = (project.modules || []).find((item) => item.id === moduleId);
    if (!mod) return res.status(404).json({ error: 'Module not found.' });
    if ((project.modules || []).length < 2) return res.status(400).json({ error: 'Keep at least one module on the project.' });
    const inUse = db.tasks.some((task) => task.module === mod.id) || db.updates.some((update) => update.module === mod.id);
    if (inUse) return res.status(400).json({ error: 'Move or finish the module tasks and updates before removing it.' });
    project.modules = project.modules.filter((item) => item.id !== mod.id);
    project.updatedAt = nowIso();
    addActivity(db, {
      type: 'project_module_deleted',
      userId: req.user.id,
      userName: req.user.name,
      message: `${req.user.shortName} removed ${moduleDisplayName(project.name, mod)} from ${project.name}`
    });
    await saveDb(db);
    res.json({ project });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/projects/:id', requireAuth, async (req, res, next) => {
  try {
    const db = req.db;
    const project = (db.projects || []).find((item) => item.id === req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    const moduleIds = new Set((project.modules || []).map((mod) => mod.id));
    const inUse = db.tasks.some((task) => moduleIds.has(task.module)) || db.updates.some((update) => moduleIds.has(update.module));
    if (inUse) return res.status(400).json({ error: 'Move or finish the project tasks and updates before removing it.' });
    db.projects = db.projects.filter((item) => item.id !== project.id);
    addActivity(db, {
      type: 'project_deleted',
      userId: req.user.id,
      userName: req.user.name,
      message: `${req.user.shortName} removed project ${project.name}`
    });
    await saveDb(db);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/chat', requireAuth, async (req, res, next) => {
  try {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Write a message first.' });
    if (text.length > 1000) return res.status(400).json({ error: 'Keep the message under 1000 characters.' });
    if (!Array.isArray(req.db.messages)) req.db.messages = [];
    const message = {
      id: crypto.randomUUID(),
      fromId: req.user.id,
      fromName: req.user.name,
      text,
      at: nowIso()
    };
    req.db.messages.push(message);
    req.db.messages = req.db.messages.slice(-400);
    req.user.chatReadAt = message.at;
    await saveDb(req.db);
    res.json({ message });
  } catch (err) {
    next(err);
  }
});

app.post('/api/chat/read', requireAuth, async (req, res, next) => {
  try {
    req.user.chatReadAt = nowIso();
    await saveDb(req.db);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

function owned(list, id, userId) {
  return (list || []).find((item) => item.id === id && item.userId === userId) || null;
}

function canDeleteNote(note, userId) {
  if (!note || note.userId !== userId) return false;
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
  if (!session || session.userId !== userId) return false;
  if (!session.endedAt) return false;
  return !taggedByOther(session, userId);
}

function reminderAccess(list, id, userId) {
  return (list || []).find((item) => item.id === id && (item.userId === userId || item.createdBy === userId)) || null;
}

function mentionNames(user) {
  return [user.shortName, user.username, user.name].filter(Boolean);
}

function mentionedUserIds(text, users) {
  const source = String(text || '');
  return (users || [])
    .filter((user) => mentionNames(user).some((name) => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|\\s)@${escaped}(?=\\s|$|[.,!?])`, 'i').test(source);
    }))
    .map((user) => user.id);
}

function reminderAssignees(db, actorId, body) {
  const requested = Array.isArray(body?.assigneeIds) ? body.assigneeIds.map(String) : [];
  const mentioned = mentionedUserIds(`${body?.title || ''} ${body?.notes || ''}`, db.users);
  const ids = [...new Set([...requested, ...mentioned])].filter((id) => db.users.some((user) => user.id === id));
  return ids.length ? ids : [actorId];
}

function cleanTags(value) {
  const raw = Array.isArray(value) ? value : String(value || '').split(',');
  return [...new Set(raw.map((tag) => String(tag || '').trim()).filter(Boolean))].slice(0, 8);
}

function cleanPlanItems(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => ({
      id: String(item?.id || crypto.randomUUID()),
      text: String(item?.text || '').trim(),
      done: Boolean(item?.done),
      createdBy: item?.createdBy ? String(item.createdBy) : ''
    }))
    .filter((item) => item.text)
    .slice(0, 40);
}

function mergePlanItems(existing, incoming, userId) {
  const previous = Array.isArray(existing) ? existing : [];
  const previousById = new Map(previous.map((item) => [item.id, item]));
  const locked = previous.filter((item) => taggedByOther(item, userId));
  const lockedIds = new Set(locked.map((item) => item.id));
  const next = cleanPlanItems(incoming)
    .filter((item) => !lockedIds.has(item.id))
    .map((item) => {
      const prior = previousById.get(item.id);
      return {
        id: item.id,
        text: item.text,
        done: item.done,
        createdBy: prior?.createdBy || userId
      };
    });
  return [...locked.map((item) => ({
    id: item.id,
    text: item.text,
    done: Boolean(item.done),
    createdBy: item.createdBy
  })), ...next].slice(0, 40);
}

app.post('/api/workspace/notes', requireAuth, async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim();
    const body = String(req.body?.body || '').trim();
    if (!title && !body) return res.status(400).json({ error: 'Write a note title or body.' });
    if (!Array.isArray(req.db.workspaceNotes)) req.db.workspaceNotes = [];
    const stamp = nowIso();
    const note = {
      id: crypto.randomUUID(),
      userId: req.user.id,
      createdBy: req.user.id,
      title: title || 'Untitled note',
      body,
      tags: cleanTags(req.body?.tags),
      pinned: Boolean(req.body?.pinned),
      createdAt: stamp,
      updatedAt: stamp
    };
    req.db.workspaceNotes.unshift(note);
    await saveDb(req.db);
    res.json({ note, workspace: workspaceFor(req.db, req.user.id) });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/workspace/notes/:id', requireAuth, async (req, res, next) => {
  try {
    const note = owned(req.db.workspaceNotes, req.params.id, req.user.id);
    if (!note) return res.status(404).json({ error: 'Note not found.' });
    if (req.body?.title !== undefined) note.title = String(req.body.title || '').trim() || 'Untitled note';
    if (req.body?.body !== undefined) note.body = String(req.body.body || '');
    if (req.body?.tags !== undefined) note.tags = cleanTags(req.body.tags);
    if (req.body?.pinned !== undefined) note.pinned = Boolean(req.body.pinned);
    note.updatedAt = nowIso();
    await saveDb(req.db);
    res.json({ note, workspace: workspaceFor(req.db, req.user.id) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/workspace/notes/bulk-delete', requireAuth, async (req, res, next) => {
  try {
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter(Boolean))];
    if (!ids.length) return res.status(400).json({ error: 'Select at least one note.' });
    const notes = req.db.workspaceNotes || [];
    const blocked = [];
    const remove = new Set();
    for (const id of ids) {
      const note = notes.find((item) => item.id === id && item.userId === req.user.id);
      if (!note) continue;
      if (!canDeleteNote(note, req.user.id)) {
        blocked.push(id);
        continue;
      }
      remove.add(id);
    }
    if (!remove.size) {
      return res.status(blocked.length ? 403 : 404).json({
        error: blocked.length ? 'You cannot delete a note another user tagged you in.' : 'Note not found.'
      });
    }
    req.db.workspaceNotes = notes.filter((item) => !remove.has(item.id));
    await saveDb(req.db);
    res.json({
      ok: true,
      deleted: remove.size,
      blocked: blocked.length,
      workspace: workspaceFor(req.db, req.user.id)
    });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/workspace/notes/:id', requireAuth, async (req, res, next) => {
  try {
    const note = owned(req.db.workspaceNotes, req.params.id, req.user.id);
    if (!note) return res.status(404).json({ error: 'Note not found.' });
    if (!canDeleteNote(note, req.user.id)) {
      return res.status(403).json({ error: 'You cannot delete a note another user tagged you in.' });
    }
    req.db.workspaceNotes = req.db.workspaceNotes.filter((item) => item.id !== note.id);
    await saveDb(req.db);
    res.json({ ok: true, workspace: workspaceFor(req.db, req.user.id) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/workspace/reminders', requireAuth, async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim();
    const dueAt = String(req.body?.dueAt || '').trim();
    if (!title) return res.status(400).json({ error: 'Reminder title is required.' });
    if (!dueAt || Number.isNaN(new Date(dueAt).getTime())) {
      return res.status(400).json({ error: 'Choose a valid reminder time.' });
    }
    if (!Array.isArray(req.db.workspaceReminders)) req.db.workspaceReminders = [];
    const stamp = nowIso();
    const notes = String(req.body?.notes || '').trim();
    const assignees = reminderAssignees(req.db, req.user.id, { ...req.body, title, notes });
    const reminders = assignees.map((userId) => ({
      id: crypto.randomUUID(),
      userId,
      createdBy: req.user.id,
      createdByName: req.user.shortName || req.user.name,
      title,
      notes,
      dueAt: new Date(dueAt).toISOString(),
      done: false,
      doneAt: '',
      createdAt: stamp,
      updatedAt: stamp
    }));
    req.db.workspaceReminders.push(...reminders);
    await saveDb(req.db);
    res.json({ reminder: reminders[0], reminders, workspace: workspaceFor(req.db, req.user.id) });
  } catch (err) {
    next(err);
  }
});

app.patch('/api/workspace/reminders/:id', requireAuth, async (req, res, next) => {
  try {
    const reminder = reminderAccess(req.db.workspaceReminders, req.params.id, req.user.id);
    if (!reminder) return res.status(404).json({ error: 'Reminder not found.' });
    if (req.body?.title !== undefined) {
      const title = String(req.body.title || '').trim();
      if (!title) return res.status(400).json({ error: 'Reminder title is required.' });
      reminder.title = title;
    }
    if (req.body?.notes !== undefined) reminder.notes = String(req.body.notes || '').trim();
    if (req.body?.dueAt !== undefined) {
      const dueAt = String(req.body.dueAt || '').trim();
      if (!dueAt || Number.isNaN(new Date(dueAt).getTime())) {
        return res.status(400).json({ error: 'Choose a valid reminder time.' });
      }
      reminder.dueAt = new Date(dueAt).toISOString();
    }
    if (req.body?.done !== undefined) {
      reminder.done = Boolean(req.body.done);
      reminder.doneAt = reminder.done ? nowIso() : '';
    }
    reminder.updatedAt = nowIso();
    await saveDb(req.db);
    res.json({ reminder, workspace: workspaceFor(req.db, req.user.id) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/workspace/reminders/:id/snooze', requireAuth, async (req, res, next) => {
  try {
    const reminder = reminderAccess(req.db.workspaceReminders, req.params.id, req.user.id);
    if (!reminder) return res.status(404).json({ error: 'Reminder not found.' });
    const minutes = Number(req.body?.minutes);
    const until = String(req.body?.until || '').trim();
    let nextDue;
    if (until && !Number.isNaN(new Date(until).getTime())) nextDue = new Date(until);
    else if (Number.isFinite(minutes) && minutes > 0) nextDue = new Date(Date.now() + minutes * 60000);
    else nextDue = new Date(Date.now() + 60 * 60000);
    reminder.dueAt = nextDue.toISOString();
    reminder.done = false;
    reminder.doneAt = '';
    reminder.updatedAt = nowIso();
    await saveDb(req.db);
    res.json({ reminder, workspace: workspaceFor(req.db, req.user.id) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/workspace/reminders/bulk-delete', requireAuth, async (req, res, next) => {
  try {
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter(Boolean))];
    if (!ids.length) return res.status(400).json({ error: 'Select at least one reminder.' });
    const reminders = req.db.workspaceReminders || [];
    const blocked = [];
    const remove = new Set();
    for (const id of ids) {
      const reminder = reminderAccess(reminders, id, req.user.id);
      if (!reminder) continue;
      if (!canDeleteReminder(reminder, req.user.id)) {
        blocked.push(id);
        continue;
      }
      remove.add(id);
    }
    if (!remove.size) {
      return res.status(blocked.length ? 403 : 404).json({
        error: blocked.length ? 'You cannot delete a reminder another user tagged you in.' : 'Reminder not found.'
      });
    }
    req.db.workspaceReminders = reminders.filter((item) => !remove.has(item.id));
    await saveDb(req.db);
    res.json({
      ok: true,
      deleted: remove.size,
      blocked: blocked.length,
      workspace: workspaceFor(req.db, req.user.id)
    });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/workspace/reminders/:id', requireAuth, async (req, res, next) => {
  try {
    const reminder = reminderAccess(req.db.workspaceReminders, req.params.id, req.user.id);
    if (!reminder) return res.status(404).json({ error: 'Reminder not found.' });
    if (!canDeleteReminder(reminder, req.user.id)) {
      return res.status(403).json({ error: 'You cannot delete a reminder another user tagged you in.' });
    }
    req.db.workspaceReminders = req.db.workspaceReminders.filter((item) => item.id !== reminder.id);
    await saveDb(req.db);
    res.json({ ok: true, workspace: workspaceFor(req.db, req.user.id) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/workspace/focus/start', requireAuth, async (req, res, next) => {
  try {
    if (runningFocusFor(req.db, req.user.id)) {
      return res.status(400).json({ error: 'A focus session is already running.' });
    }
    if (!Array.isArray(req.db.focusSessions)) req.db.focusSessions = [];
    const session = {
      id: crypto.randomUUID(),
      userId: req.user.id,
      intention: String(req.body?.intention || '').trim() || 'Focus block',
      startedAt: nowIso(),
      endedAt: '',
      note: ''
    };
    req.db.focusSessions.unshift(session);
    await saveDb(req.db);
    res.json({ session, workspace: workspaceFor(req.db, req.user.id) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/workspace/focus/stop', requireAuth, async (req, res, next) => {
  try {
    const session = runningFocusFor(req.db, req.user.id);
    if (!session) return res.status(400).json({ error: 'No focus session is running.' });
    session.endedAt = nowIso();
    session.note = String(req.body?.note || '').trim();
    await saveDb(req.db);
    res.json({ session, workspace: workspaceFor(req.db, req.user.id) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/workspace/focus/bulk-delete', requireAuth, async (req, res, next) => {
  try {
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter(Boolean))];
    if (!ids.length) return res.status(400).json({ error: 'Select at least one focus session.' });
    const sessions = req.db.focusSessions || [];
    const blocked = [];
    const remove = new Set();
    for (const id of ids) {
      const session = owned(sessions, id, req.user.id);
      if (!session) continue;
      if (!canDeleteFocus(session, req.user.id)) {
        blocked.push(id);
        continue;
      }
      remove.add(id);
    }
    if (!remove.size) {
      if (blocked.length) {
        const runningOnly = blocked.every((id) => {
          const session = owned(sessions, id, req.user.id);
          return session && !session.endedAt && !taggedByOther(session, req.user.id);
        });
        return res.status(runningOnly ? 400 : 403).json({
          error: runningOnly
            ? 'Stop the focus session before deleting it.'
            : 'You cannot delete a focus session another user tagged you in.'
        });
      }
      return res.status(404).json({ error: 'Focus session not found.' });
    }
    req.db.focusSessions = sessions.filter((item) => !remove.has(item.id));
    await saveDb(req.db);
    res.json({
      ok: true,
      deleted: remove.size,
      blocked: blocked.length,
      workspace: workspaceFor(req.db, req.user.id)
    });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/workspace/focus/:id', requireAuth, async (req, res, next) => {
  try {
    const session = owned(req.db.focusSessions, req.params.id, req.user.id);
    if (!session) return res.status(404).json({ error: 'Focus session not found.' });
    if (!session.endedAt) return res.status(400).json({ error: 'Stop the focus session before deleting it.' });
    if (!canDeleteFocus(session, req.user.id)) {
      return res.status(403).json({ error: 'You cannot delete a focus session another user tagged you in.' });
    }
    req.db.focusSessions = req.db.focusSessions.filter((item) => item.id !== session.id);
    await saveDb(req.db);
    res.json({ ok: true, workspace: workspaceFor(req.db, req.user.id) });
  } catch (err) {
    next(err);
  }
});

app.put('/api/workspace/plans/:date', requireAuth, async (req, res, next) => {
  try {
    const date = String(req.params.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Use a valid plan date.' });
    }
    const today = todayStamp();
    const tomorrow = tomorrowStamp(today);
    if (date !== today && date !== tomorrow) {
      return res.status(400).json({ error: 'Plans can be saved for today or tomorrow.' });
    }
    if (!Array.isArray(req.db.dayPlans)) req.db.dayPlans = [];
    let plan = req.db.dayPlans.find((item) => item.userId === req.user.id && item.date === date);
    if (!plan) {
      plan = emptyDayPlan(req.user.id, date);
      req.db.dayPlans.push(plan);
    }
    if (req.body?.notes !== undefined) plan.notes = String(req.body.notes || '');
    if (req.body?.items !== undefined) plan.items = mergePlanItems(plan.items, req.body.items, req.user.id);
    plan.updatedAt = nowIso();
    await saveDb(req.db);
    res.json({ plan, workspace: workspaceFor(req.db, req.user.id) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/workspace/plans/:date/items/delete', requireAuth, async (req, res, next) => {
  try {
    const date = String(req.params.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Use a valid plan date.' });
    }
    const today = todayStamp();
    const tomorrow = tomorrowStamp(today);
    if (date !== today && date !== tomorrow) {
      return res.status(400).json({ error: 'Plans can be saved for today or tomorrow.' });
    }
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter(Boolean))];
    if (!ids.length) return res.status(400).json({ error: 'Select at least one tomorrow item.' });
    if (!Array.isArray(req.db.dayPlans)) req.db.dayPlans = [];
    const plan = req.db.dayPlans.find((item) => item.userId === req.user.id && item.date === date);
    if (!plan) return res.status(404).json({ error: 'Tomorrow item not found.' });
    const items = Array.isArray(plan.items) ? plan.items : [];
    const blocked = [];
    const remove = new Set();
    for (const id of ids) {
      const item = items.find((entry) => entry.id === id);
      if (!item) continue;
      if (taggedByOther(item, req.user.id)) {
        blocked.push(id);
        continue;
      }
      remove.add(id);
    }
    if (!remove.size) {
      return res.status(blocked.length ? 403 : 404).json({
        error: blocked.length ? 'You cannot delete a tomorrow item another user tagged you in.' : 'Tomorrow item not found.'
      });
    }
    plan.items = items.filter((item) => !remove.has(item.id));
    plan.updatedAt = nowIso();
    await saveDb(req.db);
    res.json({
      ok: true,
      deleted: remove.size,
      blocked: blocked.length,
      plan,
      workspace: workspaceFor(req.db, req.user.id)
    });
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

function hourError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function requestedHour(req) {
  if (req.query.hour == null || req.query.hour === '') return currentHourKey();
  const hour = Number(req.query.hour);
  if (!Number.isInteger(hour)) throw hourError('That hour is not available.', 400);
  return hour;
}

async function cardsForHour(hourKey) {
  const current = currentHourKey();
  if (!Number.isInteger(hourKey) || hourKey > current) throw hourError('That hour is not available.', 400);
  const saved = await readSavedHour(hourKey).catch((err) => {
    console.error('Saved daily hour could not be read:', err.message);
    return null;
  });
  if (saved?.cards) {
    const existing = saved.cards.cards?.find((card) => card.id === 'hadith');
    if (hadithCardReady(existing)) return saved.cards;
    try {
      const upgraded = await withDailyHadith(saved.cards, hourKey);
      await updateHourCards(hourKey, upgraded);
      const next = upgraded.cards?.find((card) => card.id === 'hadith');
      if (!sameHadithText(existing, next) && saved.study?.hadithStudy) {
        await updateHourStudy(hourKey, { ...saved.study, hadithStudy: '' });
      }
      return upgraded;
    } catch (err) {
      console.error('Daily hadith could not be added:', err.message);
      return saved.cards;
    }
  }
  if (hourKey !== current) throw hourError('That hour was not saved.', 404);
  const cards = await getDailyCards(hourKey);
  try {
    const stored = await saveHourCards(hourKey, cards);
    return stored?.cards || cards;
  } catch (err) {
    console.error('Daily hour could not be saved:', err.message);
    return cards;
  }
}

async function studyForHour(hourKey) {
  await cardsForHour(hourKey);
  const saved = await readSavedHour(hourKey).catch(() => null);
  if (saved?.study?.used && saved.study.hadithStudy) return saved.study;
  if (saved?.study?.used) {
    const upgraded = await withHadithStudy(saved.study, hourKey);
    if (upgraded.hadithStudy) {
      try {
        await updateHourStudy(hourKey, upgraded);
      } catch (err) {
        console.error('Daily hadith explanation could not be saved:', err.message);
      }
    }
    return upgraded;
  }
  const study = await getDailyStudy(hourKey);
  try {
    await saveHourStudy(hourKey, study);
  } catch (err) {
    console.error('Daily study hour could not be saved:', err.message);
  }
  return study;
}

app.get('/api/daily-hours', requireAuth, async (_req, res, next) => {
  try {
    await cardsForHour(currentHourKey());
    res.json(hourWindow(await listSavedHours(), currentHourKey()));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Daily hours unavailable:', err.message);
    res.status(502).json({ error: 'The saved hours could not be loaded.' });
  }
});

app.get('/api/daily-cards', requireAuth, async (req, res, next) => {
  try {
    res.json(await cardsForHour(requestedHour(req)));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Daily cards unavailable:', err.message);
    res.status(502).json({ error: 'The daily cards could not be loaded.' });
  }
});

app.get('/api/daily-cards/study', requireAuth, async (req, res, next) => {
  try {
    res.json(await studyForHour(requestedHour(req)));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'The tracker could not reach the database.' });
});

const dist = path.join(__dirname, '..', 'dist');
if (fs.existsSync(dist) && !process.env.VERCEL) {
  app.use(express.static(dist));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const launchedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (launchedDirectly) {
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
}

export default app;
