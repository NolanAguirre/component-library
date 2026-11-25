import { useEffect, useId, useState } from 'react'
import { FormLabel, FormSelect } from '../Form/form'
import Button from '../Button/button'
import './ttsVoiceSettings.css'

const VoiceSelect = ({ label, value, options, onChange, disabled }) => {
  const name = useId()
  return (
    <div className="tts-voice-settings__field column">
      <FormLabel field={{ name }}>{label}</FormLabel>
      <FormSelect disabled={disabled} field={{
        name,
        value: String(options.findIndex(option => option.id === value)),
        options: options.map((option, index) => ({ value: String(index), displayValue: option.label })),
        onChange: event => onChange(options[Number(event.target.value)].id),
      }} />
    </div>
  )
}

const TtsVoiceSettings = ({ client, voice = '', speakerId = '', onChange, disabled = false }) => {
  const [catalog, setCatalog] = useState(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const timer = setTimeout(() => controller.abort(), 5000)
    setLoading(true)
    setCatalog(null)
    Promise.resolve().then(() => client.getTtsVoices({ signal: controller.signal }))
      .then(result => {
        if (active && Array.isArray(result?.voices)) setCatalog(result)
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer)
        if (active) setLoading(false)
      })
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [client, attempt])

  const voices = catalog?.voices || []
  const defaultVoice = voices.find(item => item.id === catalog?.defaultVoice)
  const selected = voices.find(item => item.id === (voice || catalog?.defaultVoice))
  const options = [{ id: '', label: defaultVoice ? `Default (${defaultVoice.label})` : 'Piper default' }, ...voices]
  if (voice && !voices.some(item => item.id === voice)) {
    options.push({ id: voice, label: `${voice} (saved, unavailable)` })
  }
  const speakers = selected?.speakers || []
  const narratorOptions = [{ id: '', label: 'Voice default' }, ...speakers]
  const narrator = speakers.some(item => item.id === speakerId) ? speakerId : ''
  const unavailable = !loading && !catalog?.available
  const missingVoice = catalog?.available && voice && !selected
  const missingSpeaker = catalog?.available && selected && speakerId !== '' && narrator === ''

  return (
    <div className="tts-voice-settings column" aria-busy={loading}>
      <VoiceSelect label="Text-to-speech voice" value={voice} options={options} disabled={disabled}
        onChange={next => onChange({ ttsVoice: next, ttsSpeakerId: '' })} />
      {catalog?.available && speakers.length > 1 && <VoiceSelect label="Narrator" value={narrator}
        options={narratorOptions} disabled={disabled}
        onChange={next => onChange({ ttsVoice: voice, ttsSpeakerId: next })} />}
      {loading && <p className="tts-voice-settings__hint" role="status">Loading installed voices…</p>}
      {unavailable && <>
        <p className="tts-voice-settings__hint" role="status">Voice list unavailable. Your saved choice is kept. Playback uses Piper’s default if it cannot resolve the choice.</p>
        <Button type="button" size="sm" variant="secondary" disabled={disabled} onClick={() => setAttempt(value => value + 1)}>Retry voices</Button>
      </>}
      {missingVoice && <p className="tts-voice-settings__hint">The saved voice is unavailable. Playback uses Piper’s default.</p>}
      {missingSpeaker && <p className="tts-voice-settings__hint">The saved narrator is unavailable. Playback uses the voice’s default narrator.</p>}
    </div>
  )
}

export default TtsVoiceSettings
