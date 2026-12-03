import { isSpeechElementVisible } from './createSpeechSource'

const registries = new WeakMap()
const highlightLayers = [
  { name: 'audio-speech-sentence', kind: 'sentence', priority: 0 },
  { name: 'audio-speech-word', kind: 'word', priority: 1 },
]

const createSpeechHighlight = ({ onInvalid }) => {
  const owner = {}
  const documents = new Set()
  const observers = []
  let source = null
  let sentence = null
  let word = null
  let spokenEnd = 0
  let invalid = false

  const render = document => {
    const registry = registries.get(document)
    const view = document.defaultView
    if (!registry || !view?.CSS?.highlights || !view.Highlight) return
    const fragments = [...registry.values()].flat()
    for (const { name, kind, priority } of highlightLayers) {
      const ranges = fragments.filter(fragment => fragment.kind === kind).map(fragment => fragment.range)
      if (ranges.length) {
        const highlight = new view.Highlight(...ranges)
        highlight.priority = priority
        view.CSS.highlights.set(name, highlight)
      } else view.CSS.highlights.delete(name)
    }
  }

  const clear = () => {
    for (const document of documents) {
      registries.get(document)?.delete(owner)
      render(document)
    }
    documents.clear()
    sentence = null
    word = null
  }

  const validMapping = mapping => {
    const { node, root, parent, nodeStart, nodeEnd, value } = mapping
    return node?.isConnected && root?.contains(node) && node.parentNode === parent
      && node.data.slice(nodeStart, nodeEnd) === value && isSpeechElementVisible(node.parentElement)
  }

  const validate = () => {
    if (invalid || !source) return !invalid
    // Replacements or folds affecting the spoken prefix invalidate this snapshot.
    if (source.mappings.some(mapping => mapping.start < spokenEnd && !validMapping(mapping))) {
      invalid = true
      clear()
      onInvalid()
      return false
    }
    return true
  }

  const watch = nextSource => {
    if (source === nextSource) return
    for (const observer of observers) observer.disconnect()
    observers.length = 0
    source = nextSource
    spokenEnd = 0
    const sourceDocuments = new Set(source.mappings.map(mapping => mapping.node.ownerDocument))
    for (const document of sourceDocuments) {
      const Observer = document.defaultView?.MutationObserver
      if (!Observer) continue
      const observer = new Observer(() => { validate() })
      observer.observe(document.documentElement, {
        subtree: true, childList: true, characterData: true, attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'open', 'inert', 'role', 'data-speech-ignore'],
      })
      observers.push(observer)
    }
  }

  const update = (nextSource, nextSentence, nextWord = null, exclusions = []) => {
    watch(nextSource)
    spokenEnd = Math.max(spokenEnd, nextSentence?.end ?? 0, nextWord?.end ?? 0)
    if (!validate()) return false
    clear()
    sentence = nextSentence
    word = nextWord
    if (!sentence) return true
    const fragments = new Map()
    for (const { kind } of highlightLayers) {
      const position = kind === 'sentence' ? sentence : word
      if (!position) continue
      for (const mapping of source.mappings) {
        const start = Math.max(position.start, mapping.start)
        const end = Math.min(position.end, mapping.end)
        if (start >= end) continue
        const document = mapping.node.ownerDocument
        const view = document.defaultView
        if (!view?.CSS?.highlights || !view.Highlight) continue
        // The backend resolves Markdown and supplies raw ranges to leave unpainted.
        let pieces = [{ start, end }]
        for (const exclusion of exclusions) {
          if (exclusion.end <= start) continue
          if (exclusion.start >= end) break
          pieces = pieces.flatMap(piece => {
            if (exclusion.end <= piece.start || exclusion.start >= piece.end) return [piece]
            return [
              { start: piece.start, end: Math.min(piece.end, exclusion.start) },
              { start: Math.max(piece.start, exclusion.end), end: piece.end },
            ].filter(part => part.end > part.start)
          })
        }
        for (const piece of pieces) {
          const nodeStart = mapping.nodeStart + piece.start - mapping.start
          const nodeEnd = mapping.nodeStart + piece.end - mapping.start
          const range = document.createRange()
          range.setStart(mapping.node, nodeStart)
          range.setEnd(mapping.node, nodeEnd)
          if (!fragments.has(document)) fragments.set(document, [])
          fragments.get(document).push({ kind, node: mapping.node, start: nodeStart, end: nodeEnd, range })
        }
      }
    }
    for (const [document, entries] of fragments) {
      if (!registries.has(document)) registries.set(document, new Map())
      const registry = registries.get(document)
      // A newer player owns overlapping fragments without clearing other players.
      for (const [other, previous] of registry) {
        registry.set(other, previous.filter(fragment => !entries.some(entry => entry.node === fragment.node
          && entry.start < fragment.end && entry.end > fragment.start)))
      }
      registry.set(owner, entries)
      documents.add(document)
      render(document)
    }
    return true
  }

  const stop = () => {
    clear()
    for (const observer of observers) observer.disconnect()
    observers.length = 0
    source = null
    sentence = null
    word = null
    spokenEnd = 0
  }

  return { update, validate, clear, stop }
}

export default createSpeechHighlight
