const speechChunks = source => {
  const { text } = source
  const chunks = []
  // Keep complete inline links together whenever the token fits in one request.
  const links = [...text.matchAll(/!?\[(?:\\.|[^\]\\])*\]\((?:\\.|[^()\\]|\([^()]*\))*\)/g)]
  let start = 0
  while (start < text.length) {
    const limit = Math.min(start + 4000, text.length)
    let end = limit
    if (limit < text.length) {
      const window = text.slice(start, limit)
      const sentences = [...window.matchAll(/(?:[.!?]["'”’)]*\s+|\n+)/g)]
      const sentence = sentences.at(-1)
      const whitespace = [...window.matchAll(/\s+/g)].at(-1)
      const boundary = [sentence, whitespace].find(match => match && match.index + match[0].length > window.length / 2)
      if (boundary) end = start + boundary.index + boundary[0].length
      const link = links.find(match => match.index < end && match.index + match[0].length > end)
      if (link && link[0].length <= 4000) {
        end = link.index > start ? link.index : link.index + link[0].length
      }
      const last = text.charCodeAt(end - 1)
      const next = text.charCodeAt(end)
      if (last >= 0xD800 && last <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) end -= 1
    }
    chunks.push({ source, start, text: text.slice(start, end) })
    start = end
  }
  return chunks
}

export default speechChunks
