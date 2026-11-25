const createVoiceClient = ({ voiceBaseUrl = '/api/voice' } = {}) => {
  const base = voiceBaseUrl.replace(/\/$/, '')
  const request = async (path, options) => {
    const response = await fetch(`${base}${path}`, options)
    const body = await response.json().catch(() => null)
    if (!response.ok) {
      const error = new Error(body?.error || `Voice service unavailable (${response.status})`)
      error.status = response.status
      error.body = body
      throw error
    }
    return body
  }

  return {
    getVoiceConfig: ({ signal } = {}) => request('/config', { signal, cache: 'no-store' }),
    getTtsVoices: ({ signal } = {}) => request('/voices', { signal, cache: 'no-store' }),
    transcribeAudio: (audio, { signal } = {}) => request('/transcriptions', {
      method: 'POST',
      headers: { 'Content-Type': audio.type },
      body: audio,
      signal,
    }),
  }
}

export default createVoiceClient
