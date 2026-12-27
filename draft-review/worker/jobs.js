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

export async function listJobs(request, env, user) {
  const [jobs, drafts, counts] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM jobs WHERE owner_id = ? ORDER BY created_at DESC').bind(user.id),
    env.DB.prepare('SELECT d.* FROM drafts d JOIN jobs j ON j.id = d.job_id WHERE j.owner_id = ? ORDER BY d.number DESC').bind(user.id),
    env.DB.prepare(
      `SELECT c.draft_id, COUNT(*) AS n, SUM(c.resolved = 0) AS open
       FROM comments c JOIN drafts d ON d.id = c.draft_id JOIN jobs j ON j.id = d.job_id
       WHERE c.parent_id IS NULL AND j.owner_id = ? GROUP BY c.draft_id`,
    ).bind(user.id),
  ])
  const byDraft = new Map(counts.results.map(c => [c.draft_id, c]))
  return json(jobs.results.map(j => {
    const job = jobJson(j, drafts.results.filter(d => d.job_id === j.id))
    for (const d of job.drafts) {
      d.commentCount = byDraft.get(d.id)?.n ?? 0
      d.openCount = byDraft.get(d.id)?.open ?? 0
    }
    return job
  }))
}

export async function createJob(request, env, user) {
  const title = String((await readJson(request)).title || '').trim()
  if (!title || title.length > 200) fail(400, 'title required')
  const job = { id: crypto.randomUUID(), title, share_token: newShareToken(), link_open: 1 }
  await env.DB.prepare('INSERT INTO jobs (id, title, share_token, created_at, owner_id) VALUES (?, ?, ?, ?, ?)')
    .bind(job.id, title, job.share_token, Date.now(), user.id).run()
  return json(jobJson(job, []), 201)
}

export async function updateJob(request, env, user, id) {
  const { linkOpen } = await readJson(request)
  if (typeof linkOpen !== 'boolean') fail(400, 'linkOpen required')
  const { meta } = await env.DB.prepare('UPDATE jobs SET link_open = ? WHERE id = ? AND owner_id = ?').bind(+linkOpen, id, user.id).run()
  if (!meta.changes) fail(404, 'not found')
  return json({ ok: true })
}

// A draft in one of this person's own jobs.
export async function ownDraft(env, user, id) {
  return await env.DB.prepare('SELECT d.* FROM drafts d JOIN jobs j ON j.id = d.job_id WHERE d.id = ? AND j.owner_id = ?')
    .bind(id, user.id).first() || fail(404, 'not found')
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
