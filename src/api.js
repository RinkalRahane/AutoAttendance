const API_BASE = import.meta.env.VITE_API_BASE || '/api';

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(options.headers || {}),
      },
      ...options,
    });
  } catch (networkErr) {
    // Distinguish whether the FastAPI backend itself is unreachable vs mid-request drop
    if (path !== '/health') {
      try {
        const healthRes = await fetch(`${API_BASE}/health`);
        if (healthRes.ok) {
          throw new Error(
            `Backend connection was interrupted while communicating with the portal (${networkErr.message}). Check the Playwright browser and retry.`
          );
        }
      } catch (healthErr) {
        if (healthErr.message.includes('Backend connection was interrupted')) {
          throw healthErr;
        }
      }
    }
    throw new Error(
      `Backend API is unreachable at ${API_BASE} (${networkErr.message}). Ensure the FastAPI server is running on http://127.0.0.1:8000.`
    );
  }

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }

  if (!res.ok) {
    const msg =
      data?.detail ||
      data?.message ||
      (res.status === 502
        ? 'Backend API server (127.0.0.1:8000) is not running or refused the connection.'
        : `Request failed (HTTP ${res.status})`);
    throw new Error(msg);
  }
  return data;
}

export const api = {
  getHealth: () => request('/health'),

  // Student data sources (RAR reference & live portal sync)
  listRosters: () => request('/rosters'),
  getRoster: (rosterId) => request(`/rosters/${rosterId}`),

  // Attendance processing & sessions
  prepareAttendance: (payload) =>
    request('/attendance/prepare', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSessionEntries: (sessionId, updates) =>
    request(`/attendance/sessions/${sessionId}/entries`, {
      method: 'PATCH',
      body: JSON.stringify({ updates }),
    }),
  resolveAmbiguity: (sessionId, token, selectedStudentIds) =>
    request(`/attendance/sessions/${sessionId}/resolve-ambiguity`, {
      method: 'POST',
      body: JSON.stringify({ token, selected_student_ids: selectedStudentIds }),
    }),
  getSession: (sessionId) => request(`/attendance/sessions/${sessionId}`),
  listHistory: () => request('/history'),

  // OCR attendance sheet import
  extractOcrSheet: (file, { rosterId, matchMode, retainFile }) => {
    const form = new FormData();
    form.append('file', file);
    if (rosterId) form.append('roster_id', String(rosterId));
    form.append('match_mode', matchMode || 'auto');
    form.append('retain_file', retainFile ? 'true' : 'false');
    return request('/ocr/extract', { method: 'POST', body: form });
  },
  validateOcrRows: (payload) =>
    request('/ocr/validate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Browser / Portal automation
  getPortalStatus: () => request('/portal/status'),
  openPortal: (url) =>
    request('/portal/open', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  inspectPortal: () => request('/portal/inspect', { method: 'POST' }),
  syncRosterFromPortal: (label) =>
    request('/portal/sync-roster', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),
  closePortal: () => request('/portal/close', { method: 'POST' }),

  // Review & confirmed submission
  compareWithPortal: (sessionId) =>
    request(`/portal/compare/${sessionId}`, { method: 'POST' }),
  applyToPortalOnly: (sessionId) =>
    request(`/portal/apply/${sessionId}`, { method: 'POST' }),
  submitToPortal: (sessionId, confirmed) =>
    request(`/portal/submit/${sessionId}`, {
      method: 'POST',
      body: JSON.stringify({ confirmed }),
    }),
};
