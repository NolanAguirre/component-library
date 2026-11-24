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
}) => {
  const playPromiseRef = useRef(null)
  const videoRef = useRef(null)
  const soughtSrcRef = useRef(null)
  const startTimeRef = useRef(startTime)
  startTimeRef.current = startTime
  const stageRef = useRef(null)
  const idleTimerRef = useRef(null)
  const pressingRef = useRef(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [chromeOn, setChromeOn] = useState(!idleChrome)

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
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
      const stage = stageRef.current
      const video = videoRef.current
      if (!stage || !video || isTyping(event.target)) return
      const inFullscreen = document.fullscreenElement === stage || document.fullscreenElement === video
      const inside = stage.contains(event.target)
      if (!inFullscreen && !inside) {
        const stages = document.querySelectorAll('.media__stage')
        if (stages.length !== 1 || stages[0] !== stage) return
        if (event.target?.closest?.('button, a, input, textarea, select, [contenteditable="true"]')) return
      }
      event.preventDefault()
      event.stopPropagation()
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
    if (!video || soughtSrcRef.current === src) return undefined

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

    const controlsOn = idleChrome ? chromeOn : true

    return (
      <div
        className={`media__stage${idleChrome && !chromeOn ? ' media__stage--idle' : ''}`}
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
          controls={controlsOn}
          controlsList="nofullscreen noremoteplayback"
          disableRemotePlayback
          autoPlay={autoPlay}
          loop={loop}
          playsInline
          onEnded={onEnded}
          onTimeUpdate={onTimeUpdate ? (event) => onTimeUpdate(event.currentTarget.currentTime) : undefined}
        />
        <button
          type="button"
          className="media__skip media__skip--back"
          onClick={() => skip(-SKIP_SECONDS)}
          aria-label={`Back ${SKIP_SECONDS} seconds`}
        >
          <SkipIcon direction="back" />
        </button>
        <button
          type="button"
          className="media__skip media__skip--forward"
          onClick={() => skip(SKIP_SECONDS)}
          aria-label={`Forward ${SKIP_SECONDS} seconds`}
        >
          <SkipIcon direction="forward" />
        </button>
        <div className="media__bar">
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
            onClick={toggleFullscreen}
            aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
            title={fullscreen ? 'Exit full screen' : 'Full screen'}
          >
            {fullscreen ? <FullscreenExitIcon /> : <FullscreenEnterIcon />}
          </button>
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

const MediaAudio = ({ src, extension, variant, autoPlay = true }) => {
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
        <audio src={src} className="media__audio" controls autoPlay={autoPlay} />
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
}) => {
  const Renderer = RENDERERS[type] || RENDERERS.image

  const enhanced = children
    ? Children.map(children, (child) =>
        cloneElement(child, { media: { src, type, variant } })
      )
    : null

  return (
    <div className={`media media--${type} media--${variant}${!src ? ' media--empty' : ''}${className ? ` ${className}` : ''}`}>
      <Renderer src={src} alt={alt} variant={variant} extension={extension} poster={poster} magnify={magnify} autoPlay={autoPlay} loop={loop} onEnded={onEnded} idleChrome={idleChrome} onPrevious={onPrevious} onNext={onNext} hasPrevious={hasPrevious} hasNext={hasNext} startTime={startTime} onTimeUpdate={onTimeUpdate} />
      {enhanced}
    </div>
  )
}

export default Media

