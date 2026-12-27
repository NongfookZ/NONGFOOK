import { json, fail, readJson } from './http.js'

const newShareToken = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')

export const draftJson = d => ({
  id: d.id, number: d.number, fps: d.fps, durationSeconds: d.duration_seconds, status: d.status,
})

const jobJson = (job, drafts) => ({
  id: job.id, title: job.title, shareToken: job.share_token,
  linkOpen: !!job.link_open, drafts: drafts.map(draftJson),
})

export async function listJobs(request, env) {
  const [jobs, drafts] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM jobs ORDER BY created_at DESC'),
    env.DB.prepare('SELECT * FROM drafts ORDER BY number DESC'),
  ])
  return json(jobs.results.map(j => jobJson(j, drafts.results.filter(d => d.job_id === j.id))))
}

export async function createJob(request, env) {
  const title = String((await readJson(request)).title || '').trim()
  if (!title || title.length > 200) fail(400, 'title required')
  const job = { id: crypto.randomUUID(), title, share_token: newShareToken(), link_open: 1 }
  await env.DB.prepare('INSERT INTO jobs (id, title, share_token, created_at) VALUES (?, ?, ?, ?)')
    .bind(job.id, title, job.share_token, Date.now()).run()
  return json(jobJson(job, []), 201)
}

export async function updateJob(request, env, id) {
  const { linkOpen } = await readJson(request)
  if (typeof linkOpen !== 'boolean') fail(400, 'linkOpen required')
  const { meta } = await env.DB.prepare('UPDATE jobs SET link_open = ? WHERE id = ?').bind(+linkOpen, id).run()
  if (!meta.changes) fail(404, 'not found')
  return json({ ok: true })
}

export async function openJob(env, token) {
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE share_token = ? AND link_open = 1').bind(token).first()
  return job || fail(404, 'not found')
}

// A ready draft that belongs to the job behind this share token.
export async function sharedDraft(env, token, draftId) {
  const job = await openJob(env, token)
  const draft = await env.DB.prepare("SELECT * FROM drafts WHERE id = ? AND job_id = ? AND status = 'ready'")
    .bind(draftId, job.id).first()
  return draft || fail(404, 'not found')
}

export async function clientPage(request, env, token) {
  const job = await openJob(env, token)
  const { results } = await env.DB.prepare("SELECT * FROM drafts WHERE job_id = ? AND status = 'ready' ORDER BY number DESC")
    .bind(job.id).all()
  return json({ title: job.title, drafts: results.map(draftJson) })
}
