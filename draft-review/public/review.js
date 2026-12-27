import { api } from './api.js'
import { startPolling } from './poll.js'
import { clock, commentNode, el } from './render.js'
import { secondsToFrame, frameToSeconds } from './shared/frames.js'

const $ = id => document.getElementById(id)
const token = location.pathname.split('/').at(-1)
const video = $('video')
let drafts = []
let draft = null

const say = text => { $('message').textContent = text }
const base = () => `/api/r/${token}/drafts/${draft.id}`
const currentFrame = () => secondsToFrame(video.currentTime, draft.fps)

async function refresh() {
  const wanted = draft
  const comments = await api('GET', `${base()}/comments`)
  if (wanted !== draft) return // the draft was switched while loading
  const nodes = []
  for (const root of comments.filter(c => !c.parentId)) {
    const node = commentNode(document, root, draft.fps)
    node.onclick = () => {
      video.pause()
      video.currentTime = frameToSeconds(root.frame, draft.fps)
      video.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
    nodes.push(node, ...comments.filter(c => c.parentId === root.id).map(reply => {
      const child = commentNode(document, reply, draft.fps)
      child.classList.add('reply')
      return child
    }))
  }
  if (!nodes.length) nodes.push(el(document, 'li', 'dim', 'ยังไม่มีคอมเมนต์'))
  $('comments').replaceChildren(...nodes)
}

function open(next) {
  draft = next
  video.src = `${base()}/video`
  $('at').textContent = clock(0, draft.fps)
  $('comments').replaceChildren()
}

function failed(error) {
  if (error.status === 404) {
    $('app').hidden = true
    return say('ลิงก์นี้ถูกปิดหรือไม่มีคลิปแล้ว กรุณาติดต่อผู้ส่งงาน')
  }
  say('เชื่อมต่อไม่ได้ ลองอีกครั้ง')
}

async function start() {
  const page = await api('GET', `/api/r/${token}`)
  $('title').textContent = page.title
  drafts = page.drafts
  if (!drafts.length) return say('ยังไม่มีคลิปให้ตรวจ ลองเปิดใหม่อีกครั้งภายหลัง')
  for (const d of drafts) $('drafts').add(new Option(`Draft ${d.number}`, d.id))
  $('drafts').hidden = false
  $('app').hidden = false
  try { $('author').value = localStorage.getItem('author') || '' } catch {}
  open(drafts[0])
  await startPolling({ refresh, onError: failed, onOk: () => say('') })
}

$('drafts').onchange = () => {
  open(drafts.find(d => d.id === $('drafts').value))
  refresh().catch(failed)
}
video.ontimeupdate = video.onseeked = () => { $('at').textContent = clock(currentFrame(), draft.fps) }
video.onerror = () => say('เล่นวิดีโอไม่ได้ ลองโหลดหน้าใหม่')
$('body').onfocus = () => video.pause()
$('form').onsubmit = async event => {
  event.preventDefault()
  const send = event.submitter
  send.disabled = true
  try {
    await api('POST', `${base()}/comments`, {
      frame: currentFrame(), author: $('author').value, body: $('body').value,
    })
    try { localStorage.setItem('author', $('author').value) } catch {}
    $('body').value = ''
    say('')
    await refresh()
  } catch (error) {
    failed(error) // the typed text stays for another try
  } finally {
    send.disabled = false
  }
}

start().catch(failed)
