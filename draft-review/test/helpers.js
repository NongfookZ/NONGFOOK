import { vi } from 'vitest'
import { exports } from 'cloudflare:workers'

export const OWNER = { Cookie: 's=test-owner-session' }

export async function call(method, path, { body, headers = {} } = {}) {
  return exports.default.fetch(`https://review.test${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json', ...headers } : headers,
    body: body && JSON.stringify(body),
  })
}

export const owner = (method, path, body) => call(method, path, { body, headers: OWNER })

export async function newJob(title = 'โฆษณา A') {
  return (await owner('POST', '/api/jobs', { title })).json()
}

export const FILE = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345'

export async function newDraft(jobId, { fps = 25, durationSeconds = 100 } = {}) {
  const link = `https://drive.google.com/file/d/${FILE}/view?usp=sharing`
  return (await (await owner('POST', `/api/jobs/${jobId}/drafts`, { link, fps, durationSeconds })).json()).draftId
}

// Stands in for Google Drive, holding one 10-byte file. Returns the requests made.
export function fakeDrive(answer) {
  const seen = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, { headers }) => {
    seen.push({ url: String(url), headers })
    if (answer) return answer()
    const range = /^bytes=(\d+)-(\d*)$/.exec(headers.Range || '')
    if (!range) return new Response('0123456789', { headers: { 'Content-Length': '10', 'Content-Type': 'application/octet-stream' } })
    const start = Number(range[1]), end = Math.min(Number(range[2] || 9), 9)
    if (start > 9) return new Response('x', { status: 416, headers: { 'Content-Range': 'bytes */10' } })
    return new Response('0123456789'.slice(start, end + 1), { status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/10` } })
  })
  return seen
}
