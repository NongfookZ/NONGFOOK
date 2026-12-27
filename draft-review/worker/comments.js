import { json, fail, readJson } from './http.js'
import { ownDraft, sharedDraft } from './jobs.js'

const commentJson = c => ({
  id: c.id, parentId: c.parent_id, frame: c.frame, author: c.author,
  body: c.body, resolved: !!c.resolved, createdAt: c.created_at,
})

const text = (value, max, name) => {
  const clean = typeof value === 'string' ? value.trim() : ''
  if (!clean || clean.length > max) fail(400, `${name} must be 1-${max} characters`)
  return clean
}

async function list(env, draftId) {
  const { results } = await env.DB.prepare('SELECT * FROM comments WHERE draft_id = ? ORDER BY frame, created_at')
    .bind(draftId).all()
  return json(results.map(commentJson))
}

async function insert(env, draft, { parentId = null, frame, author, body }) {
  const end = Math.round(draft.duration_seconds * draft.fps)
  // A player that has run to the end reports the frame after the last one.
  if (frame === end) frame = end - 1
  if (!Number.isInteger(frame) || frame < 0 || frame >= end) {
    fail(400, 'frame outside the clip')
  }
  const row = {
    id: crypto.randomUUID(), draft_id: draft.id, parent_id: parentId, frame,
    author: text(author, 80, 'author'), body: text(body, 2000, 'body'), resolved: 0, created_at: Date.now(),
  }
  await env.DB.prepare(
    'INSERT INTO comments (id, draft_id, parent_id, frame, author, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).bind(row.id, row.draft_id, row.parent_id, row.frame, row.author, row.body, row.created_at).run()
  return json(commentJson(row), 201)
}

const OWN = 'draft_id IN (SELECT d.id FROM drafts d JOIN jobs j ON j.id = d.job_id WHERE j.owner_id = ?)'

export async function clientList(request, env, token, draftId) {
  return list(env, (await sharedDraft(env, token, draftId)).id)
}

export async function clientCreate(request, env, token, draftId) {
  const draft = await sharedDraft(env, token, draftId)
  const { frame, author, body } = await readJson(request) // parentId is owner-only
  return insert(env, draft, { frame, author, body })
}

export async function ownerList(request, env, user, draftId) {
  return list(env, (await ownDraft(env, user, draftId)).id)
}

export async function ownerCreate(request, env, user, draftId) {
  const draft = await ownDraft(env, user, draftId)
  const { parentId = null, frame, author, body } = await readJson(request)
  if (parentId === null) return insert(env, draft, { frame, author, body })
  const parent = await env.DB.prepare('SELECT * FROM comments WHERE id = ? AND draft_id = ? AND parent_id IS NULL')
    .bind(String(parentId), draft.id).first() || fail(400, 'unknown parent')
  return insert(env, draft, { parentId: parent.id, frame: parent.frame, author, body })
}

export async function resolveComment(request, env, user, id) {
  const { resolved } = await readJson(request)
  if (typeof resolved !== 'boolean') fail(400, 'resolved required')
  const { meta } = await env.DB.prepare(`UPDATE comments SET resolved = ? WHERE id = ? AND ${OWN}`).bind(+resolved, id, user.id).run()
  if (!meta.changes) fail(404, 'not found')
  return json({ ok: true })
}

export async function deleteComment(request, env, user, id) {
  await env.DB.prepare(`SELECT 1 FROM comments WHERE id = ? AND ${OWN}`).bind(id, user.id).first() || fail(404, 'not found')
  await env.DB.batch([
    env.DB.prepare('DELETE FROM comments WHERE parent_id = ?').bind(id),
    env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(id),
  ])
  return json({ ok: true })
}
