import { fail } from './http.js'
import { ownDraft, sharedDraft } from './jobs.js'

export async function video(request, env, token, draftId) {
  return stream(request, env, (await sharedDraft(env, token, draftId)).drive_id)
}

// Works while the client link is closed too.
export async function ownerVideo(request, env, user, draftId) {
  return stream(request, env, (await ownDraft(env, user, draftId)).drive_id)
}

// For checking a clip before it becomes a draft.
export const driveVideo = (request, env, user, id) => stream(request, env, id)

// The public download address needs no key. With GOOGLE_API_KEY set, the official
// API is used instead, in case Google turns the public address away.
function drive(env, id) {
  const file = encodeURIComponent(id)
  return env.GOOGLE_API_KEY
    ? [`https://www.googleapis.com/drive/v3/files/${file}?alt=media&supportsAllDrives=true`, { 'X-Goog-Api-Key': env.GOOGLE_API_KEY }]
    : [`https://drive.usercontent.google.com/download?id=${file}&export=download&confirm=t`, {}]
}

// Passes a clip on from Google Drive. The player needs ranges to jump to a frame,
// which Drive's own embedded player does not allow.
export async function stream(request, env, id) {
  const range = request.headers.get('Range')
  const [url, auth] = drive(env, id)
  const from = await fetch(url, { headers: { ...auth, ...(range && { Range: range }) } })
  // Google answers with a page, not a file, to ask for a sign-in or to say no.
  const page = from.ok && /^text\/html/.test(from.headers.get('Content-Type') || '')
  if (page || (!from.ok && from.status !== 416)) {
    console.error('drive', from.status, new URL(from.url || url).host)
    await from.body?.cancel()
    if (from.status === 404 || from.status === 401 || (from.url || '').startsWith('https://accounts.google.com/')) fail(404, 'drive file not shared')
    if (page || from.status === 403 || from.status === 429) fail(503, 'drive refused')
    fail(502, 'drive error')
  }
  const headers = {
    'Content-Type': 'video/mp4', // never what Drive says, so a shared web page cannot run here
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600', // Drive limits how often a file is read
  }
  for (const name of ['Content-Length', 'Content-Range']) {
    if (from.headers.has(name)) headers[name] = from.headers.get(name)
  }
  return new Response(from.status === 416 ? null : from.body, { status: from.status, headers })
}
