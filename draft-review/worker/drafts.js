import { json, fail, readJson } from './http.js'
import { ownDraft } from './jobs.js'
import { driveId } from '../public/shared/drive-link.js'

const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60]

export async function createDraft(request, env, user, jobId) {
  const { link, fps, durationSeconds } = await readJson(request)
  const file = driveId(link) || fail(400, 'not a drive link')
  if (!RATES.includes(fps)) fail(400, 'unsupported frame rate')
  if (!(Number.isFinite(durationSeconds) && durationSeconds > 0)) fail(400, 'duration required')
  if (!await env.DB.prepare('SELECT 1 FROM jobs WHERE id = ? AND owner_id = ?').bind(jobId, user.id).first()) fail(404, 'not found')
  const id = crypto.randomUUID()
  await env.DB.prepare(
    `INSERT INTO drafts (id, job_id, number, drive_id, fps, duration_seconds, created_at)
     SELECT ?1, ?2, COALESCE(MAX(number), 0) + 1, ?3, ?4, ?5, ?6 FROM drafts WHERE job_id = ?2`,
  ).bind(id, jobId, file, fps, durationSeconds, Date.now()).run()
  return json({ draftId: id }, 201)
}

// The file in Google Drive is the editor's own and is left alone.
export async function deleteDraft(request, env, user, id) {
  await ownDraft(env, user, id)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM comments WHERE draft_id = ? AND parent_id IS NOT NULL').bind(id),
    env.DB.prepare('DELETE FROM comments WHERE draft_id = ?').bind(id),
    env.DB.prepare('DELETE FROM drafts WHERE id = ?').bind(id),
  ])
  return json({ ok: true })
}
