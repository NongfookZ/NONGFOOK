import { api } from './api.js'
import { uploadDraft, singleFlight } from './upload.js'
import { checkFile, isH264 } from './check-file.js'
import { commentNode, el } from './render.js'

const $ = id => document.getElementById(id)
const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60]
let busy = false

const say = text => { $('message').textContent = text }

async function guard(work) {
  say('')
  try { await work() } catch (error) {
    if (error.status === 401) return showLogin()
    say(`ทำไม่สำเร็จ: ${error.message}`)
  }
}

function showLogin() {
  $('login').hidden = false
  $('app').hidden = true
}

function button(label, onClick) {
  const node = el(document, 'button', '', label)
  node.type = 'button'
  node.onclick = () => guard(onClick)
  return node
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

// One upload at a time, from the first click until the list is redrawn.
const upload = singleFlight(async (job, file, fps, status) => {
  busy = true
  try {
    status.textContent = 'กำลังตรวจไฟล์…'
    const duration = await probe(file)
    const problem = checkFile(file.name, file.type, duration !== null && await isH264(file))
    if (problem) return say(problem)
    await uploadDraft({
      file,
      create: () => api('POST', `/api/jobs/${job.id}/drafts`, { fps, durationSeconds: duration }),
      sendPart: (id, number, blob) => api('PUT', `/api/drafts/${id}/parts/${number}`, blob),
      complete: (id, parts) => api('POST', `/api/drafts/${id}/complete`, { parts }),
      remove: id => api('DELETE', `/api/drafts/${id}`),
      onProgress: done => { status.textContent = `กำลังอัป ${Math.round(done * 100)}%` },
    })
    await render()
  } finally {
    busy = false
    status.textContent = ''
  }
})

async function showComments(draft, list) {
  const comments = await api('GET', `/api/drafts/${draft.id}/comments`)
  list.replaceChildren()
  if (!comments.length) list.append(el(document, 'li', 'dim', 'ยังไม่มีคอมเมนต์'))
  for (const root of comments.filter(c => !c.parentId)) {
    const node = commentNode(document, root, draft.fps)
    const actions = el(document, 'div', 'row')
    actions.append(
      button('ตอบ', async () => {
        const body = prompt('ข้อความตอบกลับ')
        if (!body?.trim()) return
        await api('POST', `/api/drafts/${draft.id}/comments`, { parentId: root.id, author: 'ผู้ตัด', body })
        await showComments(draft, list)
      }),
      button('ลบ', async () => {
        if (!confirm('ลบคอมเมนต์นี้และคำตอบทั้งหมด?')) return
        await api('DELETE', `/api/comments/${root.id}`)
        await showComments(draft, list)
      }),
    )
    node.append(actions)
    list.append(node)
    for (const reply of comments.filter(c => c.parentId === root.id)) {
      const child = commentNode(document, reply, draft.fps)
      child.classList.add('reply')
      list.append(child)
    }
  }
}

function draftRow(draft) {
  const box = el(document, 'div')
  const list = el(document, 'ul')
  const row = el(document, 'div', 'row')
  row.append(
    el(document, 'strong', '', `Draft ${draft.number}`),
    el(document, 'span', 'dim', draft.status === 'ready' ? `${draft.fps} fps` : 'อัปไม่เสร็จ'),
    button('ดูคอมเมนต์', () => showComments(draft, list)),
    button('ลบคลิป', async () => {
      if (!confirm(`ลบ Draft ${draft.number} พร้อมคอมเมนต์ทั้งหมด? กู้คืนไม่ได้`)) return
      await api('DELETE', `/api/drafts/${draft.id}`)
      await render()
    }),
  )
  box.append(row, list)
  return box
}

function jobCard(job) {
  const card = el(document, 'section', 'card')
  const link = `${location.origin}/r/${job.shareToken}`
  const actions = el(document, 'div', 'row')
  actions.append(
    button('คัดลอกลิงก์ลูกค้า', () => copy(link)),
    button(job.linkOpen ? 'ปิดลิงก์' : 'เปิดลิงก์อีกครั้ง', async () => {
      await api('PATCH', `/api/jobs/${job.id}`, { linkOpen: !job.linkOpen })
      await render()
    }),
  )
  if (!job.linkOpen) actions.append(el(document, 'span', 'error', 'ลิงก์ปิดอยู่'))

  const pick = el(document, 'input')
  pick.type = 'file'
  pick.accept = 'video/mp4'
  const rate = el(document, 'select')
  for (const fps of RATES) rate.add(new Option(`${fps} fps`, fps, fps === 25, fps === 25))
  const status = el(document, 'span', 'dim')
  const send = el(document, 'div', 'row')
  send.append(pick, rate, button('อัป Draft ใหม่', async () => {
    if (!pick.files[0]) return say('เลือกไฟล์ก่อนครับ')
    if (!await upload(job, pick.files[0], Number(rate.value), status)) say('กำลังอัปอีกไฟล์อยู่ รอให้เสร็จก่อน')
  }), status)

  card.append(el(document, 'h2', '', job.title), actions, send, ...job.drafts.map(draftRow))
  return card
}

async function render() {
  const jobs = await api('GET', '/api/jobs')
  $('login').hidden = true
  $('app').hidden = false
  $('jobs').replaceChildren(...jobs.map(jobCard))
}

$('login').onsubmit = event => {
  event.preventDefault()
  guard(async () => {
    try { await api('POST', '/api/login', { password: $('password').value }) } catch (error) {
      if (error.status === 401) return say('รหัสผ่านไม่ถูกต้อง')
      throw error
    }
    await render()
  })
}
$('new-job').onsubmit = event => {
  event.preventDefault()
  guard(async () => {
    await api('POST', '/api/jobs', { title: $('title').value })
    $('title').value = ''
    await render()
  })
}
$('copy-code').onclick = () => guard(async () => copy((await api('GET', '/api/panel-token')).token))
window.onbeforeunload = () => busy || undefined
guard(render)
