import { json, fail, readJson } from './http.js'

export const PART_SIZE = 50 * 1024 * 1024
const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60]

const findDraft = async (env, id) =>
  await env.DB.prepare('SELECT * FROM drafts WHERE id = ?').bind(id).first() || fail(404, 'not found')

const upload = (env, draft) => env.CLIPS.resumeMultipartUpload(draft.r2_key, draft.upload_id)

export async function createDraft(request, env, jobId) {
  const { fps, durationSeconds } = await readJson(request)
  if (!RATES.includes(fps)) fail(400, 'unsupported frame rate')
  if (!(Number.isFinite(durationSeconds) && durationSeconds > 0)) fail(400, 'duration required')
  if (!await env.DB.prepare('SELECT 1 FROM jobs WHERE id = ?').bind(jobId).first()) fail(404, 'not found')
  const id = crypto.randomUUID()
  const key = `${jobId}/${id}.mp4`
  const { uploadId } = await env.CLIPS.createMultipartUpload(key, { httpMetadata: { contentType: 'video/mp4' } })
  await env.DB.prepare(
    `INSERT INTO drafts (id, job_id, number, r2_key, upload_id, fps, duration_seconds, status, created_at)
     SELECT ?1, ?2, COALESCE(MAX(number), 0) + 1, ?3, ?4, ?5, ?6, 'uploading', ?7 FROM drafts WHERE job_id = ?2`,
  ).bind(id, jobId, key, uploadId, fps, durationSeconds, Date.now()).run()
  return json({ draftId: id, partSize: PART_SIZE }, 201)
}

export async function uploadPart(request, env, id, number) {
  const draft = await findDraft(env, id)
  if (draft.status !== 'uploading') fail(409, 'already uploaded')
  // Buffered because R2 needs a known length; parts are at most PART_SIZE.
  const part = await upload(env, draft).uploadPart(Number(number), await request.arrayBuffer())
  return json({ partNumber: part.partNumber, etag: part.etag })
}

export async function completeDraft(request, env, id) {
  const draft = await findDraft(env, id)
  const { parts } = await readJson(request)
  if (draft.status === 'ready') return json({ ok: true }) // the first reply was lost
  if (!Array.isArray(parts) || !parts.length) fail(400, 'parts required')
  try {
    await upload(env, draft).complete(parts)
  } catch (error) {
    // R2 may have finished earlier without the database hearing of it.
    if (!await env.CLIPS.head(draft.r2_key)) throw error
  }
  await env.DB.prepare("UPDATE drafts SET status = 'ready', upload_id = NULL WHERE id = ?").bind(id).run()
  return json({ ok: true })
}

export async function deleteDraft(request, env, id) {
  const draft = await findDraft(env, id)
  if (draft.status === 'uploading') await upload(env, draft).abort().catch(() => {})
  await env.CLIPS.delete(draft.r2_key)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM comments WHERE draft_id = ? AND parent_id IS NOT NULL').bind(id),
    env.DB.prepare('DELETE FROM comments WHERE draft_id = ?').bind(id),
    env.DB.prepare('DELETE FROM drafts WHERE id = ?').bind(id),
  ])
  return json({ ok: true })
}
