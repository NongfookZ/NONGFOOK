import { fail } from './http.js'
import { ownDraft, sharedDraft } from './jobs.js'

// Returns { offset, length } for one "bytes=" range, or null if it cannot be served.
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!m || (!m[1] && !m[2])) return null
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  return start <= end && start < size ? { offset: start, length: end - start + 1 } : null
}

export async function video(request, env, token, draftId) {
  return serve(request, env, await sharedDraft(env, token, draftId))
}

// Works while the client link is closed too.
export async function ownerVideo(request, env, user, draftId) {
  const draft = await ownDraft(env, user, draftId)
  if (draft.status !== 'ready') fail(404, 'not found')
  return serve(request, env, draft)
}

async function serve(request, env, draft) {
  const head = await env.CLIPS.head(draft.r2_key) || fail(404, 'not found')
  const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store' }
  const wanted = request.headers.get('Range')
  if (!wanted) {
    const object = await env.CLIPS.get(draft.r2_key)
    return new Response(object.body, { headers: { ...headers, 'Content-Length': String(head.size) } })
  }
  const range = parseRange(wanted, head.size)
  if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${head.size}` } })
  const object = await env.CLIPS.get(draft.r2_key, { range })
  return new Response(object.body, {
    status: 206,
    headers: {
      ...headers,
      'Content-Length': String(range.length),
      'Content-Range': `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`,
    },
  })
}
