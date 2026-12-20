export function formatDuration(ms) {
  const total = Math.max(0, Math.floor((ms || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function formatClock(ms) {
  const total = Math.max(0, Math.floor((ms || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

export function formatHours(ms) {
  return ((ms || 0) / 3600000).toFixed(2);
}

export function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value.includes('T') ? value : `${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function todayStamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isOpen(task) {
  return task.status !== 'Completed';
}

export function isOverdue(task) {
  return isOpen(task) && task.dueDate && task.dueDate < todayStamp();
}

export function liveMs(task, now = Date.now()) {
  if (!task.running) return task.totalMs || 0;
  const started = new Date(task.running.startedAt).getTime();
  const already = (task.sessions || [])
    .filter((s) => s.id !== task.running.id)
    .reduce((sum, s) => sum + (s.durationMs || Math.max(0, new Date(s.endedAt) - new Date(s.startedAt))), 0);
  return already + Math.max(0, now - started);
}

export function classNames(...parts) {
  return parts.filter(Boolean).join(' ');
}

export function moduleShortName(mod) {
  const group = String(mod?.group || '').trim();
  const name = String(mod?.name || mod?.id || '').trim();
  if (group && name.toLowerCase().startsWith(`${group.toLowerCase()} `)) {
    return name.slice(group.length).trim() || name;
  }
  return name;
}

export function parseDay(stamp) {
  if (!stamp) return null;
  const d = new Date(`${stamp}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toStamp(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(stamp, days) {
  const d = parseDay(stamp) || new Date();
  d.setDate(d.getDate() + days);
  return toStamp(d);
}

export function dayDiff(fromStamp, toStampValue) {
  const from = parseDay(fromStamp);
  const to = parseDay(toStampValue);
  if (!from || !to) return 0;
  return Math.round((to - from) / 86400000);
}

export function eachDay(startStamp, endStamp) {
  const days = [];
  let cursor = startStamp;
  while (cursor <= endStamp) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return days;
}

export function taskSpan(task) {
  const start = task.startDate || todayStamp();
  const due = task.dueDate && task.dueDate >= start ? task.dueDate : addDays(start, 1);
  return { start, due };
}
