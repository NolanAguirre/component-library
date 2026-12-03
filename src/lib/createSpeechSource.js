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

const createSpeechSource = (element, sourceId, text = '') => {
  const mappings = []
  let cursor = 0
  const visit = (node, bounds = null, offset = 0) => {
    if (node.nodeType === 3) {
      if (!node.data || !isSpeechElementVisible(node.parentElement)) return
      const start = bounds?.start ?? cursor
      const end = bounds?.end ?? text.length
      const exact = text.indexOf(node.data, start)
      const append = (sourceStart, nodeStart, length) => {
        mappings.push({ start: sourceStart, end: sourceStart + length, node, nodeStart, nodeEnd: nodeStart + length,
          value: node.data.slice(nodeStart, nodeStart + length), root: element, parent: node.parentNode })
      }
      if (exact >= start && exact + node.data.length <= end) {
        append(exact, 0, node.data.length)
        cursor = exact + node.data.length
      } else if (bounds) {
        // Renderer positions bound matching when escapes or entities change DOM text.
        // Only map characters present in the raw source, never invented speech text.
        let at = start
        let nodeStart = 0
        for (const character of node.data.split('')) {
          const found = text.indexOf(character, at)
          if (found >= at && found < end) {
            const previous = mappings.at(-1)
            if (previous?.node === node && previous.end === found && previous.nodeEnd === nodeStart) {
              previous.end += 1
              previous.nodeEnd += 1
              previous.value += character
            } else append(found, nodeStart, 1)
            at = found + 1
          }
          nodeStart += 1
        }
        cursor = end
      }
      return
    }
    if (node.nodeType !== 1) return
    // A closed details element still exposes its summary.
    if (node.tagName === 'DETAILS' && !node.open) {
      const summary = [...node.children].find(child => child.tagName === 'SUMMARY')
      if (summary) visit(summary, bounds, offset)
      return
    }
    if (!isSpeechElementVisible(node)) return
    if (node.hasAttribute('data-speech-offset')) offset += Number(node.dataset.speechOffset)
    if (node.hasAttribute('data-speech-start') && node.hasAttribute('data-speech-end')) {
      const start = offset + Number(node.dataset.speechStart)
      const end = offset + Number(node.dataset.speechEnd)
      if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start && end <= text.length) bounds = { start, end }
    }
    for (const child of node.childNodes) visit(child, bounds, offset)
  }
  if (element) visit(element)
  return { sourceId, text, mappings }
}

export { isSpeechElementVisible }
export default createSpeechSource
