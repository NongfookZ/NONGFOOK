import { frameToTimecode } from './frames.js'
import { readMarkers } from './markers.js'
import { syncOnce, checkMatch } from './sync.js'

const marksOf = (markers, draftId) => Object.entries(markers || {})
  .filter(([, m]) => String(m.customData || '').startsWith(`dr:${draftId}:`))
  .map(([frame, m]) => ({ frame: Number(frame), ids: m.customData.slice(`dr:${draftId}:`.length).split(',') }))

// Everything the panel does, without Electron. `resolve` may answer directly or
// with promises; both are awaited.
export function createPanel({ resolve, api }) {
  let chosen = null // { job, draft }
  let boundId = null // timeline being synced; null while stopped
  let comments = []
  let status = null
  let failed = 0
  let warning = null

  // One action at a time, so two of them never write markers together.
  let queue = Promise.resolve()
  const inTurn = work => {
    const next = queue.then(work)
    queue = next.catch(() => {})
    return next
  }

  async function current() {
    const manager = await resolve.GetProjectManager()
    const project = await manager?.GetCurrentProject()
    const timeline = await project?.GetCurrentTimeline()
    if (!timeline) return null
    return {
      timeline,
      id: await timeline.GetUniqueId(),
      name: await timeline.GetName(),
      startFrame: await timeline.GetStartFrame(),
      endFrame: await timeline.GetEndFrame(),
      fps: Number(await timeline.GetSetting('timelineFrameRate')),
      dropFrame: String(await timeline.GetSetting('timelineDropFrameTimecode')) === '1',
    }
  }

  const markersOf = open => readMarkers(open.timeline, open.endFrame - open.startFrame)
  const timecode = (open, offset) => frameToTimecode(open.startFrame + offset, open.fps, open.dropFrame)

  // Where each comment sits now: on its marker if it has one, else its clip frame.
  async function places(open) {
    const at = new Map()
    for (const mark of marksOf(await markersOf(open), chosen.draft.id)) {
      for (const id of mark.ids) at.set(id, mark.frame)
    }
    return comment => at.get(comment.parentId || comment.id) ?? comment.frame
  }

  async function state() {
    const open = await current()
    const place = open && chosen ? await places(open) : null
    return {
      syncing: boundId !== null,
      status, failed, warning,
      timelineName: open?.name ?? null,
      comments: comments.map(c => ({
        id: c.id, parentId: c.parentId, author: c.author, body: c.body, resolved: c.resolved,
        time: place ? timecode(open, place(c)) : '',
      })),
    }
  }

  async function sync() {
    if (boundId === null) return
    const open = await current()
    if (open?.id !== boundId) {
      status = 'wrong-timeline'
      return
    }
    warning = checkMatch(chosen.draft, open)
    let signedOut = false
    const result = await syncOnce({
      fetchComments: async () => {
        try {
          return (comments = await api.comments(chosen.draft.id))
        } catch (error) {
          signedOut = error.status === 401
          throw error
        }
      },
      timeline: {
        GetMarkers: () => markersOf(open),
        AddMarker: (...marker) => open.timeline.AddMarker(...marker),
        DeleteMarkerAtFrame: frame => open.timeline.DeleteMarkerAtFrame(frame),
      },
      getCurrentTimelineId: async () => (await current())?.id,
      boundTimelineId: boundId,
      draftId: chosen.draft.id,
      lengthFrames: open.endFrame - open.startFrame,
    })
    status = signedOut ? 'signed-out' : result.status
    failed = result.failed
  }

  const need = () => {
    if (!chosen) throw new Error('เลือกงานและ draft ก่อน')
    return chosen
  }

  return {
    jobs: () => api.jobs(),

    select: (jobId, draftId) => inTurn(async () => {
      boundId = null
      chosen = null
      comments = []
      status = null
      failed = 0
      warning = null
      const job = (await api.jobs()).find(j => j.id === jobId)
      const draft = job?.drafts.find(d => d.id === draftId)
      if (!draft) throw new Error('ไม่พบ draft นี้แล้ว')
      comments = await api.comments(draftId)
      chosen = { job, draft }
      const open = await current()
      warning = open && checkMatch(draft, open)
      return state()
    }),

    // A mismatch warning has to be confirmed before anything is written.
    start: confirmed => inTurn(async () => {
      const { draft } = need()
      const open = await current()
      if (!open) throw new Error('เปิดไทม์ไลน์ใน Resolve ก่อน')
      warning = checkMatch(draft, open)
      if (warning && !confirmed) return state()
      boundId = open.id
      await sync()
      return state()
    }),

    tick: () => inTurn(async () => {
      await sync()
      return state()
    }),

    stop: () => {
      boundId = null
      status = null
      return inTurn(state)
    },

    seek: id => inTurn(async () => {
      need()
      const open = await current()
      const comment = comments.find(c => c.id === id)
      if (!open || !comment || (boundId !== null && open.id !== boundId)) return state()
      await open.timeline.SetCurrentTimecode(timecode(open, (await places(open))(comment)))
      return state()
    }),

    setResolved: (id, resolved) => inTurn(async () => {
      need()
      await api.resolve(id, resolved)
      comments = await api.comments(chosen.draft.id)
      await sync()
      return state()
    }),

    reply: (parentId, body, author) => inTurn(async () => {
      const { draft } = need()
      await api.reply(draft.id, parentId, body, author)
      comments = await api.comments(draft.id)
      await sync()
      return state()
    }),

    removeMarkers: () => inTurn(async () => {
      const { draft } = need()
      boundId = null
      status = null
      const open = await current()
      if (open) {
        for (const mark of marksOf(await markersOf(open), draft.id)) {
          await open.timeline.DeleteMarkerAtFrame(mark.frame)
        }
      }
      return state()
    }),

    link: baseUrl => `${new URL(baseUrl).origin}/r/${need().job.shareToken}`,
  }
}
