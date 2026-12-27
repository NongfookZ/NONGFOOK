import { json, fail, HttpError } from './http.js'
import { whoIs } from './auth.js'
import {
  me, setup, login, logout, invite, checkInvite, join, listUsers, updateUser,
  connectStart, connectAllow, connectPoll, listPanels, removePanel,
} from './accounts.js'
import { listJobs, createJob, updateJob, clientPage } from './jobs.js'
import { createDraft, uploadPart, completeDraft, deleteDraft } from './uploads.js'
import { video, ownerVideo } from './video.js'
import { clientList, clientCreate, ownerList, ownerCreate, resolveComment, deleteComment } from './comments.js'

const ID = '([\\w-]+)'
// need: 'open' (anyone), 'user' (browser or panel), 'session' (browser only), 'admin'.
// Handlers get (request, env, user, ...ids); open ones get no user.
const route = (method, path, handler, need = 'user') =>
  ({ method, pattern: new RegExp(`^${path.replace(/:\w+/g, ID)}$`), handler, need })

// Static pages; the asset server serves "x.html" at "/x".
const page = name => (request, env) => env.ASSETS.fetch(new URL(`/${name}`, request.url))

const routes = [
  route('GET', '/', page('admin'), 'open'),
  route('GET', '/r/:token', page('review'), 'open'),
  route('POST', '/api/login', login, 'open'),
  route('GET', '/api/me', me, 'open'),
  route('POST', '/api/setup', setup, 'open'),
  route('POST', '/api/logout', logout, 'session'),
  route('POST', '/api/join/check', checkInvite, 'open'),
  route('POST', '/api/join', join, 'open'),
  route('POST', '/api/invites', invite, 'admin'),
  route('GET', '/api/users', listUsers, 'admin'),
  route('PATCH', '/api/users/:id', updateUser, 'admin'),
  route('POST', '/api/connect', connectStart, 'open'),
  route('POST', '/api/connect/poll', connectPoll, 'open'),
  route('POST', '/api/connect/allow', connectAllow, 'session'),
  route('GET', '/api/panels', listPanels, 'session'),
  route('DELETE', '/api/panels/:id', removePanel, 'session'),
  route('GET', '/api/jobs', listJobs),
  route('POST', '/api/jobs', createJob),
  route('PATCH', '/api/jobs/:id', updateJob),
  route('POST', '/api/jobs/:id/drafts', createDraft),
  route('PUT', '/api/drafts/:id/parts/:n', uploadPart),
  route('POST', '/api/drafts/:id/complete', completeDraft),
  route('DELETE', '/api/drafts/:id', deleteDraft),
  route('GET', '/api/drafts/:id/video', ownerVideo),
  route('GET', '/api/r/:token', clientPage, 'open'),
  route('GET', '/api/r/:token/drafts/:id/video', video, 'open'),
  route('GET', '/api/r/:token/drafts/:id/comments', clientList, 'open'),
  route('POST', '/api/r/:token/drafts/:id/comments', clientCreate, 'open'),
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
        if (r.need === 'open') return await r.handler(request, env, ...match.slice(1))
        const user = await whoIs(request, env) || fail(401, 'not logged in')
        if (r.need !== 'user' && user.kind !== 'session') fail(403, 'not allowed')
        if (r.need === 'admin' && !user.isAdmin) fail(403, 'not allowed')
        return await r.handler(request, env, user, ...match.slice(1))
      }
      return fail(404, 'not found')
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status)
      console.error(error)
      return json({ error: 'server error' }, 500)
    }
  },
}
