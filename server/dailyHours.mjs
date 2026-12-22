import { connectDb } from './store.mjs';

export const HOUR_WINDOW = 24;

function hourStart(hourKey) {
  return new Date(hourKey * 3_600_000).toISOString();
}

export function hourWindow(rows, currentHourKey, limit = HOUR_WINDOW) {
  const sorted = (rows || [])
    .filter((row) => Number.isInteger(row?.hourKey) && row.hourKey <= currentHourKey)
    .sort((a, b) => a.hourKey - b.hourKey);
  const recentRows = sorted.slice(-limit);
  const preservedRows = sorted.slice(0, Math.max(0, sorted.length - limit));
  return {
    currentHourKey,
    recent: recentRows.map((row, index) => ({
      hourKey: row.hourKey,
      label: `${index + 1}H`,
      startedAt: hourStart(row.hourKey),
      current: row.hourKey === currentHourKey
    })),
    preserved: preservedRows.map((row) => ({
      hourKey: row.hourKey,
      startedAt: hourStart(row.hourKey)
    }))
  };
}

export async function readSavedHour(hourKey) {
  const db = await connectDb();
  return db.collection('dailyHours').findOne({ hourKey });
}

export async function listSavedHours() {
  const db = await connectDb();
  return db.collection('dailyHours').find({}, { projection: { hourKey: 1, savedAt: 1 } }).sort({ hourKey: 1 }).toArray();
}

export async function saveHourCards(hourKey, cards) {
  const db = await connectDb();
  await db.collection('dailyHours').updateOne(
    { hourKey },
    { $setOnInsert: { hourKey, cards, savedAt: new Date().toISOString() } },
    { upsert: true }
  );
  return db.collection('dailyHours').findOne({ hourKey });
}

export async function updateHourCards(hourKey, cards) {
  const db = await connectDb();
  await db.collection('dailyHours').updateOne(
    { hourKey },
    { $set: { cards } }
  );
  return db.collection('dailyHours').findOne({ hourKey });
}

export async function saveHourStudy(hourKey, study) {
  if (!study?.used) return;
  const db = await connectDb();
  await db.collection('dailyHours').updateOne(
    {
      hourKey,
      $or: [{ study: { $exists: false } }, { 'study.used': { $ne: true } }]
    },
    { $set: { study } }
  );
}

export async function updateHourStudy(hourKey, study) {
  if (!study?.used) return;
  const db = await connectDb();
  await db.collection('dailyHours').updateOne(
    { hourKey },
    { $set: { study } }
  );
}
