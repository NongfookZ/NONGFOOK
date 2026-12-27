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
// not ours for this draft are left alone.
export function planMarkers(comments, existing, draftId, lengthFrames = Infinity) {
  const own = new Map()
  const taken = new Set()
  for (const [frame, marker] of Object.entries(existing)) {
    if (String(marker.customData || '').startsWith(prefixFor(draftId))) own.set(Number(frame), marker)
    else taken.add(Number(frame))
  }

  const groups = new Map()
  const roots = comments.filter(c => !c.parentId)
    .sort((a, b) => a.frame - b.frame || a.createdAt - b.createdAt || a.id.localeCompare(b.id))
  for (const root of roots) {
    const at = Math.min(root.frame, lengthFrames - 1)
    groups.set(at, [...(groups.get(at) || []), root])
  }

  const add = []
  const kept = new Set()
  for (const [wanted, group] of groups) {
    let frame = wanted
    while (frame < lengthFrames && taken.has(frame)) frame++
    if (frame >= lengthFrames) for (frame = wanted - 1; taken.has(frame);) frame--
    taken.add(frame)
    const marker = markerFor(group, comments, draftId)
    if (same(own.get(frame), marker)) kept.add(frame)
    else add.push({ frame, ...marker })
  }
  return { remove: [...own.keys()].filter(f => !kept.has(f)), add }
}
