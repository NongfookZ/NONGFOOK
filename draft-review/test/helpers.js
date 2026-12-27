import { exports } from 'cloudflare:workers'

export const OWNER = { Authorization: 'Bearer test-panel-token' }

export async function call(method, path, { body, headers = {} } = {}) {
  const raw = body instanceof Uint8Array
  return exports.default.fetch(`https://review.test${path}`, {
    method,
    headers: body && !raw ? { 'Content-Type': 'application/json', ...headers } : headers,
    body: body && !raw ? JSON.stringify(body) : body,
  })
}

export const owner = (method, path, body) => call(method, path, { body, headers: OWNER })

export async function newJob(title = 'โฆษณา A') {
  return (await owner('POST', '/api/jobs', { title })).json()
}

export async function newDraft(jobId, { fps = 25, durationSeconds = 100, finish = true } = {}) {
  const { draftId } = await (await owner('POST', `/api/jobs/${jobId}/drafts`, { fps, durationSeconds })).json()
  if (finish) {
    const part = await (await call('PUT', `/api/drafts/${draftId}/parts/1`, {
      body: new TextEncoder().encode('0123456789'), headers: OWNER,
    })).json()
    await owner('POST', `/api/drafts/${draftId}/complete`, { parts: [part] })
  }
  return draftId
}
