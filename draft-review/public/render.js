export function clock(frame, fps) {
  const total = Math.floor(frame / fps + 0.001)
  const two = v => String(v).padStart(2, '0')
  const hours = Math.floor(total / 3600)
  return `${hours ? `${hours}:` : ''}${two(Math.floor(total / 60) % 60)}:${two(total % 60)}`
}

export function el(document, tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export function commentNode(document, comment, fps) {
  const node = el(document, 'li', comment.resolved ? 'comment resolved' : 'comment')
  const head = el(document, 'div', 'head')
  head.append(el(document, 'span', 'time', clock(comment.frame, fps)), el(document, 'strong', '', comment.author))
  if (comment.resolved) head.append(el(document, 'span', 'badge', 'แก้แล้ว'))
  node.append(head, el(document, 'div', 'body', comment.body))
  return node
}
