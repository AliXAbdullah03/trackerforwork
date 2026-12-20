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
