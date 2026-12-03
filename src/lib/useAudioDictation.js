import { useCallback, useLayoutEffect, useRef, useState } from 'react'

const MAX_AUDIO_BYTES = 23 * 1000 * 1000
const ROTATE_AFTER_MS = 150 * 1000
const ROTATE_AUDIO_BYTES = 18 * 1000 * 1000
const OVERLAP_MS = 1200
const START_TIMEOUT_MS = 10000
const STOP_TIMEOUT_MS = 10000
const REQUEST_TIMEOUT_MS = 180000
const IDLE_MICROPHONE_MS = 30000
const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
const IDLE = { recording: false, pending: false, recoverable: false, retryable: false, hasText: false, downloads: [], status: '', error: '' }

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

const createMicrophonePreparation = () => {
  const idle = { stream: null, trackEnded: null }
  let idleTimer = null
  let pending = null
  let generation = 0

  const releaseIdle = () => {
    clearTimeout(idleTimer)
    idleTimer = null
    stopTracks(idle)
  }

  const discard = () => {
    generation += 1
    releaseIdle()
    // Keep the pending request until it settles: getUserMedia cannot be aborted.
  }

  const acquire = async (isCurrent) => {
    const requestedGeneration = generation
    while (isCurrent() && requestedGeneration === generation) {
      if (idle.stream) {
        const tracks = idle.stream.getAudioTracks()
        if (tracks.length && tracks.every((track) => track.readyState === 'live')) return idle.stream
        releaseIdle()
      }
      if (!pending) {
        const request = { generation, promise: null }
        pending = request
        request.promise = Promise.resolve().then(async () => {
          try {
            if (request.generation !== generation) return
            const stream = await window.navigator.mediaDevices.getUserMedia({ audio: true })
            if (request.generation !== generation) {
              stopTracks({ stream })
              return
            }
            const tracks = stream.getAudioTracks()
            if (!tracks.length || tracks.some((track) => track.readyState !== 'live')) {
              stopTracks({ stream })
              throw Object.assign(new Error('The microphone disconnected.'), { name: 'NotReadableError' })
            }
            idle.stream = stream
            idle.trackEnded = releaseIdle
            tracks.forEach((track) => track.addEventListener('ended', idle.trackEnded))
            idleTimer = setTimeout(releaseIdle, IDLE_MICROPHONE_MS)
          } finally {
            if (pending === request) pending = null
          }
        })
      }
      const request = pending
      try {
        await request.promise
      } catch (error) {
        if (isCurrent() && requestedGeneration === generation && request.generation === generation) throw error
      }
      // A new click waits for a discarded request, then acquires its own stream.
    }
    return null
  }

  const prepare = async (isCurrent) => {
    const requestedGeneration = generation
    if (!isCurrent() || !window.navigator.permissions?.query) return
    try {
      const permission = await window.navigator.permissions.query({ name: 'microphone' })
      if (permission.state !== 'granted' || !isCurrent() || requestedGeneration !== generation) return
      if (pending && pending.generation !== generation) return
      await acquire(isCurrent)
    } catch {
      // Preparation is optional. A click reports permission and device errors.
    }
  }

  const take = async (isCurrent) => {
    const requestedGeneration = generation
    const stream = await acquire(isCurrent)
    if (!stream || !isCurrent() || requestedGeneration !== generation || idle.stream !== stream) return null
    clearTimeout(idleTimer)
    idleTimer = null
    stream.getAudioTracks().forEach((track) => track.removeEventListener('ended', idle.trackEnded))
    idle.stream = null
    idle.trackEnded = null
    return stream
  }

  return { prepare, take, discard }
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
  operation.failed.forEach((chunk) => {
    if (chunk.url) URL.revokeObjectURL(chunk.url)
  })
  operation.failed.clear()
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
  const stopAction = useRef(null)
  const microphone = useRef(null)
  if (!microphone.current) microphone.current = createMicrophonePreparation()

  const cancel = useCallback(() => {
    const operation = active.current
    active.current = null
    microphone.current.discard()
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

  const interrupt = useCallback(() => {
    const operation = active.current
    if (!operation) return
    operation.allowAutoSubmit = false
    operation.delivery = null
    stopAction.current?.(operation)
  }, [])

  const prepareMicrophone = useCallback(() => {
    const preparedScope = scope.current
    if (!enabled || !preparedScope || preparedScope.scopeKey !== scopeKey || preparedScope.contextKey !== contextKey || unavailableReason()) return
    void microphone.current.prepare(() => scope.current === preparedScope && !active.current && document.visibilityState !== 'hidden')
  }, [enabled, scopeKey, contextKey])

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

  const assemble = (operation) => {
    let text = ''
    let previousHasText = false
    for (let index = 0; index < operation.nextChunk; index += 1) {
      const result = operation.results.get(index)
      text = mergeTranscript(text, result?.text || '', result?.overlapsPrevious && previousHasText)
      previousHasText = Boolean(result?.text)
    }
    return text
  }

  const showRecovery = (operation, error) => {
    operation.phase = 'recovery'
    operation.delivery = null
    operation.allowAutoSubmit = false
    const failed = Array.from(operation.failed.values()).sort((left, right) => left.index - right.index)
    const downloads = failed.filter((chunk) => chunk.audio?.size).map((chunk) => {
      if (!chunk.url) chunk.url = URL.createObjectURL(chunk.audio)
      const extension = chunk.audio.type.includes('mp4') ? 'm4a' : chunk.audio.type.includes('webm') ? 'webm' : 'bin'
      return { url: chunk.url, name: `recording-${operation.id}-part-${chunk.index + 1}.${extension}`, part: chunk.index + 1 }
    })
    setState({ ...IDLE, recoverable: true, retryable: failed.some((chunk) => chunk.retryable),
      hasText: Boolean(operation.text), downloads, status: 'Recording kept. Retry or save the audio before leaving this page.', error })
  }

  const complete = (operation, useAvailable = false) => {
    if (!isCurrent(operation) || operation.completed || operation.phase !== 'stopping') return
    if (operation.recorders.size || operation.pending) return
    operation.text = assemble(operation)
    const error = [...operation.errors, ...Array.from(operation.failed.values(), (chunk) => chunk.error)].join(' ')
    if (operation.failed.size && !useAvailable) {
      showRecovery(operation, error)
      return
    }
    if (!operation.text) {
      finish(operation, error || 'No speech was detected. Try recording again.')
      return
    }
    operation.completed = true
    try {
      callback.current?.(operation.text, error ? null : operation.delivery, { autoSubmit: operation.allowAutoSubmit && !error })
    } catch {
      if (!isCurrent(operation)) return
      operation.completed = false
      showRecovery(operation, 'Audio was transcribed, but the text could not be added to the composer.')
      return
    }
    finish(operation, error ? `${error} Available text was added.` : '', error ? 'Transcription partially complete.' : 'Transcription complete.')
  }

  const acceptResult = (operation, chunk, text, error = '') => {
    if (!isCurrent(operation)) return
    if (error) {
      chunk.error = error
      operation.failed.set(chunk.index, chunk)
      operation.allowAutoSubmit = false
      operation.delivery = null
    } else {
      if (chunk.url) URL.revokeObjectURL(chunk.url)
      chunk.url = null
      chunk.audio = null
      operation.failed.delete(chunk.index)
    }
    operation.results.set(chunk.index, { text, overlapsPrevious: chunk.overlapsPrevious })
    operation.pending -= 1
    complete(operation)
  }

  const transcribe = async (operation, chunk, audio) => {
    let text = ''
    let failure = ''
    const controller = new AbortController()
    operation.controllers.add(controller)
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      const response = await transcribeAudio(audio, { signal: controller.signal })
      if (!isCurrent(operation)) return
      if (typeof response?.text !== 'string') {
        failure = 'The transcription server returned an invalid response for an audio segment.'
      } else {
        text = response.text.trim()
      }
    } catch (error) {
      if (!isCurrent(operation)) return
      failure = transcriptionError(error)
    } finally {
      clearTimeout(timeout)
      operation.controllers.delete(controller)
    }
    acceptResult(operation, chunk, text, failure)
  }

  const settleRecorder = (operation, chunk) => {
    if (!isCurrent(operation) || chunk.settled) return
    chunk.settled = true
    detachRecorder(chunk)
    operation.recorders.delete(chunk)
    operation.pending += 1
    const mimeType = chunk.chunks.find((data) => data.type)?.type || chunk.recorder.mimeType
    const audio = new Blob(chunk.chunks, { type: mimeType || 'application/octet-stream' })
    chunk.audio = audio
    chunk.retryable = Boolean(mimeType && audio.size && audio.size < MAX_AUDIO_BYTES)
    chunk.chunks = []
    chunk.bytes = 0
    if (chunk.oversized || audio?.size >= MAX_AUDIO_BYTES) {
      acceptResult(operation, chunk, '', 'One audio segment exceeded the 23 MB limit. Download it to keep the audio.')
    } else if (!mimeType) {
      acceptResult(operation, chunk, '', 'The browser did not identify an audio segment format.')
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
    if (operation.phase === 'recovery') return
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

  useLayoutEffect(() => {
    stopAction.current = stop
  })

  useLayoutEffect(() => {
    window.addEventListener('pagehide', interrupt)
    return () => window.removeEventListener('pagehide', interrupt)
  }, [interrupt])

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
      if (!isCurrent(operation) || chunk.settled || !data?.size) return
      if (chunk.oversized) {
        chunk.chunks.push(data)
        chunk.bytes += data.size
        return
      }
      if (chunk.bytes + data.size >= MAX_AUDIO_BYTES) {
        chunk.oversized = true
        chunk.chunks.push(data)
        chunk.bytes += data.size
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
      const stream = await microphone.current.take(() => isCurrent(operation))
      if (!stream) return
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
    if (operation.phase === 'recovery') return true
    if (!operation.delivery) operation.delivery = delivery
    stop(operation)
    return true
  }

  const retry = () => {
    const operation = active.current
    if (!operation || operation.phase !== 'recovery') return
    const chunks = Array.from(operation.failed.values()).filter((chunk) => chunk.retryable)
    if (!chunks.length) return
    operation.phase = 'stopping'
    operation.pending += chunks.length
    setState({ ...IDLE, pending: true, status: 'Retrying transcription…' })
    chunks.forEach((chunk) => { void transcribe(operation, chunk, chunk.audio) })
  }

  const useAvailable = () => {
    const operation = active.current
    if (!operation || operation.phase !== 'recovery' || !operation.text) return
    operation.phase = 'stopping'
    complete(operation, true)
  }

  const toggle = () => {
    if (!enabled || !scope.current || scope.current.scopeKey !== scopeKey || scope.current.contextKey !== contextKey) return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    const operation = active.current
    if (operation) {
      stop(operation)
      return
    }
    const reason = unavailableReason()
    if (reason) {
      microphone.current.discard()
      setState({ ...IDLE, status: 'Dictation unavailable.', error: reason })
      return
    }
    const next = {
      id: Date.now(),
      scope: scope.current,
      phase: 'permission',
      stream: null,
      mimeType: '',
      trackEnded: null,
      head: null,
      recorders: new Set(),
      controllers: new Set(),
      results: new Map(),
      failed: new Map(),
      errors: new Set(),
      nextChunk: 0,
      pending: 0,
      allowAutoSubmit: true,
      text: '',
      rotating: false,
      overlapTimer: null,
      completed: false,
    }
    active.current = next
    setState({ ...IDLE, pending: true, status: 'Starting microphone…' })
    void start(next)
  }

  return {
    supported,
    ...state,
    status: unsupported ? 'Dictation unavailable.' : state.status,
    error: unsupported || state.error,
    toggle,
    prepareMicrophone,
    finishForSubmit,
    interrupt,
    retry,
    useAvailable,
    discard,
  }
}

export default useAudioDictation
