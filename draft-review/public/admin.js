import { api } from './api.js'
import { uploadDraft, singleFlight } from './upload.js'
import { checkFile, isH264 } from './check-file.js'
import { clock, el } from './render.js'
import { createViewer } from './viewer.js'

const $ = id => document.getElementById(id)
const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60]
let busy = false
let me = null
let jobs = []
let job = null // the open job, or null in the library
let shown = null // id of the draft in the viewer

const say = text => { $('message').textContent = text }

const THAI = {
  'wrong username or password': 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
  'wrong setup code': 'รหัสตั้งค่าระบบไม่ถูกต้อง',
  'too many tries, wait 15 minutes': 'ลองผิดหลายครั้งเกินไป รอ 15 นาทีแล้วลองใหม่',
  'username taken': 'มีคนใช้ชื่อผู้ใช้นี้แล้ว',
  'username must be 3-60 letters or digits': 'ชื่อผู้ใช้ต้องเป็นตัวอังกฤษหรือตัวเลข 3-60 ตัว',
  'password must be 8-200 characters': 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว',
  'name must be 1-80 characters': 'ใส่ชื่อที่ลูกค้าเห็นด้วยครับ',
  'invite not valid': 'ลิงก์นี้หมดอายุหรือใช้ไปแล้ว ขอลิงก์ใหม่จากผู้ดูแล',
  'code not valid': 'รหัสไม่ถูกต้องหรือหมดอายุ กดเชื่อมต่อในแผงอีกครั้ง',
}
function failed(error) {
  if (error.message === 'not logged in') return guard(render)
  say(THAI[error.message] || (error.status ? `ทำไม่สำเร็จ: ${error.message}` : 'เชื่อมต่อไม่ได้ ลองอีกครั้ง'))
}
async function guard(work) {
  say('')
  try { await work() } catch (error) { failed(error) }
}

const viewer = createViewer($('viewer'), {
  say, failed,
  owner: {
    resolve: (comment, resolved) => api('PATCH', `/api/comments/${comment.id}`, { resolved }),
    remove: comment => api('DELETE', `/api/comments/${comment.id}`),
    reply: (draft, comment, body) => api('POST', draft.commentsUrl,
      { parentId: comment.id, author: viewer.author() || me.name, body }),
  },
})

const VIEWS = ['login', 'library-top', 'library', 'job-top', 'viewer', 'no-clip']
const showOnly = (...ids) => { for (const id of VIEWS) $(id).hidden = !ids.includes(id) }

function closeViewer() {
  if (shown) viewer.close()
  shown = null
}

// The same form signs in, sets up the first account, and takes an invite.
const FORMS = {
  login: { fields: ['username'], button: 'เข้าสู่ระบบ', path: '/api/login' },
  setup: { fields: ['code', 'name', 'username'], button: 'สร้างบัญชีผู้ดูแล', path: '/api/setup', note: 'ตั้งค่าครั้งแรก บัญชีนี้จะเป็นผู้ดูแลระบบ' },
  invite: { fields: ['name', 'username'], button: 'สร้างบัญชี', path: '/api/join', note: 'สร้างบัญชีเพื่อเริ่มใช้งาน' },
  reset: { fields: [], button: 'ตั้งรหัสผ่านใหม่', path: '/api/join' },
}
let auth = null // { mode, token }

function showAuth(mode, token, note = FORMS[mode].note || '') {
  auth = { mode, token }
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
  closeViewer()
  const form = $('login')
  form.reset()
  for (const name of ['code', 'name', 'username']) {
    form.elements[name].hidden = form.elements[name].disabled = !FORMS[mode].fields.includes(name)
    form.elements[name].required = true
  }
  form.elements.password.autocomplete = mode === 'login' ? 'current-password' : 'new-password'
  form.querySelector('p').textContent = note
  form.querySelector('button').textContent = FORMS[mode].button
  showOnly('login')
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); say('คัดลอกแล้ว') } catch { prompt('คัดลอกข้อความนี้', text) }
}

// Duration of a clip this browser can actually decode, or null.
function probe(file) {
  return new Promise(done => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(file)
    const finish = value => { URL.revokeObjectURL(url); done(value) }
    video.onloadedmetadata = () => finish(video.videoWidth ? video.duration : null)
    video.onerror = () => finish(null)
    video.preload = 'metadata'
    video.src = url
  })
}

function progress(text, done = 0) {
  $('progress').hidden = !text
  $('progress').firstElementChild.textContent = text
  $('progress').lastElementChild.value = done
}

// One upload at a time. It lives outside the job view, so moving around is fine.
const upload = singleFlight(async (target, file, fps) => {
  busy = true
  try {
    progress('กำลังตรวจไฟล์…')
    const duration = await probe(file)
    const problem = checkFile(file.name, file.type, duration !== null && await isH264(file))
    if (problem) return say(problem)
    await uploadDraft({
      file,
      create: () => api('POST', `/api/jobs/${target.id}/drafts`, { fps, durationSeconds: duration }),
      sendPart: (id, number, blob) => api('PUT', `/api/drafts/${id}/parts/${number}`, blob),
      complete: (id, parts) => api('POST', `/api/drafts/${id}/complete`, { parts }),
      remove: id => api('DELETE', `/api/drafts/${id}`),
      onProgress: done => progress(`${target.title}: กำลังอัป ${Math.round(done * 100)}%`, done),
    })
    if (job?.id === target.id) shown = null // show the new draft
    await render()
  } finally {
    busy = false
    progress('')
  }
})

function jobCard(item) {
  const card = el(document, 'a', 'job')
  card.href = `#${item.id}`
  const latest = item.drafts.find(d => d.status === 'ready')
  const thumb = el(document, 'div', 'thumb')
  if (latest) {
    const video = el(document, 'video')
    video.muted = video.playsInline = true
    video.preload = 'metadata'
    video.src = `/api/drafts/${latest.id}/video#t=${Math.min(2, latest.durationSeconds / 2)}`
    thumb.append(video, el(document, 'span', 'length', clock(Math.round(latest.durationSeconds * latest.fps), latest.fps)))
  } else thumb.append(el(document, 'span', 'dim', 'ยังไม่มีคลิป'))
  const notes = [
    latest && `Draft ${latest.number}`,
    latest && (latest.openCount ? `รอแก้ ${latest.openCount}` : latest.commentCount ? 'แก้ครบแล้ว' : 'ยังไม่มีคอมเมนต์'),
    !item.linkOpen && 'ลิงก์ปิดอยู่',
  ].filter(Boolean)
  card.append(thumb, el(document, 'strong', '', item.title), el(document, 'span', 'dim', notes.join(' · ')))
  return card
}

function showLibrary() {
  closeViewer()
  document.title = 'ส่งงานตรวจ · หลังบ้าน'
  $('library').replaceChildren(...(jobs.length ? jobs.map(jobCard) : [el(document, 'p', 'dim', 'ยังไม่มีงาน กดสร้างงานเพื่อเริ่ม')]))
  showOnly('library-top', 'library')
}

const chosen = () => job?.drafts.find(d => d.id === $('drafts').value)

function openDraft() {
  const draft = chosen()
  if (draft?.status !== 'ready') {
    closeViewer()
    $('no-clip').firstElementChild.textContent = draft ? `Draft ${draft.number} อัปไม่เสร็จ ลบแล้วอัปใหม่ได้` : 'งานนี้ยังไม่มีคลิป'
    return showOnly('job-top', 'no-clip')
  }
  showOnly('job-top', 'viewer')
  if (shown === draft.id) return
  shown = draft.id
  const base = `/api/drafts/${draft.id}`
  viewer.open({ ...draft, videoUrl: `${base}/video`, commentsUrl: `${base}/comments` }).catch(failed)
}

function showJob() {
  document.title = $('job-title').textContent = job.title
  $('toggle-link').textContent = job.linkOpen ? 'ปิดลิงก์ลูกค้า' : 'เปิดลิงก์ลูกค้าอีกครั้ง'
  $('copy-link').disabled = !job.linkOpen
  $('copy-link').textContent = job.linkOpen ? 'คัดลอกลิงก์ลูกค้า' : 'ลิงก์ปิดอยู่'
  $('drafts').replaceChildren(...job.drafts.map(d =>
    new Option(`Draft ${d.number}${d.status === 'ready' ? '' : ' (อัปไม่เสร็จ)'}`, d.id)))
  $('drafts').hidden = !job.drafts.length
  $('delete-draft').hidden = !job.drafts.length
  const pick = job.drafts.find(d => d.id === shown) || job.drafts.find(d => d.status === 'ready') || job.drafts[0]
  if (pick) $('drafts').value = pick.id
  openDraft()
}

const hashValue = name => new RegExp(`^#${name}=([\\w-]+)$`).exec(location.hash)?.[1]

async function render() {
  const invite = hashValue('invite')
  if (invite) {
    const { resetFor } = await api('POST', '/api/join/check', { token: invite }).catch(error => {
      showAuth('login')
      throw error
    })
    return resetFor ? showAuth('reset', invite, `ตั้งรหัสผ่านใหม่สำหรับ ${resetFor}`) : showAuth('invite', invite)
  }
  const res = await fetch('/api/me')
  const who = await res.json()
  if (!res.ok) {
    me = null
    return showAuth(who.needsSetup ? 'setup' : 'login', null, who.needsSetup || !hashValue('connect') ? undefined : 'เข้าสู่ระบบก่อน แล้วกดอนุญาตแผงใน Resolve')
  }
  if (me?.id !== who.id) viewer.setAuthor(who.name)
  me = who
  $('my-name').textContent = me.name
  $('open-people').hidden = !me.isAdmin
  jobs = await api('GET', '/api/jobs')
  const code = hashValue('connect')
  if (code) {
    history.replaceState(null, '', '#')
    route()
    return openConnect(code)
  }
  route()
}
function route() {
  const id = location.hash.slice(1)
  if (job?.id !== id) closeViewer()
  job = jobs.find(j => j.id === id) || null
  for (const menu of document.querySelectorAll('.menu')) menu.open = false
  if (job) showJob()
  else showLibrary()
}

function dialog(id, onSubmit) {
  const box = $(id)
  const form = box.querySelector('form')
  box.querySelector('.cancel').onclick = () => box.close()
  form.onsubmit = event => {
    event.preventDefault()
    box.close()
    guard(() => onSubmit(form))
  }
  return () => { form.reset(); box.showModal() }
}

const askJob = dialog('job-dialog', async form => {
  const made = await api('POST', '/api/jobs', { title: form.elements.title.value })
  jobs = await api('GET', '/api/jobs')
  location.hash = made.id
})
const rates = $('draft-dialog').querySelector('select')
for (const fps of RATES) rates.add(new Option(`${fps} fps`, fps, fps === 25, fps === 25))
const askDraft = dialog('draft-dialog', async form => {
  if (!await upload(job, form.elements.file.files[0], Number(form.elements.fps.value))) say('กำลังอัปอีกไฟล์อยู่ รอให้เสร็จก่อน')
})

$('add-job').onclick = askJob
$('add-draft').onclick = $('no-clip').querySelector('button').onclick = askDraft
$('drafts').onchange = openDraft

function button(label, work, className = 'quiet') {
  const node = el(document, 'button', className, label)
  node.type = 'button'
  node.onclick = () => guard(work)
  return node
}
const when = ms => new Date(ms).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })

async function drawPanels() {
  const panels = await api('GET', '/api/panels')
  $('panels').replaceChildren(...panels.map(p => {
    const row = el(document, 'div', 'row line')
    row.append(el(document, 'span', '', `แผงที่เชื่อมต่อเมื่อ ${when(p.createdAt)}`), button('ยกเลิก', async () => {
      if (!confirm('ยกเลิกการเชื่อมต่อแผงนี้? Marker ที่มีอยู่ในไทม์ไลน์ยังอยู่')) return
      await api('DELETE', `/api/panels/${p.id}`)
      await drawPanels()
    }))
    return row
  }))
}
// With a code, the panel itself opened this page, so the steps are already done.
async function openConnect(code = '') {
  $('connect-steps').hidden = !!code
  $('connect-dialog').querySelector('form').elements.code.value = code
  $('connect-dialog').showModal()
  await drawPanels()
}
$('connect-dialog').querySelector('.cancel').onclick = () => $('connect-dialog').close()
$('connect-dialog').querySelector('form').onsubmit = event => {
  event.preventDefault()
  const { code } = event.target.elements
  guard(async () => {
    try {
      await api('POST', '/api/connect/allow', { code: code.value })
      say('เชื่อมต่อแล้ว กลับไปที่แผงใน Resolve ได้เลย')
    } finally { $('connect-dialog').close() } // messages show behind the dialog
  })
}

const inviteLink = async userId => copy(`${location.origin}/#invite=${(await api('POST', '/api/invites', { userId })).token}`)
async function drawPeople() {
  const people = await api('GET', '/api/users')
  $('people').replaceChildren(...people.map(p => {
    const row = el(document, 'li', 'row line')
    const label = el(document, 'span', p.disabled ? 'dim' : '', `${p.name} (${p.username})${p.isAdmin ? ' · ผู้ดูแล' : ''}${p.disabled ? ' · ปิดใช้งาน' : ''}`)
    row.append(label)
    if (p.id !== me.id) {
      if (!p.disabled) row.append(button('ลิงก์ตั้งรหัสใหม่', async () => { $('people-dialog').close(); await inviteLink(p.id) }))
      row.append(button(p.disabled ? 'เปิดใช้งาน' : 'ปิดใช้งาน', async () => {
        await api('PATCH', `/api/users/${p.id}`, { disabled: !p.disabled })
        await drawPeople()
      }))
    }
    return row
  }))
}
$('open-connect').onclick = () => guard(openConnect)
$('open-people').onclick = () => guard(async () => { await drawPeople(); $('people-dialog').showModal() })
$('people-dialog').querySelector('.cancel').onclick = () => $('people-dialog').close()
$('people-dialog').querySelector('form').onsubmit = event => {
  event.preventDefault()
  $('people-dialog').close()
  guard(() => inviteLink(null))
}
$('logout').onclick = () => guard(async () => {
  if (busy) return say('รอให้อัปโหลดเสร็จก่อน')
  await api('POST', '/api/logout', {})
  me = null
  history.replaceState(null, '', '#')
  await render()
})
$('copy-link').onclick = () => guard(() => copy(`${location.origin}/r/${job.shareToken}`))
$('toggle-link').onclick = () => guard(async () => {
  await api('PATCH', `/api/jobs/${job.id}`, { linkOpen: !job.linkOpen })
  await render()
})
$('delete-draft').onclick = () => guard(async () => {
  const draft = chosen()
  if (busy) return say('รอให้อัปโหลดเสร็จก่อน')
  if (!confirm(`ลบ Draft ${draft.number} พร้อมคอมเมนต์ทั้งหมด? กู้คืนไม่ได้`)) return
  await api('DELETE', `/api/drafts/${draft.id}`)
  closeViewer()
  await render()
})
$('login').onsubmit = event => {
  event.preventDefault()
  const values = Object.fromEntries(new FormData(event.target))
  guard(async () => {
    await api('POST', FORMS[auth.mode].path, { ...values, token: auth.token })
    event.target.reset()
    if (hashValue('invite')) history.replaceState(null, '', '#')
    await render()
  })
}
window.onhashchange = () => guard(render)
window.onbeforeunload = () => busy || undefined
let offline = false
setInterval(async () => {
  if (!shown) return
  try {
    await viewer.refresh()
    if (offline) say('')
    offline = false
  } catch (error) {
    offline = true
    failed(error)
  }
}, 15000)
guard(render)
