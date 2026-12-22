async function request(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('The tracker API is unavailable. Start the server, then sign in again.');
    }
  }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export const api = {
  meta: () => request('/api/meta'),
  me: () => request('/api/me'),
  login: (body) => request('/api/login', { method: 'POST', body }),
  logout: () => request('/api/logout', { method: 'POST' }),
  password: (body) => request('/api/password', { method: 'POST', body }),
  profile: (body) => request('/api/profile', { method: 'PATCH', body }),
  sendChat: (body) => request('/api/chat', { method: 'POST', body }),
  readChat: () => request('/api/chat/read', { method: 'POST' }),
  bootstrap: () => request('/api/bootstrap'),
  createTask: (body) => request('/api/tasks', { method: 'POST', body }),
  updateTask: (id, body) => request(`/api/tasks/${id}`, { method: 'PATCH', body }),
  deleteTask: (id) => request(`/api/tasks/${id}`, { method: 'DELETE' }),
  addNote: (id, body) => request(`/api/tasks/${id}/notes`, { method: 'POST', body }),
  startTimer: (id) => request(`/api/tasks/${id}/timer/start`, { method: 'POST' }),
  stopTimer: (body) => request('/api/timer/stop', { method: 'POST', body }),
  finishTask: (id, body) => request(`/api/tasks/${id}/finish`, { method: 'POST', body }),
  addTime: (id, body) => request(`/api/tasks/${id}/time`, { method: 'POST', body }),
  deleteSession: (id) => request(`/api/sessions/${id}`, { method: 'DELETE' }),
  createProject: (body) => request('/api/projects', { method: 'POST', body }),
  updateProject: (id, body) => request(`/api/projects/${id}`, { method: 'PATCH', body }),
  addProjectModule: (id, body) => request(`/api/projects/${id}/modules`, { method: 'POST', body }),
  updateProjectModule: (id, moduleId, body) => request(`/api/projects/${id}/modules/${encodeURIComponent(moduleId)}`, { method: 'PATCH', body }),
  deleteProjectModule: (id, moduleId) => request(`/api/projects/${id}/modules/${encodeURIComponent(moduleId)}`, { method: 'DELETE' }),
  deleteProject: (id) => request(`/api/projects/${id}`, { method: 'DELETE' }),
  createUpdate: (body) => request('/api/updates', { method: 'POST', body }),
  patchUpdate: (id, body) => request(`/api/updates/${id}`, { method: 'PATCH', body }),
  ackUpdate: (id, body) => request(`/api/updates/${id}/ack`, { method: 'POST', body }),
  createNote: (body) => request('/api/workspace/notes', { method: 'POST', body }),
  updateNote: (id, body) => request(`/api/workspace/notes/${id}`, { method: 'PATCH', body }),
  deleteNote: (id) => request(`/api/workspace/notes/${id}`, { method: 'DELETE' }),
  deleteNotes: (ids) => request('/api/workspace/notes/bulk-delete', { method: 'POST', body: { ids } }),
  createReminder: (body) => request('/api/workspace/reminders', { method: 'POST', body }),
  updateReminder: (id, body) => request(`/api/workspace/reminders/${id}`, { method: 'PATCH', body }),
  snoozeReminder: (id, body) => request(`/api/workspace/reminders/${id}/snooze`, { method: 'POST', body }),
  deleteReminder: (id) => request(`/api/workspace/reminders/${id}`, { method: 'DELETE' }),
  deleteReminders: (ids) => request('/api/workspace/reminders/bulk-delete', { method: 'POST', body: { ids } }),
  startFocus: (body) => request('/api/workspace/focus/start', { method: 'POST', body }),
  stopFocus: (body) => request('/api/workspace/focus/stop', { method: 'POST', body }),
  deleteFocus: (id) => request(`/api/workspace/focus/${id}`, { method: 'DELETE' }),
  deleteFocusSessions: (ids) => request('/api/workspace/focus/bulk-delete', { method: 'POST', body: { ids } }),
  savePlan: (date, body) => request(`/api/workspace/plans/${date}`, { method: 'PUT', body }),
  deletePlanItems: (date, ids) => request(`/api/workspace/plans/${date}/items/delete`, { method: 'POST', body: { ids } }),
  dailyHours: () => request('/api/daily-hours'),
  dailyCards: (hour) => request(hour == null ? '/api/daily-cards' : `/api/daily-cards?hour=${hour}`),
  dailyStudy: (hour) => request(hour == null ? '/api/daily-cards/study' : `/api/daily-cards/study?hour=${hour}`)
};
