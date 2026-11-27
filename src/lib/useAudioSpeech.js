import { useEffect, useRef, useState } from 'react'
import speechChunks from './speechChunks'
import createSpeechHighlight from './speechHighlight'
import { validateSpeechSegments } from './decodeSpeech'
import './audioSpeech.css'

const idleState = () => ({ status: '', paused: false, currentSentence: null, currentWord: null })

const freezeSources = (input, nextText) => {
  const sources = typeof input === 'string'
    ? [{ sourceId: 'text', text: input }, { sourceId: 'nextText', text: nextText }]
    : input?.sources || []
  return Object.freeze(sources.filter(source => typeof source?.text === 'string' && source.text.trim()).map(source => Object.freeze({
    sourceId: source.sourceId,
    text: source.text,
    mappings: Object.freeze((source.mappings || []).map(mapping => Object.freeze({ ...mapping }))),
  })))
}

const createPlayback = ({ onChange, onInvalid, readingStatus }) => {
  const controller = new AbortController()
  const audio = new Audio()
  const waiting = new Set()
  const highlight = createSpeechHighlight({ onInvalid })
  let url = null
  let cancelPlayback = null
  let startPlayback = null
  let paused = false
  let phase = 'Preparing speech…'
  let currentSentence = null
  let currentWord = null
  let attempt = 0
  let frame = null

  const notify = () => onChange({ paused, status: paused ? 'Paused' : phase, currentSentence, currentWord })

  const cancelFrame = () => {
    if (frame !== null) globalThis.cancelAnimationFrame?.(frame)
    frame = null
  }

  const release = () => {
    attempt += 1
    startPlayback = null
    cancelFrame()
    audio.onplaying = null
    audio.onpause = null
    audio.ontimeupdate = null
    audio.onseeking = null
    audio.onseeked = null
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    if (url) URL.revokeObjectURL(url)
    url = null
    currentSentence = null
    currentWord = null
    highlight.clear()
  }

  const wake = () => {
    for (const resolve of waiting) resolve()
    waiting.clear()
  }

  const waitForResume = () => {
    if (!paused || controller.signal.aborted) return Promise.resolve()
    return new Promise(resolve => waiting.add(resolve))
  }

  const pause = () => {
    if (controller.signal.aborted || paused) return
    paused = true
    attempt += 1
    cancelFrame()
    audio.pause()
    notify()
  }

  const resume = () => {
    if (controller.signal.aborted || !paused) return
    if (!highlight.validate()) return
    paused = false
    notify()
    startPlayback?.()
    wake()
  }

  const stop = () => {
    controller.abort()
    wake()
    if (cancelPlayback) cancelPlayback()
    else release()
    highlight.stop()
  }

  const prepare = () => {
    phase = 'Preparing speech…'
    notify()
  }

  const play = (result, chunk) => new Promise((resolve, reject) => {
    if (controller.signal.aborted) {
      resolve()
      return
    }
    // Legacy synthesizers may still return an untimed Blob.
    const blob = result instanceof Blob ? result : result?.blob
    const segments = result instanceof Blob ? [] : validateSpeechSegments(result?.segments ?? [], chunk.text, result?.duration)
    if (!(blob instanceof Blob)) {
      reject(new Error('Could not prepare speech audio'))
      return
    }
    let settled = false
    const finish = error => {
      if (settled) return
      settled = true
      audio.onended = null
      audio.onerror = null
      cancelPlayback = null
      release()
      notify()
      if (error) reject(error)
      else resolve()
    }
    const updatePosition = () => {
      if (settled || controller.signal.aborted) return
      const time = audio.currentTime
      const segment = segments.find(candidate => time >= candidate.startTime && time < candidate.endTime)
      const word = segment?.words?.find(candidate => time >= candidate.startTime && time < candidate.endTime)
      const position = range => range ? {
        sourceId: chunk.source.sourceId,
        start: chunk.start + range.start,
        end: chunk.start + range.end,
      } : null
      const nextSentence = position(segment)
      const nextWord = position(word)
      const samePosition = (left, right) => left?.sourceId === right?.sourceId && left?.start === right?.start && left?.end === right?.end
      if (samePosition(nextSentence, currentSentence) && samePosition(nextWord, currentWord)) return
      if (!highlight.update(chunk.source, nextSentence, nextWord)) return
      currentSentence = nextSentence
      currentWord = nextWord
      notify()
    }
    const tick = () => {
      frame = null
      if (settled || paused || controller.signal.aborted) return
      updatePosition()
      if (!settled && !paused && !controller.signal.aborted && globalThis.requestAnimationFrame) frame = globalThis.requestAnimationFrame(tick)
    }
    cancelPlayback = () => finish()
    audio.onended = () => finish()
    audio.onerror = () => finish(new Error('Could not play the speech audio'))
    audio.onpause = () => {
      cancelFrame()
      updatePosition()
    }
    audio.ontimeupdate = updatePosition
    audio.onseeking = updatePosition
    audio.onseeked = updatePosition
    audio.onplaying = () => {
      cancelFrame()
      tick()
    }
    if (!highlight.update(chunk.source, null)) return
    url = URL.createObjectURL(blob)
    audio.src = url
    phase = readingStatus
    startPlayback = () => {
      if (settled || paused || controller.signal.aborted) return
      if (audio.ended) {
        finish()
        return
      }
      updatePosition()
      if (settled || controller.signal.aborted) return
      const currentAttempt = ++attempt
      const failed = error => {
        if (settled || paused || controller.signal.aborted || currentAttempt !== attempt) return
        finish(error)
      }
      try {
        audio.play().catch(failed)
      } catch (error) {
        failed(error)
      }
    }
    notify()
    startPlayback()
  })

  return { signal: controller.signal, isPaused: () => paused, prepare, waitForResume, play, pause, resume, stop }
}

const useAudioSpeech = ({ synthesizeSpeech, resetKey, readingStatus = 'Reading…' }) => {
  const playbackRef = useRef(null)
  const [state, setState] = useState(idleState)
  const [error, setError] = useState('')

  useEffect(() => {
    setState(idleState())
    setError('')
    return () => {
      const playback = playbackRef.current
      playbackRef.current = null
      playback?.stop()
    }
  }, [resetKey])

  const pause = () => playbackRef.current?.pause()
  const resume = () => playbackRef.current?.resume()
  const stop = () => {
    const playback = playbackRef.current
    playbackRef.current = null
    playback?.stop()
    setState(idleState())
  }

  const toggle = async (input, { nextText } = {}) => {
    const current = playbackRef.current
    if (current) {
      if (current.isPaused()) current.resume()
      else current.pause()
      return
    }
    const sources = freezeSources(input, nextText)
    if (!sources.length) return
    const playback = createPlayback({
      readingStatus,
      onChange: next => {
        if (playbackRef.current === playback) setState(next)
      },
      onInvalid: () => {
        if (playbackRef.current === playback) stop()
      },
    })
    playbackRef.current = playback
    setError('')
    try {
      playback.prepare()
      // Resolve failures immediately, then report them only in playback order.
      const prepare = chunk => Promise.resolve().then(() => {
        if (playback.signal.aborted) return null
        return synthesizeSpeech(chunk.text, { signal: playback.signal })
      }).then(
        result => ({ result }),
        error => ({ error }),
      )
      const chunks = sources.flatMap(speechChunks).filter(chunk => chunk.text.trim())
      let pending = prepare(chunks[0])
      for (const [index, chunk] of chunks.entries()) {
        await playback.waitForResume()
        if (playback.signal.aborted) return
        playback.prepare()
        const prepared = await pending
        await playback.waitForResume()
        if (playback.signal.aborted) return
        if (prepared.error) throw prepared.error
        // Only the active chunk supplies timing. Keep one upcoming request ready.
        pending = index + 1 < chunks.length ? prepare(chunks[index + 1]) : null
        await playback.play(prepared.result, chunk)
        if (playback.signal.aborted) return
      }
    } catch (failure) {
      if (playbackRef.current === playback && !playback.signal.aborted) {
        setError(failure.message || 'Could not read the text')
      }
    } finally {
      playback.stop()
      if (playbackRef.current === playback) {
        playbackRef.current = null
        setState(idleState())
      }
    }
  }

  return { toggle, pause, resume, stop, active: Boolean(state.status), ...state, error }
}

export default useAudioSpeech
