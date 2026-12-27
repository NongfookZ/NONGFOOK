import { planMarkers } from './plan.js'

// `timeline` gives and takes markers by their real frame (see markers.js).
export async function syncOnce({ fetchComments, timeline, getCurrentTimelineId, boundTimelineId, draftId, lengthFrames }) {
  const result = (status, added = 0, removed = 0, failed = 0) => ({ status, added, removed, failed })
  let comments
  try {
    comments = await fetchComments()
  } catch {
    return result('offline') // never treat a failed fetch as "no comments"
  }
  const stillThere = async () => await getCurrentTimelineId() === boundTimelineId
  if (!await stillThere()) return result('wrong-timeline')
  const { remove, add } = planMarkers(comments, await timeline.GetMarkers() || {}, draftId, lengthFrames)
  let added = 0
  let removed = 0
  let failed = 0
  for (const frame of remove) {
    if (!await stillThere()) return result('wrong-timeline', added, removed, failed)
    if (await timeline.DeleteMarkerAtFrame(frame)) removed++
    else failed++
  }
  // A marker that would not go must not get a second one beside it.
  if (failed) return result('ok', added, removed, failed)
  for (const m of add) {
    if (!await stillThere()) return result('wrong-timeline', added, removed, failed)
    if (await timeline.AddMarker(m.frame, m.color, m.name, m.note, m.duration, m.customData)) added++
    else failed++
  }
  return result('ok', added, removed, failed)
}

// Thai warning when the clip and the timeline cannot be the same cut.
export function checkMatch(draft, { startFrame, endFrame, fps }) {
  if (Math.abs(draft.fps - fps) > 0.01) {
    return `เฟรมเรตไม่ตรงกัน: คลิป ${draft.fps} fps แต่ไทม์ไลน์ ${fps} fps ตำแหน่ง Marker จะผิด`
  }
  if (Math.abs(Math.round(draft.durationSeconds * draft.fps) - (endFrame - startFrame)) > 2) {
    return 'ความยาวคลิปกับไทม์ไลน์ไม่เท่ากัน ตำแหน่ง Marker อาจผิด'
  }
  return null
}
