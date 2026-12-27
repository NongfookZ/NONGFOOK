import { api } from './api.js'
import { startPolling } from './poll.js'
import { createViewer } from './viewer.js'

const $ = id => document.getElementById(id)
const token = location.pathname.split('/').at(-1)
let offline = false

const say = text => { $('message').textContent = text }

function failed(error) {
  if (error.status === 404) {
    $('viewer').hidden = true
    viewer.close()
    return say('ลิงก์นี้ถูกปิดหรือไม่มีคลิปแล้ว กรุณาติดต่อผู้ส่งงาน')
  }
  offline = true
  say('เชื่อมต่อไม่ได้ ลองอีกครั้ง')
}

const viewer = createViewer($('viewer'), { say, failed })
const open = draft => {
  const base = `/api/r/${token}/drafts/${draft.id}`
  return viewer.open({ ...draft, videoUrl: `${base}/video`, commentsUrl: `${base}/comments` })
}

async function start() {
  const page = await api('GET', `/api/r/${token}`)
  $('title').textContent = document.title = page.title
  if (!page.drafts.length) return say('ยังไม่มีคลิปให้ตรวจ ลองเปิดใหม่อีกครั้งภายหลัง')
  for (const d of page.drafts) $('drafts').add(new Option(`Draft ${d.number}`, d.id))
  $('drafts').hidden = $('viewer').hidden = false
  $('drafts').onchange = () => open(page.drafts.find(d => d.id === $('drafts').value)).catch(failed)
  open(page.drafts[0]).catch(failed)
  await startPolling({
    refresh: viewer.refresh,
    onError: failed,
    onOk: () => { if (offline) say(''); offline = false }, // leave other messages alone
  })
}

start().catch(failed)
