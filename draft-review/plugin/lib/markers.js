// Resolve's JavaScript API reports markers one frame below where they are, while
// adding and deleting take the real frame. The gap is measured instead of assumed,
// with a marker that is added, read back and deleted, in case a version differs.
let gap = null

async function measure(timeline, length) {
  const used = Object.keys(await timeline.GetMarkers() || {}).map(Number)
  for (let frame = length - 1, tries = 0; frame >= 0 && tries < 20; frame--) {
    if (used.some(f => Math.abs(f - frame) <= 2)) continue
    tries++
    const customData = `dr:measure:${crypto.randomUUID()}`
    if (!await timeline.AddMarker(frame, 'Red', 'Draft Review', '', 1, customData)) continue
    const found = Object.entries(await timeline.GetMarkers() || {}).find(([, m]) => m.customData === customData)
    if (!await timeline.DeleteMarkerByCustomData(customData)) await timeline.DeleteMarkerAtFrame(frame)
    if (found) return frame - Number(found[0])
  }
  throw new Error('อ่านตำแหน่ง Marker ใน Resolve ไม่ได้')
}

// The timeline's markers by their real frame.
export async function readMarkers(timeline, length) {
  const markers = Object.entries(await timeline.GetMarkers() || {})
  if (!markers.length) return {}
  gap ??= await measure(timeline, length)
  return Object.fromEntries(markers.map(([frame, marker]) => [Number(frame) + gap, marker]))
}

export const forgetGap = () => { gap = null }
