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
  ackUpdate: (id, body) => request(`/api/updates/${id}/ack`, { method: 'POST', body })
};
