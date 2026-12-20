import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { USERS, canonicalModule, seedProjects } from './constants.mjs';

dns.setServers(['8.8.8.8', '1.1.1.1']);

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadEnvFile() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvFile();

function mongoUri() {
  return process.env.MONGODB_URI;
}

function mongoDbName() {
  return process.env.MONGODB_DB || 'work_tracker';
}

let client;
let dbHandle;
let lock = Promise.resolve();

function withLock(fn) {
  const run = lock.then(fn, fn);
  lock = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function seededUsers() {
  return USERS.map((user) => ({
    id: user.id,
    username: user.username,
    name: user.name,
    shortName: user.shortName,
    initials: user.initials,
    prefix: user.prefix,
    ...hashPassword(user.defaultPassword)
  }));
}

function stripMongo(doc) {
  if (!doc) return doc;
  const { _id, ...rest } = doc;
  return rest;
}

async function replaceAll(collection, docs, idField = 'id') {
  await collection.deleteMany({});
  if (!docs.length) return;
  await collection.insertMany(
    docs.map((doc) => ({ ...doc, _id: doc[idField] })),
    { ordered: false }
  );
}

export async function connectDb() {
  if (dbHandle) return dbHandle;
  const uri = mongoUri();
  if (!uri) {
    throw new Error('MONGODB_URI is missing. Add it to the environment.');
  }
  client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  dbHandle = client.db(mongoDbName());
  await dbHandle.collection('users').createIndex({ username: 1 }, { unique: true });
  await dbHandle.collection('tasks').createIndex({ taskId: 1 }, { unique: true });
  await dbHandle.collection('updates').createIndex({ updateId: 1 }, { unique: true });
  await dbHandle.collection('projects').createIndex({ name: 1 }, { unique: true });
  const projectCount = await dbHandle.collection('projects').countDocuments();
  if (!projectCount) {
    await replaceAll(dbHandle.collection('projects'), seedProjects());
  }
  const userCount = await dbHandle.collection('users').countDocuments();
  if (!userCount) {
    await replaceAll(dbHandle.collection('users'), seededUsers());
    await dbHandle.collection('meta').updateOne(
      { _id: 'counters' },
      { $set: { A: 0, I: 0, SYS: 0 } },
      { upsert: true }
    );
  }
  return dbHandle;
}

async function readDb() {
  const db = await connectDb();
  const [users, authSessions, tasks, sessionsLog, updates, activity, messages, projects, countersDoc] = await Promise.all([
    db.collection('users').find().toArray(),
    db.collection('authSessions').find().toArray(),
    db.collection('tasks').find().toArray(),
    db.collection('timeSessions').find().toArray(),
    db.collection('updates').find().toArray(),
    db.collection('activity').find().sort({ at: -1 }).toArray(),
    db.collection('messages').find().sort({ at: 1 }).toArray(),
    db.collection('projects').find().toArray(),
    db.collection('meta').findOne({ _id: 'counters' })
  ]);

  const sessions = {};
  for (const row of authSessions) {
    sessions[row._id] = { userId: row.userId, createdAt: row.createdAt };
  }

  return {
    users: users.map(stripMongo),
    sessions,
    tasks: tasks.map((task) => ({ ...stripMongo(task), module: canonicalModule(task.module) })),
    sessionsLog: sessionsLog.map(stripMongo),
    updates: updates.map((update) => ({ ...stripMongo(update), module: canonicalModule(update.module) })),
    activity: activity.map(stripMongo),
    messages: messages.map(stripMongo),
    projects: (projects.length ? projects : seedProjects()).map(stripMongo),
    counters: {
      A: countersDoc?.A || 0,
      I: countersDoc?.I || 0,
      SYS: countersDoc?.SYS || 0
    }
  };
}

async function writeDb(state) {
  const db = await connectDb();
  const authSessions = Object.entries(state.sessions || {}).map(([token, session]) => ({
    id: token,
    userId: session.userId,
    createdAt: session.createdAt
  }));
  await Promise.all([
    replaceAll(db.collection('users'), state.users || []),
    replaceAll(db.collection('authSessions'), authSessions),
    replaceAll(db.collection('tasks'), state.tasks || []),
    replaceAll(db.collection('timeSessions'), state.sessionsLog || []),
    replaceAll(db.collection('updates'), state.updates || []),
    replaceAll(db.collection('activity'), (state.activity || []).slice(0, 400)),
    replaceAll(db.collection('messages'), (state.messages || []).slice(-400)),
    replaceAll(db.collection('projects'), state.projects || []),
    db.collection('meta').updateOne(
      { _id: 'counters' },
      { $set: { A: state.counters?.A || 0, I: state.counters?.I || 0, SYS: state.counters?.SYS || 0 } },
      { upsert: true }
    )
  ]);
}

export function loadDb() {
  return withLock(readDb);
}

export function saveDb(state) {
  return withLock(() => writeDb(state));
}

export function verifyPassword(user, password) {
  const hash = crypto.scryptSync(password, user.salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(user.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function setPassword(user, password) {
  const next = hashPassword(password);
  user.salt = next.salt;
  user.hash = next.hash;
}

export function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    shortName: user.shortName,
    initials: user.initials,
    prefix: user.prefix
  };
}

export function nowIso() {
  return new Date().toISOString();
}

export function todayStamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addActivity(db, entry) {
  db.activity.unshift({
    id: crypto.randomUUID(),
    at: nowIso(),
    ...entry
  });
  db.activity = db.activity.slice(0, 400);
}

export function nextTaskId(db, prefix) {
  db.counters[prefix] = (db.counters[prefix] || 0) + 1;
  return `${prefix}-${String(db.counters[prefix]).padStart(3, '0')}`;
}

export function nextUpdateId(db) {
  db.counters.SYS = (db.counters.SYS || 0) + 1;
  return `SYS-${String(db.counters.SYS).padStart(3, '0')}`;
}

export function runningTimerFor(db, userId) {
  return db.sessionsLog.find((s) => s.userId === userId && !s.endedAt) || null;
}

export function taskTimeMs(db, taskId, now = Date.now()) {
  return db.sessionsLog
    .filter((s) => s.taskId === taskId)
    .reduce((sum, s) => {
      const end = s.endedAt ? new Date(s.endedAt).getTime() : now;
      return sum + Math.max(0, end - new Date(s.startedAt).getTime());
    }, 0);
}

export function userTimeMs(db, userId, fromMs, toMs = Date.now()) {
  return db.sessionsLog
    .filter((s) => s.userId === userId)
    .reduce((sum, s) => {
      const start = new Date(s.startedAt).getTime();
      const end = s.endedAt ? new Date(s.endedAt).getTime() : Date.now();
      const overlapStart = Math.max(start, fromMs);
      const overlapEnd = Math.min(end, toMs);
      return sum + Math.max(0, overlapEnd - overlapStart);
    }, 0);
}

export function enrichTask(db, task, now = Date.now()) {
  const sessions = db.sessionsLog
    .filter((s) => s.taskId === task.id)
    .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  const running = sessions.find((s) => !s.endedAt) || null;
  return {
    ...task,
    workLog: Array.isArray(task.workLog) ? task.workLog : [],
    totalMs: taskTimeMs(db, task.id, now),
    sessionCount: sessions.length,
    running,
    sessions
  };
}

export function isOpenTask(task) {
  return task.status !== 'Completed';
}

export function isOverdue(task, today = todayStamp()) {
  return isOpenTask(task) && task.dueDate && task.dueDate < today;
}

export function isUrgent(task) {
  return isOpenTask(task) && (task.urgent === 'Yes' || task.priority === 'Critical');
}

export function updateNeedsAttention(update) {
  return (
    update.status === 'Needs Acknowledgement' ||
    (update.urgent === 'Yes' && update.status !== 'Closed' && update.status !== 'Implemented')
  );
}
