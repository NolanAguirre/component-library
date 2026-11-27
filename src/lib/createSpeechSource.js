const skippedTags = new Set(['BUTTON', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'SVG', 'CANVAS', 'AUDIO', 'VIDEO'])
const skippedRoles = new Set(['button', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'textbox', 'combobox', 'menu', 'menubar', 'toolbar', 'tooltip'])

const isSpeechElementVisible = element => {
  if (!element?.isConnected) return false
  const view = element.ownerDocument.defaultView
  for (let current = element; current; current = current.parentElement) {
    if (skippedTags.has(current.tagName) || skippedRoles.has(current.getAttribute('role'))
      || current.hidden || current.inert || current.getAttribute('aria-hidden') === 'true'
      || current.hasAttribute('data-speech-ignore')) return false
    if (current.tagName === 'DETAILS' && !current.open) {
      const summary = [...current.children].find(child => child.tagName === 'SUMMARY')
      if (!summary?.contains(element)) return false
    }
    const style = view?.getComputedStyle(current)
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse'
      || style?.contentVisibility === 'hidden' || style?.opacity === '0') return false
    if ((style?.overflowY === 'hidden' || style?.overflowY === 'clip')
      && (style?.height === '0px' || style?.maxHeight === '0px')) return false
  }
  return true
}

const createSpeechSource = (element, sourceId) => {
  let text = ''
  const mappings = []
  const append = value => { text += value }
  const separator = () => {
    if (text && !text.endsWith('\n')) append('\n')
  }
  const visit = (node, inLink = false) => {
    if (node.nodeType === 3) {
      if (!node.data || !isSpeechElementVisible(node.parentElement)) return
      const start = text.length
      append(node.data)
      mappings.push({ start, end: text.length, node, nodeStart: 0, nodeEnd: node.data.length, value: node.data, root: element, parent: node.parentNode })
      return
    }
    if (node.nodeType !== 1) return
    // A closed details element still exposes its summary.
    if (node.tagName === 'DETAILS' && !node.open) {
      const summary = [...node.children].find(child => child.tagName === 'SUMMARY')
      if (summary) visit(summary, inLink)
      return
    }
    if (!isSpeechElementVisible(node)) return
    if (node.tagName === 'BR') {
      append('\n')
      return
    }
    const display = node.ownerDocument.defaultView?.getComputedStyle(node).display
    const block = /^(block|flow-root|flex|grid|list-item|table|table-row|table-cell)$/.test(display)
    if (block) separator()
    const link = node.tagName === 'A' && !inLink
    const linkStart = text.length
    if (link) append('[')
    for (const child of node.childNodes) visit(child, inLink || link)
    if (link && text.length === linkStart + 1) text = text.slice(0, linkStart)
    else if (link) append('](speech-link)')
    if (block) separator()
  }
  if (element) visit(element)
  // Literal markdown can span DOM text nodes. Leave it in the request, but
  // restrict link highlights to the label, never brackets or destinations.
  const excluded = [...text.matchAll(/!?\[((?:\\.|[^\]\\])*)\]\((?:\\.|[^()\\]|\([^()]*\))*\)/g)].flatMap(match => {
    const labelStart = match.index + (match[0].startsWith('!') ? 2 : 1)
    return [
      { start: match.index, end: labelStart },
      { start: labelStart + match[1].length, end: match.index + match[0].length },
    ]
  })
  const fragments = mappings.flatMap(mapping => {
    let pieces = [{ start: mapping.start, end: mapping.end }]
    for (const exclusion of excluded) {
      pieces = pieces.flatMap(piece => {
        if (exclusion.end <= piece.start || exclusion.start >= piece.end) return [piece]
        return [
          { start: piece.start, end: Math.min(piece.end, exclusion.start) },
          { start: Math.max(piece.start, exclusion.end), end: piece.end },
        ].filter(part => part.end > part.start)
      })
    }
    return pieces.map(piece => {
      const nodeStart = mapping.nodeStart + piece.start - mapping.start
      const nodeEnd = mapping.nodeStart + piece.end - mapping.start
      return { ...mapping, ...piece, nodeStart, nodeEnd, value: mapping.node.data.slice(nodeStart, nodeEnd) }
    })
  })
  return { sourceId, text, mappings: fragments }
}

export { isSpeechElementVisible }
export default createSpeechSource
