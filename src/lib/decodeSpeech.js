const invalid = () => new Error('Invalid aligned speech response')

const validateSpeechExclusions = (ranges, text) => {
  if (!Array.isArray(ranges)) throw invalid()
  let previousEnd = 0
  return ranges.map(range => {
    if (!range) throw invalid()
    const { start, end } = range
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < previousEnd || end <= start || end > text.length) throw invalid()
    previousEnd = end
    return { start, end }
  })
}

const validateSpeechSegments = (segments, text, duration = Infinity) => {
  if (!Array.isArray(segments)) throw invalid()
  let previousEnd = 0
  let previousTime = 0
  return segments.map(segment => {
    if (!segment) throw invalid()
    const { start, end, startTime, endTime } = segment
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < previousEnd || end <= start || end > text.length
      || !Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime < previousTime
      || endTime <= startTime || endTime > duration) throw invalid()
    previousEnd = end
    previousTime = endTime
    const sentence = { start, end, startTime, endTime }
    if (!Object.prototype.hasOwnProperty.call(segment, 'words')) return sentence
    if (!Array.isArray(segment.words)) throw invalid()
    let previousWordEnd = start
    let previousWordTime = startTime
    const words = segment.words.map(word => {
      if (!word) throw invalid()
      const { start: wordStart, end: wordEnd, startTime: wordStartTime, endTime: wordEndTime } = word
      if (!Number.isInteger(wordStart) || !Number.isInteger(wordEnd)
        || wordStart < previousWordEnd || wordEnd <= wordStart || wordEnd > end
        || !Number.isFinite(wordStartTime) || !Number.isFinite(wordEndTime)
        || wordStartTime < previousWordTime || wordEndTime <= wordStartTime || wordEndTime > endTime) throw invalid()
      previousWordEnd = wordEnd
      previousWordTime = wordEndTime
      return { start: wordStart, end: wordEnd, startTime: wordStartTime, endTime: wordEndTime }
    })
    return { ...sentence, words }
  })
}

const decodeSpeech = (result, text) => {
  if (!result || result.mimeType !== 'audio/wav' || typeof result.audio !== 'string'
    || !Number.isFinite(result.duration) || result.duration < 0) throw invalid()
  const segments = validateSpeechSegments(result.segments, text, result.duration)
  const highlightExclusions = validateSpeechExclusions(result.highlightExclusions ?? [], text)
  if (result.nextCursor !== undefined && result.nextCursor !== null
    && (!Number.isSafeInteger(result.nextCursor) || result.nextCursor < 1)) throw invalid()
  let decoded
  try {
    decoded = atob(result.audio)
  } catch {
    throw invalid()
  }
  if (decoded.length < 12 || decoded.slice(0, 4) !== 'RIFF' || decoded.slice(8, 12) !== 'WAVE') throw invalid()
  const bytes = Uint8Array.from(decoded, character => character.charCodeAt(0))
  return {
    blob: new Blob([bytes], { type: result.mimeType }),
    segments,
    highlightExclusions,
    duration: result.duration,
    ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor }),
    ...(result.wordTiming === undefined ? {} : { wordTiming: result.wordTiming }),
  }
}

export { validateSpeechSegments, validateSpeechExclusions }
export default decodeSpeech
