async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getProblems: () => request('/problems'),
  getProblem: (slug) => request(`/problems/${encodeURIComponent(slug)}`),
  getSubmissions: () => request('/submissions'),
  getSubmission: (id) => request(`/submissions/${encodeURIComponent(id)}`),
  submitCode: ({ problemSlug, code }) =>
    request('/submit', {
      method: 'POST',
      body: JSON.stringify({ problemSlug, code }),
    }),
};

export function connectSubmissionStream(submissionId, handlers) {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${window.location.host}/ws?submissionId=${encodeURIComponent(submissionId)}`);

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      handlers.onMessage?.(msg);
    } catch {
      // Ignore malformed frames
    }
  };

  ws.onerror = () => handlers.onError?.('WebSocket connection error.');
  ws.onclose = () => handlers.onClose?.();

  return ws;
}