import { Children, cloneElement, useEffect, useState, useRef } from 'react'
import MediaMagnifier from '../MediaMagnifier/mediaMagnifier'
import './styles.css'

// ── Icons (internal) ────────────────────────────────────────

const PlayIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none">
    <circle cx="12" cy="12" r="10" fill="#000000" opacity="0.55" />
    <polygon points="10 8 16 12 10 16 10 8" />
  </svg>
)

const AudioIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M9 18V5l12-2v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="18" cy="16" r="3" />
  </svg>
)

const DocumentIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <path d="M14 2v6h6" />
    <path d="M8 13h8" />
    <path d="M8 17h5" />
  </svg>
)

const FullscreenEnterIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polyline points="4 9 4 4 9 4" />
    <polyline points="20 9 20 4 15 4" />
    <polyline points="4 15 4 20 9 20" />
    <polyline points="20 15 20 20 15 20" />
  </svg>
)

const FullscreenExitIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polyline points="9 4 9 9 4 9" />
    <polyline points="15 4 15 9 20 9" />
    <polyline points="9 20 9 15 4 15" />
    <polyline points="15 20 15 15 20 15" />
  </svg>
)

const PreviousEpisodeIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <polygon points="18 5 8 12 18 19 18 5" />
    <rect x="4" y="5" width="2.5" height="14" />
  </svg>
)

const NextEpisodeIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <polygon points="6 5 16 12 6 19 6 5" />
    <rect x="17.5" y="5" width="2.5" height="14" />
  </svg>
)

const PlaybackPlayIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <polygon points="7 4 20 12 7 20 7 4" />
  </svg>
)

const PauseIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <rect x="6" y="4" width="4" height="16" />
    <rect x="14" y="4" width="4" height="16" />
  </svg>
)

const VolumeIcon = ({ muted }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" />
    {muted ? (
      <>
        <line x1="23" y1="9" x2="17" y2="15" />
        <line x1="17" y1="9" x2="23" y2="15" />
      </>
    ) : (
      <>
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
        <path d="M18.5 5.5a9 9 0 0 1 0 13" />
      </>
    )}
  </svg>
)

const SkipIcon = ({ direction }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {direction === 'back' ? (
      <>
        <path d="M3 12a9 9 0 1 0 3-6.7" />
        <polyline points="3 3 3 9 9 9" />
      </>
    ) : (
      <>
        <path d="M21 12a9 9 0 1 1-3-6.7" />
        <polyline points="21 3 21 9 15 9" />
      </>
    )}
    <text x="12" y="15.5" textAnchor="middle" fontSize="8" fontWeight="700" fill="currentColor" stroke="none">10</text>
  </svg>
)

const PlaceholderIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <path d="M21 15l-5-5L5 21" />
  </svg>
)

// ── Per-type renderers (internal) ───────────────────────────

const isGif = (src, extension) => {
  if (extension) return extension.toLowerCase() === 'gif'
  if (!src) return false
  return /\.gif(\?|#|$)/i.test(src)
}

const MediaImage = ({ src, extension, variant, magnify = true }) => {
  if (!src) {
    return (
      <div className="media__placeholder">
        <PlaceholderIcon />
      </div>
    )
  }

  return (
    <>
      <img
        src={src}
        alt=""
        className="media__image"
        loading={variant === 'full' ? 'eager' : 'lazy'}
        decoding="async"
      />
      {variant === 'full' && magnify && (
        <MediaMagnifier src={src} {...(typeof magnify === 'object' ? magnify : {})} />
      )}
      {variant !== 'full' && isGif(src, extension) && (
        <div className="media__overlay">
          <PlayIcon />
        </div>
      )}
    </>
  )
}

const SKIP_SECONDS = 10
const CHROME_IDLE_MS = 7000

const isTyping = (target) => {
  const tag = target?.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable
}

const canHover = () => window.matchMedia('(hover: hover)').matches

const formatTime = (value) => {
  if (!Number.isFinite(value) || value < 0) return '0:00'
  const total = Math.floor(value)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}

const getPlaybackError = (error) => {
  return error?.name === 'NotAllowedError'
    ? 'Tap play on this player to allow playback, then try again.'
    : error?.message || 'Unable to play this media.'
}

const useMediaPlayback = (elementRef, src, variant, playbackCommand, onPlaybackState, onPlaybackResult) => {
  const callbacksRef = useRef({ onPlaybackState, onPlaybackResult })
  callbacksRef.current = { onPlaybackState, onPlaybackResult }
  const commandRef = useRef(playbackCommand)
  commandRef.current = playbackCommand
  const handledRef = useRef(new Set())
  const sequenceRef = useRef(null)
  const statusRef = useRef({ buffering: false, error: null, playing: false })
  const publishRef = useRef(() => {})

  const reportError = (error) => {
    statusRef.current.error = getPlaybackError(error)
    statusRef.current.buffering = false
    publishRef.current()
  }

  useEffect(() => {
    const element = elementRef.current
    if (!element || variant !== 'full') return undefined
    statusRef.current = { buffering: false, error: null, playing: false }
    const publish = () => {
      callbacksRef.current.onPlaybackState?.({
        currentTime: Number.isFinite(element.currentTime) ? element.currentTime : 0,
        duration: Number.isFinite(element.duration) ? element.duration : 0,
        paused: element.paused,
        buffering: statusRef.current.buffering,
        ended: element.ended,
        error: statusRef.current.error,
      })
    }
    publishRef.current = publish
    const onEvent = (event) => {
      const status = statusRef.current
      if (['waiting', 'stalled', 'seeking', 'loadstart'].includes(event.type)) {
        status.buffering = true
        status.playing = false
      }
      if (['playing', 'canplay', 'seeked', 'pause', 'ended', 'error', 'emptied'].includes(event.type)) status.buffering = false
      if (['pause', 'ended', 'error', 'emptied'].includes(event.type)) status.playing = false
      if (['playing', 'loadstart', 'emptied'].includes(event.type)) status.error = null
      if (event.type === 'playing') status.playing = true
      if (event.type === 'error') status.error = element.error?.message || 'Unable to load this media.'
      publish()
    }
    const events = ['play', 'playing', 'pause', 'ended', 'waiting', 'stalled', 'seeking', 'seeked', 'loadedmetadata', 'durationchange', 'canplay', 'error', 'emptied', 'loadstart']
    events.forEach((event) => element.addEventListener(event, onEvent))
    let lastHeartbeat = Date.now()
    const timer = setInterval(() => {
      const now = Date.now()
      if (now - lastHeartbeat < (element.paused ? 3000 : 1000)) return
      lastHeartbeat = now
      publish()
    }, 1000)
    publish()
    return () => {
      events.forEach((event) => element.removeEventListener(event, onEvent))
      clearInterval(timer)
      publishRef.current = () => {}
    }
  }, [elementRef, src, variant])

  useEffect(() => {
    const command = commandRef.current
    if (!command || handledRef.current.has(command.id)) return undefined
    const element = elementRef.current
    let active = true
    let started = false
    let finished = false
    let timer
    let cancelWait = () => {}
    let requestedPlay = false
    const finish = (error, cancelled = false) => {
      if (finished || !started) return
      finished = true
      clearTimeout(timer)
      cancelWait(error || new Error('Command completed.'))
      if (error && requestedPlay) element?.pause()
      if (error && !cancelled) reportError(error)
      callbacksRef.current.onPlaybackResult?.({
        id: command.id,
        status: error ? 'failed' : 'applied',
        ...(error ? { error: getPlaybackError(error) } : {}),
      })
    }
    const waitFor = (events, predicate, action) => new Promise((resolve, reject) => {
      const cleanup = () => {
        events.forEach((event) => element.removeEventListener(event, check))
        element.removeEventListener('error', fail)
        cancelWait = () => {}
      }
      const fail = (error) => {
        cleanup()
        reject(error instanceof Error ? error : new Error(element.error?.message || 'Unable to load this media.'))
      }
      const check = () => {
        if (!active || finished || !predicate()) return
        cleanup()
        resolve()
      }
      cancelWait = fail
      events.forEach((event) => element.addEventListener(event, check))
      element.addEventListener('error', fail)
      try {
        action?.()
        if (!action) check()
      } catch (error) {
        fail(error)
      }
    })
    // Defer application so a discarded effect never consumes a command ID.
    Promise.resolve().then(async () => {
      if (!active) return
      started = true
      handledRef.current.add(command.id)
      try {
        if (command.id === undefined || command.id === null) throw new Error('Playback command requires an id.')
        if (!element || variant !== 'full') throw new Error('No full media player is available.')
        if (!['play', 'pause', 'seek', 'skip', 'load'].includes(command.type)) throw new Error('Unknown playback command.')
        const expiresAt = command.expiresAt == null ? Infinity : typeof command.expiresAt === 'number' ? command.expiresAt : Date.parse(command.expiresAt)
        if (Number.isNaN(expiresAt) || expiresAt <= Date.now()) throw new Error('Playback command expired.')
        const source = new URL(src, document.baseURI).href
        const isCurrentSource = () => new URL(element.currentSrc || element.src, document.baseURI).href === source
        if (command.src != null && new URL(command.src, document.baseURI).href !== source) throw new Error('Playback command targets different media.')
        if (command.sequence != null) {
          if (!Number.isFinite(command.sequence)) throw new Error('Playback sequence must be a number.')
          if (sequenceRef.current !== null && command.sequence <= sequenceRef.current) throw new Error('Playback command was superseded.')
          sequenceRef.current = command.sequence
        }
        statusRef.current.error = null
        publishRef.current()
        timer = setTimeout(() => finish(new Error(expiresAt <= Date.now() ? 'Playback command expired.' : 'Playback command timed out.')), Math.min(20000, expiresAt - Date.now()))
        const assertActive = () => {
          if (!active || finished) throw new Error('Playback command was superseded.')
          if (expiresAt <= Date.now()) throw new Error('Playback command expired.')
        }
        if (element.error) throw new Error(element.error.message || 'Unable to load this media.')
        if (command.type === 'pause') {
          element.pause()
          if (!element.paused) throw new Error('Unable to pause this media.')
        }
        if (['seek', 'skip', 'load'].includes(command.type)) {
          if (command.type === 'load') element.pause()
          if (element.readyState < 1 || !isCurrentSource()) await waitFor(['loadedmetadata'], () => element.readyState >= 1 && isCurrentSource())
          assertActive()
          const requestedTime = command.type === 'skip' ? element.currentTime + command.delta : command.type === 'load' ? command.time ?? 0 : command.time
          if (!Number.isFinite(requestedTime)) throw new Error('Playback time or delta must be a finite number.')
          const time = Math.max(0, Math.min(requestedTime, Number.isFinite(element.duration) ? element.duration : Infinity))
          if (element.seeking || Math.abs(element.currentTime - time) > 0.01) {
            await waitFor(['seeked'], () => isCurrentSource() && !element.seeking && Math.abs(element.currentTime - time) < 0.1, () => {
              element.currentTime = time
            })
          }
          assertActive()
        }
        if (command.type === 'play' || (command.type === 'load' && !command.paused)) {
          requestedPlay = true
          // An already-playing element is fulfilled only if its playing event was observed.
          if (!(isCurrentSource() && statusRef.current.playing && !element.paused && !element.seeking && element.readyState >= 3)) {
            await waitFor(['playing'], () => isCurrentSource() && !element.paused && !element.seeking && element.readyState >= 3, () => {
              const pending = element.play()
              pending?.catch((error) => {
                if (active && !finished) finish(error)
              })
            })
          }
          assertActive()
        }
        if (command.type === 'load' && command.paused) {
          element.pause()
          if (!element.paused) throw new Error('Unable to pause this media.')
        }
        publishRef.current()
        finish()
      } catch (error) {
        if (active && !finished) finish(error)
      }
    })
    return () => {
      active = false
      finish(new Error('Playback command was superseded or the player was removed.'), true)
      clearTimeout(timer)
    }
  }, [elementRef, src, variant, playbackCommand?.id, playbackCommand?.sequence])

  return { reportError }
}

const MediaVideo = ({
  src,
  poster,
  variant,
  autoPlay = true,
  loop = true,
  onEnded,
  idleChrome = false,
  onPrevious,
  onNext,
  hasPrevious = false,
  hasNext = false,
  startTime,
  onTimeUpdate,
  playbackCommand,
  onPlaybackState,
  onPlaybackResult,
}) => {
  const playPromiseRef = useRef(null)
  const videoRef = useRef(null)
  const { reportError } = useMediaPlayback(videoRef, src, variant, playbackCommand, onPlaybackState, onPlaybackResult)
  const soughtSrcRef = useRef(null)
  const startTimeRef = useRef(startTime)
  startTimeRef.current = startTime
  const stageRef = useRef(null)
  const idleTimerRef = useRef(null)
  const pressingRef = useRef(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [chromeOn, setChromeOn] = useState(!idleChrome)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)

  const clearChromeTimer = () => {
    if (!idleTimerRef.current) return
    clearTimeout(idleTimerRef.current)
    idleTimerRef.current = null
  }

  const armChromeTimer = () => {
    clearChromeTimer()
    idleTimerRef.current = setTimeout(() => setChromeOn(false), CHROME_IDLE_MS)
  }

  const showChrome = () => {
    setChromeOn(true)
    if (!pressingRef.current) armChromeTimer()
  }

  const hideChrome = () => {
    pressingRef.current = false
    clearChromeTimer()
    setChromeOn(false)
  }

  useEffect(() => {
    if (!idleChrome || variant !== 'full' || !src) return undefined
    const stage = stageRef.current
    if (canHover() && !stage?.matches(':hover')) {
      hideChrome()
      return undefined
    }
    showChrome()
    return clearChromeTimer
  }, [idleChrome, variant, src])

  useEffect(() => {
    if (!idleChrome) return undefined
    const onUp = () => {
      if (!pressingRef.current) return
      pressingRef.current = false
      armChromeTimer()
    }
    window.addEventListener('pointerup', onUp)
    return () => window.removeEventListener('pointerup', onUp)
  }, [idleChrome])

  useEffect(() => {
    const onChange = () => {
      const stage = stageRef.current
      setFullscreen(!!stage && document.fullscreenElement === stage)
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  useEffect(() => {
    if (variant !== 'full' || !src) return undefined
    const onKeyDown = (event) => {
      const isSpace = event.key === ' '
      if (!isSpace && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
      const stage = stageRef.current
      const video = videoRef.current
      if (!stage || !video || stage.closest('[hidden], [inert]') || isTyping(event.target)) return
      const inFullscreen = document.fullscreenElement === stage || document.fullscreenElement === video
      const inside = stage.contains(event.target)
      const onControl = event.target?.closest?.('button, a, input, textarea, select, [contenteditable="true"]')
      if (!inFullscreen && !inside) {
        const stages = document.querySelectorAll('.media__stage')
        if (stages.length !== 1 || stages[0] !== stage) return
        if (onControl) return
      }
      if (isSpace && onControl) return
      event.preventDefault()
      event.stopPropagation()
      if (isSpace) {
        if (video.paused) video.play()?.catch(reportError)
        else video.pause()
        return
      }
      const end = Number.isFinite(video.duration) ? video.duration : Infinity
      const delta = event.key === 'ArrowLeft' ? -SKIP_SECONDS : SKIP_SECONDS
      video.currentTime = Math.min(Math.max(video.currentTime + delta, 0), end)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [variant, src])

  useEffect(() => {
    if (variant !== 'full' || !src) return undefined
    const video = videoRef.current
    if (!video || soughtSrcRef.current === src || playbackCommand) return undefined

    const apply = () => {
      if (soughtSrcRef.current === src) return
      soughtSrcRef.current = src
      const time = startTimeRef.current
      if (!time) return
      const duration = video.duration
      video.currentTime = Number.isFinite(duration) ? Math.min(time, duration) : time
    }

    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      apply()
      return undefined
    }

    video.addEventListener('loadedmetadata', apply)
    return () => video.removeEventListener('loadedmetadata', apply)
  }, [variant, src, startTime])

  if (!src) {
    return (
      <div className="media__placeholder">
        <PlaceholderIcon />
      </div>
    )
  }

  if (variant === 'full') {
    const skip = (seconds) => {
      const video = videoRef.current
      if (!video) return
      const end = Number.isFinite(video.duration) ? video.duration : Infinity
      video.currentTime = Math.min(Math.max(video.currentTime + seconds, 0), end)
    }

    const toggleFullscreen = () => {
      const stage = stageRef.current
      if (!stage) return
      if (document.fullscreenElement === stage) {
        document.exitFullscreen?.()
        return
      }
      stage.requestFullscreen?.().then(() => videoRef.current?.focus()).catch(() => {})
    }

    const onPointerEnter = () => {
      if (!idleChrome) return
      showChrome()
    }

    const onPointerLeave = () => {
      if (!idleChrome || !canHover()) return
      hideChrome()
    }

    const onPointerMove = () => {
      if (!idleChrome) return
      showChrome()
    }

    const onPointerDown = () => {
      if (!idleChrome) return
      pressingRef.current = true
      setChromeOn(true)
      clearChromeTimer()
    }

    const togglePlay = () => {
      const video = videoRef.current
      if (!video) return
      if (video.paused) video.play()?.catch(reportError)
      else video.pause()
    }

    const seek = (event) => {
      const video = videoRef.current
      if (!video) return
      const time = Number(event.target.value)
      video.currentTime = time
      setCurrentTime(time)
    }

    const toggleMute = () => {
      const video = videoRef.current
      if (!video) return
      video.muted = !video.muted
      if (!video.muted && video.volume === 0) video.volume = 1
    }

    const changeVolume = (event) => {
      const video = videoRef.current
      if (!video) return
      const value = Number(event.target.value)
      video.volume = value
      video.muted = value === 0
    }

    const syncVolume = (event) => {
      setVolume(event.currentTarget.volume)
      setMuted(event.currentTarget.muted)
    }

    const syncDuration = (event) => {
      const value = event.currentTarget.duration
      setDuration(Number.isFinite(value) ? value : 0)
    }

    const handleTimeUpdate = (event) => {
      const time = event.currentTarget.currentTime
      setCurrentTime(time)
      onTimeUpdate?.(time)
    }

    const idle = idleChrome && !chromeOn && playing

    return (
      <div
        className={`media__stage${idle ? ' media__stage--idle' : ''}`}
        ref={stageRef}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
      >
        <video
          ref={videoRef}
          src={src}
          poster={poster}
          className="media__video"
          disableRemotePlayback
          autoPlay={autoPlay}
          loop={loop}
          playsInline
          onClick={togglePlay}
          onDoubleClick={toggleFullscreen}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={(event) => {
            setPlaying(false)
            onEnded?.(event)
          }}
          onLoadedMetadata={syncDuration}
          onDurationChange={syncDuration}
          onVolumeChange={syncVolume}
          onTimeUpdate={handleTimeUpdate}
        />
        <div className="media__bar">
          <input
            type="range"
            className="media__seek"
            min="0"
            max={duration || 0}
            step="0.1"
            value={Math.min(currentTime, duration || 0)}
            onChange={seek}
            aria-label="Seek"
          />
          <div className="media__bar-row">
            {onPrevious && (
              <button
                type="button"
                className="media__bar-button"
                onClick={onPrevious}
                disabled={!hasPrevious}
                aria-label="Last episode"
                title="Last episode"
              >
                <PreviousEpisodeIcon />
              </button>
            )}
            <button
              type="button"
              className="media__bar-button"
              onClick={togglePlay}
              aria-label={playing ? 'Pause' : 'Play'}
              title={playing ? 'Pause' : 'Play'}
            >
              {playing ? <PauseIcon /> : <PlaybackPlayIcon />}
            </button>
            {onNext && (
              <button
                type="button"
                className="media__bar-button"
                onClick={onNext}
                disabled={!hasNext}
                aria-label="Next episode"
                title="Next episode"
              >
                <NextEpisodeIcon />
              </button>
            )}
            <button
              type="button"
              className="media__bar-button"
              onClick={() => skip(-SKIP_SECONDS)}
              aria-label={`Back ${SKIP_SECONDS} seconds`}
              title={`Back ${SKIP_SECONDS} seconds`}
            >
              <SkipIcon direction="back" />
            </button>
            <button
              type="button"
              className="media__bar-button"
              onClick={() => skip(SKIP_SECONDS)}
              aria-label={`Forward ${SKIP_SECONDS} seconds`}
              title={`Forward ${SKIP_SECONDS} seconds`}
            >
              <SkipIcon direction="forward" />
            </button>
            <div className="media__volume">
              <button
                type="button"
                className="media__bar-button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
                title={muted ? 'Unmute' : 'Mute'}
              >
                <VolumeIcon muted={muted || volume === 0} />
              </button>
              <input
                type="range"
                className="media__volume-slider"
                min="0"
                max="1"
                step="0.05"
                value={muted ? 0 : volume}
                onChange={changeVolume}
                aria-label="Volume"
              />
            </div>
            <span className="media__time">{formatTime(currentTime)} / {formatTime(duration)}</span>
            <button
              type="button"
              className="media__bar-button media__bar-button--end"
              onClick={toggleFullscreen}
              aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
              title={fullscreen ? 'Exit full screen' : 'Full screen'}
            >
              {fullscreen ? <FullscreenExitIcon /> : <FullscreenEnterIcon />}
            </button>
          </div>
        </div>
      </div>
    )
  }

  const handleEnter = (e) => {
    const p = e.target.play()
    playPromiseRef.current = p
    if (p && typeof p.catch === 'function') p.catch(() => {})
  }

  const handleLeave = (e) => {
    const video = e.target
    const pending = playPromiseRef.current
    if (pending && typeof pending.then === 'function') {
      pending
        .then(() => {
          video.pause()
          video.currentTime = 0
        })
        .catch(() => {})
    } else {
      video.pause()
      video.currentTime = 0
    }
  }

  return (
    <>
      <video
        src={src}
        poster={poster}
        className="media__video"
        muted
        loop
        playsInline
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
      />
      <div className="media__overlay">
        <PlayIcon />
      </div>
    </>
  )
}

const MediaAudio = ({ src, extension, variant, autoPlay = true, playbackCommand, onPlaybackState, onPlaybackResult }) => {
  const audioRef = useRef(null)
  useMediaPlayback(audioRef, src, variant, playbackCommand, onPlaybackState, onPlaybackResult)
  if (!src) {
    return (
      <div className="media__placeholder">
        <PlaceholderIcon />
      </div>
    )
  }

  return (
    <>
      <div className="media__placeholder">
        <AudioIcon />
        {extension && (
          <span className="media__extension">{extension.toUpperCase()}</span>
        )}
      </div>
      {variant === 'full' && (
        <audio ref={audioRef} src={src} className="media__audio" controls autoPlay={autoPlay} />
      )}
    </>
  )
}

const MediaDocument = ({ src, extension, variant }) => (
  <>
    <div className="media__placeholder">
      <DocumentIcon />
      {extension && (
        <span className="media__extension">{extension.toUpperCase()}</span>
      )}
    </div>
    {variant === 'full' && src && (
      <a href={src} target="_blank" rel="noopener noreferrer" className="media__document-link">
        Open Document
      </a>
    )}
  </>
)

// ── Renderer map ────────────────────────────────────────────

const RENDERERS = {
  image: MediaImage,
  video: MediaVideo,
  audio: MediaAudio,
  document: MediaDocument,
}

// ── Public API ──────────────────────────────────────────────

/**
 * Media — self-contained media renderer.
 *
 * Pass a file in (src + type), get the correct display out.
 * Dispatches to a per-type renderer via the RENDERERS map.
 * Each renderer fully owns its element, overlays, and placeholder.
 *
 * Children are the operations layer (popups, reorder, tooltips, etc.);
 * each receives media:{ src, type, variant } via cloneElement.
 */
const Media = ({
  src,
  type = 'image',
  alt = '',
  variant = 'thumbnail',
  extension,
  poster,
  className,
  children,
  magnify = true,
  autoPlay,
  loop,
  onEnded,
  idleChrome = false,
  onPrevious,
  onNext,
  hasPrevious = false,
  hasNext = false,
  startTime,
  onTimeUpdate,
  playbackCommand,
  onPlaybackState,
  onPlaybackResult,
}) => {
  const Renderer = RENDERERS[type] || RENDERERS.image

  const enhanced = children
    ? Children.map(children, (child) =>
        cloneElement(child, { media: { src, type, variant } })
      )
    : null

  return (
    <div className={`media media--${type} media--${variant}${!src ? ' media--empty' : ''}${className ? ` ${className}` : ''}`}>
      <Renderer src={src} alt={alt} variant={variant} extension={extension} poster={poster} magnify={magnify} autoPlay={autoPlay} loop={loop} onEnded={onEnded} idleChrome={idleChrome} onPrevious={onPrevious} onNext={onNext} hasPrevious={hasPrevious} hasNext={hasNext} startTime={startTime} onTimeUpdate={onTimeUpdate} playbackCommand={playbackCommand} onPlaybackState={onPlaybackState} onPlaybackResult={onPlaybackResult} />
      {enhanced}
    </div>
  )
}

export default Media

