// Player on the left, comments on the right. Used by the client and owner pages.
import { api } from './api.js'
import { clock, commentNode, el } from './render.js'
import { secondsToFrame, frameToSeconds } from './shared/frames.js'

const svg = path => `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="${path}"/></svg>`
const ICON = {
  play: svg('M8 5v14l11-7z'),
  pause: svg('M7 5h4v14H7zM13 5h4v14h-4z'),
  sound: svg('M4 9v6h4l5 5V4L8 9zM16 8a5 5 0 0 1 0 8z'),
  muted: svg('M4 9v6h4l5 5V4L8 9zM15.5 9.5l1.4-1.4 5 5-1.4 1.4zM20.5 8.1l1.4 1.4-5 5-1.4-1.4z'),
  full: svg('M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z'),
}
// Static markup only; anything a person typed is added with textContent.
const LAYOUT = `
<section class="stage">
  <div class="player">
    <video playsinline preload="metadata"></video>
    <div class="controls">
      <div class="track"><div class="played"></div></div>
      <div class="bar">
        <button type="button" data-do="play" aria-label="เล่นหรือหยุด"></button>
        <span class="now">00:00</span><span class="dim total"></span><span class="space"></span>
        <button type="button" data-do="back" aria-label="ถอยหนึ่งเฟรม" title="ถอยหนึ่งเฟรม (←)">−1</button>
        <button type="button" data-do="next" aria-label="ไปหนึ่งเฟรม" title="ไปหนึ่งเฟรม (→)">+1</button>
        <button type="button" data-do="speed" aria-label="ความเร็ว">1×</button>
        <button type="button" data-do="mute" aria-label="ปิดหรือเปิดเสียง"></button>
        <button type="button" data-do="full" aria-label="เต็มจอ">${ICON.full}</button>
      </div>
    </div>
  </div>
  <form class="composer">
    <textarea name="body" rows="2" maxlength="2000" placeholder="หยุดคลิปตรงจุดที่อยากแก้ แล้วพิมพ์ที่นี่" required></textarea>
    <div class="send"><span class="time at">00:00</span><input name="author" maxlength="80" placeholder="ชื่อของคุณ" autocomplete="name" required><button class="primary">ส่ง</button></div>
  </form>
</section>
<aside>
  <div class="aside-head"><h2>คอมเมนต์ <span class="dim count"></span></h2>
  <select aria-label="กรองคอมเมนต์"><option value="">ทั้งหมด</option><option value="open">ยังไม่แก้</option><option value="done">แก้แล้ว</option></select></div>
  <ul class="comments"></ul>
</aside>`

const initial = name =>
  [...name.replace(/^คุณ/, '')].find(ch => /[\p{L}\p{N}]/u.test(ch) && !/[เแโใไ]/.test(ch)) || '?'

// `owner`, when given, adds tick, reply and delete: { resolve, reply, remove }.
export function createViewer(root, { say, failed, owner }) {
  root.classList.add('viewer')
  root.innerHTML = LAYOUT
  const $ = selector => root.querySelector(selector)
  const video = $('video')
  const track = $('.track')
  const form = $('form')
  const act = name => $(`[data-do="${name}"]`)
  let draft = null
  let comments = []
  let selected = null
  let replying = null // { id, text } of the reply being typed

  const lastFrame = () => Math.max(1, Math.round(draft.durationSeconds * draft.fps) - 1)
  const frame = () => Math.min(lastFrame(), secondsToFrame(video.currentTime, draft.fps))
  const percent = f => `${Math.min(100, f / lastFrame() * 100)}%`
  const go = f => { video.currentTime = frameToSeconds(Math.max(0, Math.min(lastFrame(), f)), draft.fps) }

  function showTime() {
    if (!draft) return
    $('.now').textContent = $('.at').textContent = clock(frame(), draft.fps)
    $('.played').style.width = percent(frame())
  }
  function showState() {
    act('play').innerHTML = video.paused ? ICON.play : ICON.pause
    act('mute').innerHTML = video.muted ? ICON.muted : ICON.sound
    act('speed').textContent = `${video.playbackRate}×`
  }

  function select(comment) {
    selected = comment.id
    video.pause()
    go(comment.frame)
    for (const node of root.querySelectorAll('[data-id]')) node.classList.toggle('active', node.dataset.id === selected)
  }

  function dot(comment) {
    const mark = el(document, 'button', comment.resolved ? 'dot resolved' : 'dot')
    mark.type = 'button'
    mark.title = `${clock(comment.frame, draft.fps)} ${comment.author}`
    mark.setAttribute('aria-label', mark.title)
    mark.style.left = percent(comment.frame)
    mark.dataset.id = comment.id
    mark.onpointerdown = event => event.stopPropagation()
    mark.onclick = () => {
      select(comment)
      $(`li[data-id="${comment.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
    return mark
  }

  const small = (label, work) => {
    const node = el(document, 'button', 'quiet', label)
    node.type = 'button'
    node.onclick = async event => {
      event.stopPropagation()
      node.disabled = true
      try { await work() } catch (error) { failed(error) } finally { node.disabled = false }
    }
    return node
  }

  function replyBox(comment) {
    const box = el(document, 'form', 'reply-box')
    const text = el(document, 'textarea')
    text.rows = 2
    text.maxLength = 2000
    text.placeholder = 'ตอบกลับ'
    text.value = replying.text
    text.oninput = () => { if (replying) replying.text = text.value }
    const send = el(document, 'button', 'primary', 'ตอบ')
    box.onclick = event => event.stopPropagation()
    box.onsubmit = async event => {
      event.preventDefault()
      if (!text.value.trim()) return
      send.disabled = true
      try {
        await owner.reply(draft, comment, text.value)
        replying = null
        await refresh()
      } catch (error) { failed(error) } finally { send.disabled = false }
    }
    const row = el(document, 'div', 'row')
    row.append(send, small('ยกเลิก', () => { replying = null; draw() }))
    box.append(text, row)
    return box
  }

  function item(comment) {
    const node = commentNode(document, comment, draft.fps)
    node.dataset.initial = initial(comment.author)
    if (comment.parentId) {
      node.classList.add('reply')
      return node
    }
    node.dataset.id = comment.id
    if (comment.id === selected) node.classList.add('active')
    node.onclick = () => select(comment)
    const time = node.querySelector('.time')
    time.tabIndex = 0
    time.setAttribute('role', 'button')
    time.onkeydown = event => { if (event.key === 'Enter') select(comment) }
    if (owner) {
      const row = el(document, 'div', 'row')
      row.append(
        small(comment.resolved ? 'เปิดใหม่' : '✓ แก้แล้ว', async () => { await owner.resolve(comment, !comment.resolved); await refresh() }),
        small('ตอบ', () => { replying = { id: comment.id, text: '' }; draw(); $('.reply-box textarea').focus() }),
        small('ลบ', async () => {
          if (!confirm('ลบคอมเมนต์นี้และคำตอบทั้งหมด?')) return
          await owner.remove(comment)
          await refresh()
        }),
      )
      node.append(row)
      if (replying?.id === comment.id) node.append(replyBox(comment))
    }
    return node
  }

  function draw() {
    const typing = document.activeElement?.closest?.('.reply-box') && document.activeElement.selectionStart
    const roots = comments.filter(c => !c.parentId)
    const filter = $('aside select').value
    const shown = roots.filter(c => !filter || c.resolved === (filter === 'done'))
    const nodes = shown.flatMap(c => [item(c), ...comments.filter(r => r.parentId === c.id).map(item)])
    if (!nodes.length) nodes.push(el(document, 'li', 'empty dim', roots.length ? 'ไม่มีคอมเมนต์ในกลุ่มนี้' : 'ยังไม่มีคอมเมนต์'))
    $('.comments').replaceChildren(...nodes)
    $('.count').textContent = roots.length || ''
    track.replaceChildren($('.played'), ...shown.map(dot))
    for (const mark of track.querySelectorAll('.dot')) mark.classList.toggle('active', mark.dataset.id === selected)
    const box = $('.reply-box textarea')
    if (typeof typing === 'number' && box) {
      box.focus()
      box.setSelectionRange(typing, typing)
    }
  }

  async function refresh() {
    if (!draft) return
    const wanted = draft
    const loaded = await api('GET', wanted.commentsUrl)
    if (wanted !== draft) return // the draft was switched while loading
    if (JSON.stringify(loaded) === JSON.stringify(comments) && replying) return
    comments = loaded
    draw()
  }

  // `next` is a draft plus videoUrl and commentsUrl.
  function open(next) {
    draft = next
    comments = []
    selected = replying = null
    video.src = next.videoUrl
    $('.total').textContent = `/ ${clock(lastFrame() + 1, next.fps)}`
    draw()
    showTime()
    return refresh()
  }

  function close() {
    draft = null
    video.pause()
    video.removeAttribute('src')
    video.load()
  }

  const toggle = () => { if (video.paused) video.play().catch(() => {}); else video.pause() }
  const step = by => { video.pause(); go(frame() + by) }
  const scrub = event => {
    const box = track.getBoundingClientRect()
    go(Math.round((event.clientX - box.left) / box.width * lastFrame()))
  }

  track.onpointerdown = event => { track.setPointerCapture(event.pointerId); scrub(event) }
  track.onpointermove = event => { if (track.hasPointerCapture(event.pointerId)) scrub(event) }
  video.onclick = act('play').onclick = toggle
  act('back').onclick = () => step(-1)
  act('next').onclick = () => step(1)
  act('speed').onclick = () => { video.playbackRate = { 1: 1.5, 1.5: 2, 2: 0.5 }[video.playbackRate] || 1 }
  act('mute').onclick = () => { video.muted = !video.muted }
  act('full').onclick = () => {
    if (document.fullscreenElement) return document.exitFullscreen()
    const player = $('.player')
    if (player.requestFullscreen) player.requestFullscreen().catch(() => {})
    else video.webkitEnterFullscreen?.() // iPhone
  }
  video.ontimeupdate = video.onseeked = showTime
  video.onplay = video.onpause = video.onvolumechange = video.onratechange = showState
  video.onerror = () => { if (draft) say('เล่นวิดีโอไม่ได้ ลองโหลดหน้าใหม่') }
  $('aside select').onchange = draw
  document.addEventListener('keydown', event => {
    if (!draft || event.metaKey || event.ctrlKey || event.altKey || event.target.closest('input, textarea, select, button, [role=button], dialog')) return
    const work = { ' ': toggle, ArrowLeft: () => step(-1), ArrowRight: () => step(1) }[event.key]
    if (!work) return
    event.preventDefault()
    work()
  })

  if (!owner) try { form.author.value = localStorage.getItem('author') || '' } catch {}
  form.body.onfocus = () => video.pause()
  form.onsubmit = async event => {
    event.preventDefault()
    const text = form.body.value
    if (!text.trim() || !form.author.value.trim()) return say('ใส่ชื่อและข้อความก่อนครับ')
    const send = form.querySelector('button')
    send.disabled = true
    try {
      await api('POST', draft.commentsUrl, { frame: frame(), author: form.author.value, body: text })
      if (!owner) try { localStorage.setItem('author', form.author.value) } catch {}
      if (form.body.value === text) form.body.value = '' // keep anything typed meanwhile
      say('')
      await refresh()
    } catch (error) {
      failed(error) // the typed text stays for another try
    } finally {
      send.disabled = false
    }
  }
  showState()
  return { open, close, refresh, author: () => form.author.value.trim(), setAuthor: name => { form.author.value = name } }
}
