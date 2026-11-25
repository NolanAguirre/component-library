import { useCallback, useLayoutEffect, useRef, useState } from 'react'

const MAX_AUDIO_BYTES = 23 * 1000 * 1000
const ROTATE_AFTER_MS = 150 * 1000
const ROTATE_AUDIO_BYTES = 18 * 1000 * 1000
const OVERLAP_MS = 1200
const START_TIMEOUT_MS = 10000
const STOP_TIMEOUT_MS = 10000
const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
const IDLE = { recording: false, pending: false, status: '', error: '' }

const unavailableReason = () => {
  if (typeof window === 'undefined') return 'Audio dictation requires a browser.'
  if (!window.isSecureContext) return 'Microphone access requires HTTPS or localhost.'
  if (!window.navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder !== 'function') {
    return 'This browser does not support audio dictation. Try a browser with microphone recording support.'
  }
  return ''
}

const permissionError = (error) => {
  if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') {
    return 'Microphone access was denied. Allow microphone access in your browser and try again.'
  }
  if (error?.name === 'SecurityError') return 'Microphone access is blocked by browser security settings.'
  if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') return 'No microphone was found. Connect a microphone and try again.'
  if (error?.name === 'NotReadableError' || error?.name === 'TrackStartError') return 'The microphone is unavailable or in use. Check your device and try again.'
  if (error?.name === 'OverconstrainedError') return 'The microphone cannot provide usable audio. Try another microphone.'
  if (error?.name === 'AbortError') return 'Microphone access was interrupted. Try again.'
  return 'Could not access the microphone. Check your browser permissions and device.'
}

const stopTracks = (operation) => {
  operation.stream?.getTracks().forEach((track) => {
    if (operation.trackEnded) track.removeEventListener('ended', operation.trackEnded)
    try {
      track.stop()
    } catch {
      // Continue releasing the remaining tracks if a device has already gone away.
    }
  })
  operation.stream = null
}

const detachRecorder = (chunk) => {
  clearTimeout(chunk.startTimer)
  clearTimeout(chunk.rotateTimer)
  clearTimeout(chunk.stopTimer)
  chunk.recorder.onstart = null
  chunk.recorder.ondataavailable = null
  chunk.recorder.onstop = null
  chunk.recorder.onerror = null
}

const release = (operation) => {
  if (!operation) return
  clearTimeout(operation.overlapTimer)
  operation.controllers.forEach((controller) => controller.abort())
  operation.controllers.clear()
  operation.recorders.forEach((chunk) => {
    detachRecorder(chunk)
    chunk.chunks = []
    try {
      if (chunk.recorder.state !== 'inactive') chunk.recorder.stop()
    } catch {
      // Release the tracks even if a recorder has already failed.
    }
  })
  operation.recorders.clear()
  operation.results.clear()
  operation.text = ''
  operation.head = null
  stopTracks(operation)
}

const transcriptWords = (text) => {
  return Array.from(text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu), (match) => ({
    word: match[0].normalize('NFKC').toLowerCase().replaceAll('’', "'"),
    end: match.index + match[0].length,
  }))
}

const mergeTranscript = (previous, next, overlapsPrevious) => {
  if (!previous) return next
  if (!next) return previous
  let remainder = next
  if (overlapsPrevious) {
    const suffix = transcriptWords(previous.slice(-2000)).slice(-24)
    const prefix = transcriptWords(next.slice(0, 2000)).slice(0, 24)
    for (let length = Math.min(suffix.length, prefix.length); length >= 2; length -= 1) {
      const matches = prefix.slice(0, length).every((token, index) => token.word === suffix[suffix.length - length + index].word)
      // A single word or two short words are too ambiguous to remove safely.
      if (!matches || (length === 2 && prefix[0].word.length + prefix[1].word.length < 10)) continue
      remainder = next.slice(prefix[length - 1].end).replace(/^[\s\p{P}]+/u, '')
      break
    }
  }
  return remainder ? `${previous} ${remainder}` : previous
}

const transcriptionError = (error) => {
  if (error?.status === 413) return 'One audio segment exceeded the transcription server size limit.'
  if (error?.name === 'AbortError') return 'One audio segment could not finish transcribing.'
  if (typeof error?.body?.error === 'string' && error.body.error.trim()) return error.body.error
  return 'Could not transcribe an audio segment. Check your connection and try again.'
}

const useAudioDictation = ({ scopeKey, contextKey, enabled = true, transcribeAudio, onFinal }) => {
  const unsupported = unavailableReason()
  const supported = !unsupported
  const [state, setState] = useState(IDLE)
  const active = useRef(null)
  const scope = useRef(null)
  const callback = useRef(null)

  const cancel = useCallback(() => {
    const operation = active.current
    active.current = null
    release(operation)
  }, [])

  useLayoutEffect(() => {
    scope.current = enabled ? { scopeKey, contextKey } : null
    setState(IDLE)
    return () => {
      scope.current = null
      callback.current = null
      cancel()
    }
  }, [scopeKey, contextKey, enabled, transcribeAudio, cancel])

  useLayoutEffect(() => {
    callback.current = onFinal
  }, [onFinal, scopeKey, contextKey, enabled, transcribeAudio])

  const discard = useCallback(() => {
    cancel()
    if (scope.current) setState(IDLE)
  }, [cancel])

  const isCurrent = (operation) => scope.current === operation.scope && active.current === operation

  const finish = (operation, error = '', status = '') => {
    if (!isCurrent(operation)) return
    cancel()
    setState({ ...IDLE, status: status || (error ? 'Dictation failed.' : ''), error })
  }

  const addError = (operation, message) => {
    // Keep repeated device or network errors bounded for long sessions.
    if (operation.errors.size < 4) operation.errors.add(message)
  }

  const complete = (operation) => {
    if (!isCurrent(operation) || operation.completed || operation.phase !== 'stopping') return
    if (operation.recorders.size || operation.pending) return
    operation.completed = true
    const error = Array.from(operation.errors).join(' ')
    if (!operation.text) {
      finish(operation, error || 'No speech was detected. Try recording again.')
      return
    }
    try {
      callback.current?.(operation.text, operation.delivery)
    } catch {
      finish(operation, 'Audio was transcribed, but the text could not be added to the composer.')
      return
    }
    finish(operation, error ? `${error} Available text was added.` : '', error ? 'Transcription partially complete.' : 'Transcription complete.')
  }

  const acceptResult = (operation, chunk, text) => {
    if (!isCurrent(operation)) return
    operation.results.set(chunk.index, { text, overlapsPrevious: chunk.overlapsPrevious })
    operation.pending -= 1
    while (operation.results.has(operation.nextResult)) {
      const result = operation.results.get(operation.nextResult)
      operation.results.delete(operation.nextResult)
      operation.text = mergeTranscript(operation.text, result.text, result.overlapsPrevious && operation.previousHasText)
      operation.previousHasText = Boolean(result.text)
      operation.nextResult += 1
    }
    complete(operation)
  }

  const transcribe = async (operation, chunk, audio) => {
    let text = ''
    const controller = new AbortController()
    operation.controllers.add(controller)
    try {
      const response = await transcribeAudio(audio, { signal: controller.signal })
      if (!isCurrent(operation)) return
      if (typeof response?.text !== 'string') {
        addError(operation, 'The transcription server returned an invalid response for an audio segment.')
      } else {
        text = response.text.trim()
      }
    } catch (error) {
      if (!isCurrent(operation)) return
      addError(operation, transcriptionError(error))
    } finally {
      operation.controllers.delete(controller)
    }
    acceptResult(operation, chunk, text)
  }

  const settleRecorder = (operation, chunk) => {
    if (!isCurrent(operation) || chunk.settled) return
    chunk.settled = true
    detachRecorder(chunk)
    operation.recorders.delete(chunk)
    operation.pending += 1
    const mimeType = chunk.chunks.find((data) => data.type)?.type || chunk.recorder.mimeType
    const audio = !chunk.oversized && mimeType ? new Blob(chunk.chunks, { type: mimeType }) : null
    chunk.chunks = []
    chunk.bytes = 0
    if (chunk.oversized || audio?.size >= MAX_AUDIO_BYTES) {
      addError(operation, 'One audio segment exceeded the 23 MB limit and could not be transcribed.')
      acceptResult(operation, chunk, '')
    } else if (!mimeType) {
      addError(operation, 'The browser did not identify an audio segment format.')
      acceptResult(operation, chunk, '')
    } else if (!audio.size) {
      acceptResult(operation, chunk, '')
    } else {
      void transcribe(operation, chunk, audio)
    }
  }

  const stopRecorder = (operation, chunk) => {
    if (chunk.settled || chunk.stopRequested) return
    chunk.stopRequested = true
    clearTimeout(chunk.rotateTimer)
    clearTimeout(chunk.startTimer)
    // Inactive recorders can still have their last data and stop events queued.
    chunk.stopTimer = setTimeout(() => {
      if (!isCurrent(operation) || chunk.settled) return
      stop(operation, 'The browser could not finish an audio segment. Some audio may be missing.')
      settleRecorder(operation, chunk)
    }, STOP_TIMEOUT_MS)
    try {
      if (chunk.recorder.state !== 'inactive') chunk.recorder.stop()
    } catch {
      stop(operation, 'Could not finish an audio segment. Some audio may be missing.')
      settleRecorder(operation, chunk)
    }
  }

  const stop = (operation, error = '') => {
    if (!isCurrent(operation) || operation.completed) return
    if (error) addError(operation, error)
    if (operation.phase === 'permission') {
      finish(operation, error)
      return
    }
    operation.phase = 'stopping'
    clearTimeout(operation.overlapTimer)
    setState({ ...IDLE, pending: true, status: 'Finishing transcription…' })
    Array.from(operation.recorders).forEach((chunk) => stopRecorder(operation, chunk))
    stopTracks(operation)
    complete(operation)
  }

  const rotate = (operation, previous) => {
    if (!isCurrent(operation) || operation.phase !== 'recording' || operation.rotating || operation.head !== previous) return
    operation.rotating = true
    try {
      createRecorder(operation, previous)
    } catch {
      stop(operation, 'Could not continue audio recording. Available audio is being transcribed.')
    }
  }

  const createRecorder = (operation, previous = null) => {
    const Recorder = window.MediaRecorder
    const options = { audioBitsPerSecond: 128000 }
    if (operation.mimeType) options.mimeType = operation.mimeType
    const recorder = new Recorder(operation.stream, options)
    const chunk = {
      recorder,
      index: operation.nextChunk,
      chunks: [],
      bytes: 0,
      settled: false,
      stopRequested: false,
      oversized: false,
      overlapsPrevious: Boolean(previous && previous.recorder.state === 'recording'),
      startTimer: null,
      rotateTimer: null,
      stopTimer: null,
    }
    operation.nextChunk += 1
    operation.recorders.add(chunk)
    operation.head = chunk
    recorder.onstart = () => {
      clearTimeout(chunk.startTimer)
      if (!isCurrent(operation) || chunk.settled || chunk.stopRequested || operation.phase === 'stopping') return
      operation.phase = 'recording'
      chunk.overlapsPrevious = Boolean(previous && !previous.settled && !previous.stopRequested)
      chunk.rotateTimer = setTimeout(() => rotate(operation, chunk), ROTATE_AFTER_MS)
      if (previous) {
        // The replacement must emit start before the old recorder's overlap begins.
        operation.overlapTimer = setTimeout(() => {
          if (!isCurrent(operation) || operation.phase !== 'recording') return
          stopRecorder(operation, previous)
          operation.rotating = false
          if (chunk.bytes >= ROTATE_AUDIO_BYTES) rotate(operation, chunk)
        }, OVERLAP_MS)
      }
      setState({ ...IDLE, recording: true, status: 'Recording… Stop to finish transcription.' })
    }
    recorder.ondataavailable = ({ data }) => {
      if (!isCurrent(operation) || chunk.settled || chunk.oversized || !data?.size) return
      if (chunk.bytes + data.size >= MAX_AUDIO_BYTES) {
        chunk.oversized = true
        chunk.chunks = []
        chunk.bytes = 0
        stop(operation, 'An audio segment reached the 23 MB limit. Some audio may be missing.')
        return
      }
      chunk.bytes += data.size
      chunk.chunks.push(data)
      if (chunk.bytes >= ROTATE_AUDIO_BYTES && !chunk.stopRequested) rotate(operation, chunk)
    }
    recorder.onerror = () => {
      stop(operation, 'Audio recording was interrupted. Some audio may be missing.')
    }
    recorder.onstop = () => {
      const unexpected = !chunk.stopRequested
      settleRecorder(operation, chunk)
      if (unexpected) stop(operation, 'Audio recording stopped unexpectedly. Available audio was kept.')
    }
    chunk.startTimer = setTimeout(() => {
      stop(operation, 'The browser could not start an audio segment. Available audio is being transcribed.')
    }, START_TIMEOUT_MS)
    try {
      recorder.start(250)
    } catch (error) {
      // A failed start will not emit stop, so resolve its position in the sequence.
      chunk.stopRequested = true
      settleRecorder(operation, chunk)
      throw error
    }
  }

  const start = async (operation) => {
    try {
      const stream = await window.navigator.mediaDevices.getUserMedia({ audio: true })
      operation.stream = stream
      if (!isCurrent(operation)) {
        stopTracks(operation)
        return
      }
      operation.phase = 'starting'
      const tracks = stream.getAudioTracks()
      if (!tracks.length || tracks.some((track) => track.readyState !== 'live')) {
        finish(operation, 'The microphone disconnected before recording started. Reconnect it and try again.')
        return
      }
      const Recorder = window.MediaRecorder
      operation.mimeType = typeof Recorder.isTypeSupported === 'function'
        ? AUDIO_TYPES.find((type) => Recorder.isTypeSupported(type))
        : ''
      operation.trackEnded = () => {
        stop(operation, 'The microphone disconnected or access was revoked. Available audio was kept.')
      }
      tracks.forEach((track) => track.addEventListener('ended', operation.trackEnded))
      createRecorder(operation)
    } catch (error) {
      if (operation.phase === 'permission') {
        finish(operation, permissionError(error))
      } else {
        stop(operation, 'Could not start audio recording. Check your microphone or try another browser.')
      }
    }
  }

  const finishForSubmit = (delivery) => {
    const operation = active.current
    if (!operation) return false
    if (!operation.delivery) operation.delivery = delivery
    stop(operation)
    return true
  }

  const toggle = () => {
    if (!enabled || !scope.current || scope.current.scopeKey !== scopeKey || scope.current.contextKey !== contextKey) return
    const operation = active.current
    if (operation) {
      stop(operation)
      return
    }
    const reason = unavailableReason()
    if (reason) {
      setState({ ...IDLE, status: 'Dictation unavailable.', error: reason })
      return
    }
    const next = {
      scope: scope.current,
      phase: 'permission',
      stream: null,
      mimeType: '',
      trackEnded: null,
      head: null,
      recorders: new Set(),
      controllers: new Set(),
      results: new Map(),
      errors: new Set(),
      nextChunk: 0,
      nextResult: 0,
      pending: 0,
      previousHasText: false,
      text: '',
      rotating: false,
      overlapTimer: null,
      completed: false,
    }
    active.current = next
    setState({ ...IDLE, pending: true, status: 'Waiting for microphone permission…' })
    void start(next)
  }

  return {
    supported,
    ...state,
    status: unsupported ? 'Dictation unavailable.' : state.status,
    error: unsupported || state.error,
    toggle,
    finishForSubmit,
    discard,
  }
}

export default useAudioDictation
