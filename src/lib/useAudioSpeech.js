import { useEffect, useRef, useState } from 'react'
import { prepareSpeechLinks } from '../../../services/voice/speechLinks.mjs'
import { prepareSpeechMarkdown } from '../../../services/voice/speechMarkdown.mjs'

const speechChunks = text => {
  const chunks = []
  let remaining = prepareSpeechMarkdown(prepareSpeechLinks(text)).trim()
  while (remaining) {
    // 4000 UTF-16 units also stay below the 16000-byte UTF-8 limit.
    let end = Math.min(remaining.length, 4000)
    if (end < remaining.length) {
      const boundary = remaining.slice(0, end).search(/\s+\S*$/)
      if (boundary > end / 2) end = boundary
      // Never separate a label from its canonical link marker.
      for (const match of remaining.matchAll(/\[(?:\\.|[^\]\\])*\]\(speech-link\)/g)) {
        if (match.index >= end) break
        if (match.index + match[0].length > end) {
          end = match.index || match[0].length
          break
        }
      }
      const last = remaining.charCodeAt(end - 1)
      if (last >= 0xD800 && last <= 0xDBFF) end -= 1
    }
    chunks.push(remaining.slice(0, end))
    remaining = remaining.slice(end).trimStart()
  }
  return chunks
}

const createPlayback = ({ onChange, readingStatus }) => {
  const controller = new AbortController()
  const audio = new Audio()
  const waiting = new Set()
  let url = null
  let cancelPlayback = null
  let startPlayback = null
  let paused = false
  let phase = 'Preparing speech…'
  let attempt = 0

  const notify = () => onChange({ paused, status: paused ? 'Paused' : phase })

  const release = () => {
    attempt += 1
    startPlayback = null
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    if (url) URL.revokeObjectURL(url)
    url = null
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
    audio.pause()
    notify()
  }

  const resume = () => {
    if (controller.signal.aborted || !paused) return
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
  }

  const prepare = () => {
    phase = 'Preparing speech…'
    notify()
  }

  const play = blob => new Promise((resolve, reject) => {
    if (controller.signal.aborted) {
      resolve()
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
      if (error) reject(error)
      else resolve()
    }
    cancelPlayback = () => finish()
    audio.onended = () => finish()
    audio.onerror = () => finish(new Error('Could not play the speech audio'))
    url = URL.createObjectURL(blob)
    audio.src = url
    phase = readingStatus
    startPlayback = () => {
      if (settled || paused || controller.signal.aborted) return
      // An ended event can still be queued when the user resumes.
      if (audio.ended) {
        finish()
        return
      }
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
  const [state, setState] = useState({ status: '', paused: false })
  const [error, setError] = useState('')

  useEffect(() => {
    setState({ status: '', paused: false })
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
    setState({ status: '', paused: false })
  }

  const toggle = async (text, { nextText } = {}) => {
    const current = playbackRef.current
    if (current) {
      if (current.isPaused()) current.resume()
      else current.pause()
      return
    }
    if (!text?.trim()) return
    const playback = createPlayback({
      readingStatus,
      onChange: next => {
        if (playbackRef.current === playback) setState(next)
      },
    })
    const streams = []
    playbackRef.current = playback
    setError('')
    try {
      playback.prepare()
      // Handle prefetched failures immediately, then report them in playback order.
      const prepare = chunk => Promise.resolve().then(() => {
        if (playback.signal.aborted) return null
        return synthesizeSpeech(chunk, { signal: playback.signal })
      }).then(
        blob => ({ blob }),
        error => ({ error }),
      )
      for (const section of [text, nextText]) {
        if (!section?.trim()) continue
        const chunks = speechChunks(section)
        streams.push({ chunks, pending: prepare(chunks[0]) })
      }
      for (const stream of streams) {
        for (const [index, chunk] of stream.chunks.entries()) {
          await playback.waitForResume()
          if (playback.signal.aborted) return
          playback.prepare()
          // Keep at most one prepared chunk per stream, never the whole recording.
          const request = index === 0 ? stream.pending : prepare(chunk)
          stream.pending = null
          const result = await request
          await playback.waitForResume()
          if (playback.signal.aborted) return
          if (result.error) throw result.error
          await playback.play(result.blob)
          if (playback.signal.aborted) return
        }
      }
    } catch (failure) {
      if (playbackRef.current === playback && !playback.signal.aborted) {
        setError(failure.message || 'Could not read the text')
      }
    } finally {
      streams.length = 0
      playback.stop()
      if (playbackRef.current === playback) {
        playbackRef.current = null
        setState({ status: '', paused: false })
      }
    }
  }

  return { toggle, pause, resume, stop, active: Boolean(state.status), ...state, error }
}

export default useAudioSpeech
