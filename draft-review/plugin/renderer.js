const $ = id => document.getElementById(id)
const POLL = 15000
const STATUS = {
  ok: 'ซิงก์อยู่',
  offline: 'ต่อเซิร์ฟเวอร์ไม่ได้ Marker เดิมยังอยู่ครบ กำลังลองใหม่',
  'wrong-timeline': 'หยุดพัก: เปิดไทม์ไลน์อื่นอยู่',
}
let jobs = []
let state = { syncing: false, comments: [] }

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

function commentItem(c, replies) {
  const item = el('li', c.resolved ? 'done' : '')
  const head = el('div', 'row')
  const time = el('span', 'time', c.time)
  time.onclick = () => run(() => act('seek', c.id))
  const tick = el('input', '')
  tick.type = 'checkbox'
  tick.checked = c.resolved
  tick.style.width = 'auto'
  tick.title = 'แก้แล้ว'
  tick.onchange = () => run(() => act('setResolved', c.id, tick.checked))
  head.append(tick, time, el('strong', '', c.author))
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
  $('status').textContent = [
    state.timelineName ? `ไทม์ไลน์: ${state.timelineName}` : 'ยังไม่ได้เปิดไทม์ไลน์',
    state.syncing ? STATUS[state.status] : '',
    state.failed ? `ใส่ Marker ไม่ได้ ${state.failed} อัน` : '',
  ].filter(Boolean).join(' · ')

  // Keep what is being typed when the list is redrawn by the timer.
  const typed = new Map([...$('comments').querySelectorAll('input[data-id]')].map(i => [i.dataset.id, i.value]))
  const focused = document.activeElement?.dataset?.id
  const roots = state.comments.filter(c => !c.parentId)
  $('comments').replaceChildren(...roots.map(c => commentItem(c, state.comments.filter(r => r.parentId === c.id))))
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

function show(setup) {
  $('setup').hidden = !setup
  $('main').hidden = setup
}

async function connect(values) {
  await window.panel('connect', values)
  $('token').value = ''
  show(false)
  await loadJobs()
}

$('setup').onsubmit = e => {
  e.preventDefault()
  run(() => connect({ baseUrl: $('baseUrl').value.trim(), token: $('token').value.trim(), author: $('author').value.trim() }))
}
$('change').onclick = () => run(async () => {
  await window.panel('stop')
  state = { syncing: false, comments: [] }
  show(true)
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
  $('author').value = saved.author
  if (saved.saved) {
    try {
      return await connect({ baseUrl: saved.baseUrl, author: saved.author })
    } catch (error) {
      show(true)
      throw error
    }
  }
  show(true)
})
