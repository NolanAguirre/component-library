import Button from '../Button/button'

const AudioDictationRecovery = ({ dictation }) => {
  if (!dictation.recoverable) return null

  return (
    <div className="audio-dictation-recovery column">
      <div className="audio-dictation-recovery__actions row">
        {dictation.retryable && <Button type="button" size="sm" variant="secondary" onClick={dictation.retry}>Retry transcription</Button>}
        {dictation.hasText && <Button type="button" size="sm" variant="secondary" onClick={dictation.useAvailable}>Use available text</Button>}
        <Button type="button" size="sm" variant="secondary" onClick={dictation.discard}>Discard recording</Button>
      </div>
      {dictation.downloads.map((download) => (
        <a key={download.url} href={download.url} download={download.name}>Save audio part {download.part}</a>
      ))}
    </div>
  )
}

export default AudioDictationRecovery
