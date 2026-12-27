import { json, fail, HttpError } from './http.js'
import { login, requireOwner, panelToken } from './auth.js'
import { listJobs, createJob, updateJob, clientPage } from './jobs.js'
import { createDraft, uploadPart, completeDraft, deleteDraft } from './uploads.js'
import { video } from './video.js'
import { clientList, clientCreate, ownerList, ownerCreate, resolveComment, deleteComment } from './comments.js'

const ID = '([\\w-]+)'
const route = (method, path, handler, open = false) =>
  ({ method, pattern: new RegExp(`^${path.replace(/:\w+/g, ID)}$`), handler, open })

// Static pages; the asset server serves "x.html" at "/x".
const page = name => (request, env) => env.ASSETS.fetch(new URL(`/${name}`, request.url))

const routes = [
  route('GET', '/', page('admin'), true),
  route('GET', '/r/:token', page('review'), true),
  route('POST', '/api/login', login, true),
  route('GET', '/api/panel-token', panelToken, true), // checks the cookie itself
  route('GET', '/api/jobs', listJobs),
  route('POST', '/api/jobs', createJob),
  route('PATCH', '/api/jobs/:id', updateJob),
  route('POST', '/api/jobs/:id/drafts', createDraft),
  route('PUT', '/api/drafts/:id/parts/:n', uploadPart),
  route('POST', '/api/drafts/:id/complete', completeDraft),
  route('DELETE', '/api/drafts/:id', deleteDraft),
  route('GET', '/api/r/:token', clientPage, true),
  route('GET', '/api/r/:token/drafts/:id/video', video, true),
  route('GET', '/api/r/:token/drafts/:id/comments', clientList, true),
  route('POST', '/api/r/:token/drafts/:id/comments', clientCreate, true),
  route('GET', '/api/drafts/:id/comments', ownerList),
  route('POST', '/api/drafts/:id/comments', ownerCreate),
  route('PATCH', '/api/comments/:id', resolveComment),
  route('DELETE', '/api/comments/:id', deleteComment),
]

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    try {
      for (const r of routes) {
        const match = request.method === r.method && r.pattern.exec(pathname)
        if (!match) continue
        if (!r.open) await requireOwner(request, env)
        return await r.handler(request, env, ...match.slice(1))
      }
      return fail(404, 'not found')
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status)
      console.error(error)
      return json({ error: 'server error' }, 500)
    }
  },
}
