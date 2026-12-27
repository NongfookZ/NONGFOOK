const $ = id => document.getElementById(id)
const POLL = 15000
const STATUS = {
  ok: 'ซิงก์อยู่',
  offline: 'ต่อเซิร์ฟเวอร์ไม่ได้ Marker เดิมยังอยู่ครบ กำลังลองใหม่',
  'signed-out': 'แผงนี้ถูกยกเลิกการเชื่อมต่อแล้ว กดตั้งค่าเพื่อเชื่อมต่อใหม่',
  'wrong-timeline': 'หยุดพัก: เปิดไทม์ไลน์อื่นอยู่',
}
let jobs = []
let state = { syncing: false, comments: [] }
let active = null // the comment whose reply box is open

const el = (tag, className, text) => {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

async function run(work) {
  try {
    $('error').textContent = ''
    await work()
  } catch (error) {
    $('error').textContent = error.message
  }
}

async function act(name, ...args) {
  state = await window.panel(name, ...args)
  draw()
}

const initial = name =>
  [...name.replace(/^คุณ/, '')].find(ch => /[\p{L}\p{N}]/u.test(ch) && !/[เแโใไ]/.test(ch)) || '?'

// Clicking a comment moves the playhead there and opens its reply box.
function commentItem(c, replies) {
  const item = el('li', [c.resolved && 'done', c.id === active && 'active'].filter(Boolean).join(' '))
  item.dataset.initial = initial(c.author)
  item.onclick = event => {
    if (event.target.closest('input, label')) return
    active = c.id
    run(() => act('seek', c.id))
  }
  const head = el('div', 'head')
  const tick = el('input', '')
  tick.type = 'checkbox'
  tick.checked = c.resolved
  tick.onchange = () => run(() => act('setResolved', c.id, tick.checked))
  const label = el('label', '')
  label.append(tick, 'แก้แล้ว')
  head.append(el('span', 'time', c.time), el('strong', '', c.author), label)
  const answer = el('input', '')
  answer.placeholder = 'ตอบกลับ แล้วกด Enter'
  answer.dataset.id = c.id
  answer.onkeydown = e => {
    if (e.key !== 'Enter' || e.isComposing || !answer.value.trim() || answer.disabled) return
    answer.disabled = true
    run(async () => {
      try {
        const sent = answer.value
        await window.panel('reply', c.id, sent)
        answer.value = ''
        await act('tick')
      } finally {
        answer.disabled = false
      }
    })
  }
  item.append(head, el('div', 'body', c.body),
    ...replies.map(r => el('div', 'body answer', `↳ ${r.author}: ${r.body}`)), answer)
  return item
}

function draw() {
  $('toggle').textContent = state.syncing ? 'หยุดซิงก์' : 'เริ่มซิงก์'
  $('toggle').disabled = $('copy').disabled = $('remove').disabled = !$('draft').value
  $('warning').hidden = !state.warning
  $('warning').textContent = state.warning || ''
  $('status').className = state.syncing && state.status === 'ok' ? 'live' : ''
  $('status').textContent = [
    state.timelineName ? `ไทม์ไลน์: ${state.timelineName}` : $('draft').value ? 'ยังไม่ได้เปิดไทม์ไลน์' : '',
    state.syncing ? STATUS[state.status] : '',
    state.failed ? `ใส่ Marker ไม่ได้ ${state.failed} อัน` : '',
  ].filter(Boolean).join(' · ')

  // Keep what is being typed when the list is redrawn by the timer.
  const typed = new Map([...$('comments').querySelectorAll('input[data-id]')].map(i => [i.dataset.id, i.value]))
  const focused = document.activeElement?.dataset?.id
  const roots = state.comments.filter(c => !c.parentId)
  $('comments').replaceChildren(...roots.map(c => commentItem(c, state.comments.filter(r => r.parentId === c.id))))
  if (!roots.length) $('comments').append(el('li', 'empty', $('draft').value ? 'ยังไม่มีคอมเมนต์' : 'เลือกงานและ draft เพื่อดูคอมเมนต์'))
  for (const input of $('comments').querySelectorAll('input[data-id]')) {
    input.value = typed.get(input.dataset.id) || ''
    if (input.dataset.id === focused) input.focus()
  }
}

const fill = (select, placeholder, items) => select.replaceChildren(
  new Option(placeholder, ''), ...items.map(([value, label]) => new Option(label, value)))

async function loadJobs() {
  jobs = await window.panel('jobs')
  fill($('job'), 'เลือกงาน', jobs.map(j => [j.id, j.title]))
  fill($('draft'), 'เลือก draft', [])
  state = { syncing: false, comments: [] }
  draw()
}

function show(view) {
  for (const id of ['setup', 'waiting', 'main']) $(id).hidden = id !== view
  if (view === 'main') $('back').hidden = false // connected, so settings can be left again
}

$('setup').onsubmit = e => {
  e.preventDefault()
  run(async () => {
    $('code').textContent = await window.panel('beginConnect', $('baseUrl').value.trim())
    show('waiting')
    try {
      if (!await window.panel('finishConnect')) return
    } catch (error) {
      show('setup')
      throw error
    }
    show('main')
    await loadJobs()
  })
}
$('cancel').onclick = () => run(async () => {
  await window.panel('cancelConnect')
  show('setup')
})
$('change').onclick = () => run(async () => {
  await window.panel('stop')
  state = { syncing: false, comments: [] }
  show('setup')
})
$('back').onclick = () => run(async () => {
  await act('stop')
  show('main')
})
$('job').onchange = () => run(async () => {
  await window.panel('stop')
  const job = jobs.find(j => j.id === $('job').value)
  fill($('draft'), 'เลือก draft', (job?.drafts || []).map(d => [d.id, `Draft ${d.number}`]))
  state = { syncing: false, comments: [] }
  draw()
})
$('draft').onchange = () => run(async () => {
  if ($('draft').value) return act('select', $('job').value, $('draft').value)
  await window.panel('stop')
  state = { syncing: false, comments: [] }
  draw()
})
$('toggle').onclick = () => run(async () => {
  if (state.syncing) return act('stop')
  await act('start', false)
  if (!state.syncing && state.warning && confirm(`${state.warning}\n\nยืนยันใส่ Marker ในไทม์ไลน์นี้?`)) await act('start', true)
})
$('copy').onclick = () => run(() => window.panel('copyLink'))
$('remove').onclick = () => run(async () => {
  if (confirm('ลบ Marker ของ draft นี้ออกจากไทม์ไลน์ที่เปิดอยู่?')) await act('removeMarkers')
})

setInterval(() => { if (state.syncing) run(() => act('tick')) }, POLL)

run(async () => {
  const saved = await window.panel('settings')
  $('baseUrl').value = saved.baseUrl
  if (!saved.saved) return show('setup')
  try {
    await window.panel('reconnect')
    show('main')
    await loadJobs()
  } catch (error) {
    show('setup')
    throw error.message === 'not logged in' ? new Error('แผงนี้ถูกยกเลิกการเชื่อมต่อแล้ว กดเชื่อมต่อใหม่') : error
  }
})
