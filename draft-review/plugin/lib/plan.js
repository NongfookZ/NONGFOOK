const prefixFor = draftId => `dr:${draftId}:`
const same = (a, b) => ['color', 'name', 'note', 'customData'].every(k => (a?.[k] ?? '') === (b[k] ?? ''))

// One marker for all root comments on a frame, with their replies underneath.
function markerFor(roots, comments, draftId) {
  const lines = roots.flatMap(root => [
    roots.length > 1 ? `${root.author}: ${root.body}` : root.body,
    ...comments.filter(c => c.parentId === root.id).map(c => `↳ ${c.author}: ${c.body}`),
  ])
  return {
    color: roots.every(r => r.resolved) ? 'Green' : 'Red',
    name: [...new Set(roots.map(r => r.author))].join(', '),
    note: lines.join('\n'),
    duration: 1,
    customData: prefixFor(draftId) + roots.map(r => r.id).join(','),
  }
}

// What to delete and add so the timeline matches the comments. Markers that are
// not ours for this draft are left alone. Ours stay wherever they are now, since
// Resolve moves them with the picture on a ripple edit.
export function planMarkers(comments, existing, draftId, lengthFrames = Infinity) {
  const roots = comments.filter(c => !c.parentId)
    .sort((a, b) => a.frame - b.frame || a.createdAt - b.createdAt || a.id.localeCompare(b.id))
  const waiting = new Map(roots.map(r => [r.id, r]))
  const own = new Map()
  const placed = new Map() // timeline frame of an existing marker -> its comments
  const taken = new Set()
  for (const [key, marker] of Object.entries(existing)) {
    const frame = Number(key)
    const data = String(marker.customData || '')
    if (!data.startsWith(prefixFor(draftId))) {
      taken.add(frame)
      continue
    }
    own.set(frame, marker)
    const group = []
    for (const id of data.slice(prefixFor(draftId).length).split(',')) {
      if (!waiting.has(id)) continue
      group.push(waiting.get(id))
      waiting.delete(id)
    }
    if (group.length) {
      placed.set(frame, group)
      taken.add(frame)
    }
  }

  const fresh = new Map() // wanted frame -> comments with no marker yet
  for (const root of roots.filter(r => waiting.has(r.id))) {
    const home = [...placed.values()].find(group => group.some(r => r.frame === root.frame))
    if (home) {
      home.push(root)
      continue
    }
    const at = Math.min(root.frame, lengthFrames - 1)
    fresh.set(at, [...(fresh.get(at) || []), root])
  }

  const add = []
  const kept = new Set()
  const put = (frame, group) => {
    group.sort((a, b) => roots.indexOf(a) - roots.indexOf(b))
    const marker = markerFor(group, comments, draftId)
    if (same(own.get(frame), marker)) kept.add(frame)
    else add.push({ frame, ...marker })
  }
  for (const [frame, group] of placed) put(frame, group)
  for (const [wanted, group] of fresh) {
    let frame = wanted
    while (frame < lengthFrames && taken.has(frame)) frame++
    if (frame >= lengthFrames) for (frame = wanted - 1; taken.has(frame);) frame--
    taken.add(frame)
    put(frame, group)
  }
  return { remove: [...own.keys()].filter(f => !kept.has(f)), add }
}
