const LOCAL = ['localhost', '127.0.0.1', '[::1]']

// Talks to the review server with the connection code. Rejects on any failure,
// so a broken connection is never mistaken for "no comments".
export function createApi({ baseUrl, token, fetch = globalThis.fetch }) {
  const base = new URL(baseUrl)
  if (base.protocol !== 'https:' && !LOCAL.includes(base.hostname)) throw new Error('ที่อยู่เซิร์ฟเวอร์ต้องขึ้นต้นด้วย https')

  async function call(method, path, body) {
    const res = await fetch(base.origin + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok || data === null) throw Object.assign(new Error(data?.error || `HTTP ${res.status}`), { status: res.status })
    return data
  }

  return {
    jobs: () => call('GET', '/api/jobs'),
    comments: draftId => call('GET', `/api/drafts/${draftId}/comments`),
    resolve: (id, resolved) => call('PATCH', `/api/comments/${id}`, { resolved }),
    reply: (draftId, parentId, body, author) => call('POST', `/api/drafts/${draftId}/comments`, { parentId, body, author }),
  }
}
