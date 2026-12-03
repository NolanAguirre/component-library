import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DevScope } from '../DevInspector/devInspector'
import PromptInput from '../PromptInput/promptInput'
import Button from '../Button/button'
import AudioDictationRecovery from '../AudioDictationRecovery/audioDictationRecovery'
import ProviderPicker from './providerPicker'
import { useFormReady } from '../GenericForm/useFormController'
import useAudioDictation from '../../lib/useAudioDictation'
import { PROVIDER_OPTIONS, optionFields, providerSessionDefaults } from './harnessSettingsState'

// `workspace` is { name, cwdPatterns, label }: match by name, then by cwd, then by preferredId.
export const preferredWorkspace = (workspaces, { name, cwdPatterns = [] } = {}, preferredId) =>
  (name && workspaces.find(item => item.name?.toLowerCase() === name.toLowerCase()))
  || cwdPatterns.map(pattern => workspaces.find(item => pattern.test(item.cwd || ''))).find(Boolean)
  || workspaces.find(item => item.id === preferredId)

export const HarnessFields = ({ form, actions, inspector, client, workspace, preferredWorkspaceId, voiceClient, active = true, resetKey = 0 }) => {
  const [providers, setProviders] = useState([])
  const [sessionDefaults, setSessionDefaults] = useState(null)
  const formState = useRef(form)
  formState.current = form
  const [workspaces, setWorkspaces] = useState([])
  const setValue = form.setValue
  const setDefault = form.setDefault
  const provider = providers.find(item => item.id === form.values.provider)
  const models = provider?.models || []
  const selectedModel = models.find(item => item.id === form.values.model) || models.find(item => item.isDefault) || models[0]
  const sessionOptions = form.values.sessionOptions || {}
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const promptDefault = inspector?.descriptor?.leaf ? `For ${inspector.descriptor.leaf} ` : ''
  const previousPrefix = useRef(promptDefault)
  const prompt = form.values.prompt
  const promptDirty = form.dirty?.prompt
  useEffect(() => {
    setDefault('prompt', promptDefault)
    if (promptDirty && prompt === previousPrefix.current && prompt !== promptDefault)
      setValue('prompt', promptDefault)
    previousPrefix.current = promptDefault
  }, [promptDefault, prompt, promptDirty, setDefault, setValue])
  const handledResponse = useRef(false)
  const [suppressPromptError, setSuppressPromptError] = useState(false)
  const promptDefaultRef = useRef(promptDefault)
  promptDefaultRef.current = promptDefault
  const promptRef = useRef(prompt)
  promptRef.current = prompt
  const [availableVoiceClient, setAvailableVoiceClient] = useState(null)
  const speechAvailable = Boolean(voiceClient && availableVoiceClient === voiceClient)
  const dictation = useAudioDictation({
    scopeKey: promptDefault,
    contextKey: resetKey,
    enabled: speechAvailable && active && !form.isSubmitting,
    transcribeAudio: voiceClient?.transcribeAudio,
    onFinal: text => {
      const current = promptRef.current || ''
      const next = `${current}${current && !/\s$/.test(current) ? ' ' : ''}${text}`
      promptRef.current = next
      setSuppressPromptError(false)
      setValue('prompt', next)
    },
  })
  const dictationBusy = dictation.recording || dictation.pending || dictation.recoverable
  const dictationLabel = dictation.pending ? dictation.status : dictation.recording ? 'Stop and transcribe' : 'Dictate'
  useFormReady(form, 'speech', !dictationBusy)
  useEffect(() => {
    setAvailableVoiceClient(null)
    if (!voiceClient || !dictation.supported) return
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)
    Promise.resolve()
      .then(() => voiceClient.getVoiceConfig({ signal: controller.signal }))
      .then(config => {
        if (!controller.signal.aborted && config?.speechAvailable === true) setAvailableVoiceClient(voiceClient)
      })
      .catch(() => {})
      .finally(() => clearTimeout(timeout))
    return () => {
      controller.abort()
      clearTimeout(timeout)
    }
  }, [voiceClient, dictation.supported, attempt])
  const hasResponse = form.hasResponse
  // A successful send restores the prefix and refreshes defaults for the next session.
  useLayoutEffect(() => {
    if (!hasResponse) {
      handledResponse.current = false
      setSuppressPromptError(false)
      return
    }
    if (handledResponse.current) return
    handledResponse.current = true
    setSuppressPromptError(true)
    setValue('prompt', promptDefaultRef.current)
    setLoaded(false)
    setAttempt(value => value + 1)
  }, [hasResponse, setValue])
  useFormReady(form, 'component', loaded && Boolean(provider?.implemented && !provider.error))
  const workspaceRef = useRef(workspace)
  workspaceRef.current = workspace
  useEffect(() => {
    let cancelled = false
    setLoaded(false)
    setError(null)
    const defaults = Promise.resolve()
      .then(() => client.getSessionDefaults())
      .then(result => {
        const preset = result?.external
        if (!preset?.provider || (preset.model !== null && typeof preset.model !== 'string'))
          throw new Error('The external session preset is missing or invalid')
        return preset
      })
      .catch(err => { throw new Error(`Could not load external session defaults: ${err.message}`) })
    Promise.all([client.getProviders(), client.listWorkspaces(), defaults])
      .then(([result, { workspaces: nextWorkspaces }, preset]) => {
        if (cancelled) return
        setProviders(result.providers)
        setSessionDefaults(preset)
        setWorkspaces(nextWorkspaces)
        const match = preferredWorkspace(nextWorkspaces, workspaceRef.current, preferredWorkspaceId)
        setDefault('workspaceId', match?.id || '')
        setDefault('provider', preset.provider)
        const selectedProvider = formState.current.dirty?.provider ? formState.current.values.provider : preset.provider
        const selected = providerSessionDefaults(preset, selectedProvider, result.providers)
        setDefault('model', selected.model ?? '')
        setDefault('sessionOptions', { ...PROVIDER_OPTIONS[selectedProvider], ...selected[selectedProvider] })
        setLoaded(true)
      })
      .catch(err => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [attempt, client, preferredWorkspaceId, resetKey, setDefault])

  const workspaceLabel = workspace?.label || workspace?.name || 'the workspace'
  return <DevScope id="1gd20wn" state={{ loaded, busy: form.isSubmitting }}>
    {error && <p role="alert">{error}. Check the harness service, then refresh options to retry.</p>}
    {!loaded && !error && <p role="status">Loading external session defaults, workspaces and providers…</p>}
    {loaded && !form.values.workspaceId && <p>Choose a workspace. If {workspaceLabel} is missing, create it in the harness and refresh.</p>}
    {loaded && !provider && <p>No available provider. Check the harness provider configuration and refresh.</p>}
    {provider?.error && <p role="alert">{provider.error}</p>}
    <button type="button" disabled={form.isSubmitting} onClick={() => {
      form.setReady('component', false)
      setLoaded(false)
      setError(null)
      setAttempt(value => value + 1)
    }}>Refresh options</button>
    <DevScope id="2036i1d">
      <label className="form__label" htmlFor="harness-workspace">Workspace</label>
      <select id="harness-workspace" className="form__select" value={form.values.workspaceId}
        disabled={!loaded || form.isSubmitting} onChange={event => {
          form.setValue('workspaceId', event.target.value)
        }}>
        <option value="">Choose a workspace</option>
        {workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </DevScope>
    <DevScope id="44op6ej">
      <span className="form__label">Provider</span>
      <ProviderPicker
        providers={providers}
        value={form.values.provider}
        disabled={!loaded || form.isSubmitting}
        onChange={next => {
          const preset = providerSessionDefaults(sessionDefaults, next.id, providers)
          form.setValue('provider', next.id)
          form.setValue('model', preset.model ?? '')
          form.setValue('sessionOptions', { ...PROVIDER_OPTIONS[next.id], ...preset[next.id] })
          form.setValue('sessionOverride', true)
        }}
      />
    </DevScope>
    <DevScope id="9esxvp5">
      <label className="form__label" htmlFor="harness-model">Model</label>
      <select id="harness-model" className="form__select" value={form.values.model}
        disabled={!loaded || !provider || form.isSubmitting}
        onChange={event => {
          form.setValue('provider', form.values.provider)
          form.setValue('model', event.target.value)
          form.setValue('sessionOptions', { ...sessionOptions, reasoningEffort: '' })
          form.setValue('sessionOverride', true)
        }}>
        <option value="">Provider default</option>
        {form.values.model && !models.some(model => model.id === form.values.model)
          && <option value={form.values.model}>{form.values.model}</option>}
        {models.map(model => <option key={model.id} value={model.id}>{model.displayName || model.id}</option>)}
      </select>
    </DevScope>
    {optionFields(form.values.provider, selectedModel).map(field => {
      const value = sessionOptions[field.key] ?? ''
      const options = field.options.some(([key]) => key === value) ? field.options : [...field.options, [value, `${value} (saved)`]]
      return (
        <div key={field.key}>
          <label className="form__label" htmlFor={`harness-option-${field.key}`}>{field.label}</label>
          <select id={`harness-option-${field.key}`} className="form__select" value={value}
            disabled={!loaded || !provider || form.isSubmitting} onChange={event => {
              form.setValue('provider', form.values.provider)
              form.setValue('model', form.values.model)
              form.setValue('sessionOptions', { ...sessionOptions, [field.key]: event.target.value })
              form.setValue('sessionOverride', true)
            }}>
            {options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
      )
    })}
    <p>Each submission creates a new session in the selected workspace. Selecting a provider loads its saved external settings.</p>
    <DevScope id="l42rkja">
      <label className="form__label" htmlFor="harness-action">Action</label>
      <select id="harness-action" className="form__select" value={form.values.action}
        disabled={form.isSubmitting} onChange={event => form.setValue('action', event.target.value)}>
        <option value="plan">Plan</option><option value="run">Run</option><option value="decompose">Decompose</option>
      </select>
    </DevScope>
    <DevScope id="wimkusb">
      <label className="form__label" htmlFor="harness-prompt">Prompt</label>
      <PromptInput client={client} id="harness-prompt" className="form__textarea" rows={5} value={form.values.prompt}
        disabled={form.isSubmitting} onChange={event => {
          setSuppressPromptError(false)
          promptRef.current = event.target.value
          form.setValue('prompt', event.target.value)
        }}
        onSubmit={() => { if (!dictationBusy) form.submit() }} />
    </DevScope>
    {Object.entries(form.errors).map(([name, fieldError]) => form.touched[name] && fieldError
      && !(suppressPromptError && name === 'prompt')
      ? <p key={name} role="alert">{fieldError}</p> : null)}
    <div className="harness-dictation">
      <div className="harness-dictation__controls row">
        {actions}
        {speechAvailable && dictation.supported && <>
          <Button type="button" size="sm" variant={dictation.recording ? 'danger' : 'secondary'}
            disabled={form.isSubmitting || dictation.pending || dictation.recoverable || !active}
            aria-label={dictationLabel} title={dictationLabel}
            aria-pressed={dictation.recording} aria-busy={dictation.pending}
            onPointerEnter={dictation.prepareMicrophone} onFocus={dictation.prepareMicrophone} onPointerDown={dictation.prepareMicrophone}
            onClick={() => {
              form.setReady('speech', false)
              dictation.toggle()
            }}>
            <svg className="harness-dictation__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8" />
            </svg>
          </Button>
          {(dictation.recording || dictation.pending) && <Button type="button" size="sm" variant="ghost" onClick={dictation.discard}
            aria-label="Discard recording" title="Discard recording">
            <svg className="harness-dictation__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m6 6 12 12M6 18 18 6" />
            </svg>
          </Button>}
        </>}
      </div>
      {speechAvailable && dictation.supported && <>
        {dictation.status && <p className="harness-dictation__status" role="status">{dictation.status}</p>}
        {dictation.error && <p className="harness-dictation__error" role="alert">{dictation.error}</p>}
        <AudioDictationRecovery dictation={dictation} />
      </>}
    </div>
  </DevScope>
}

const createHarnessForms = ({ client, workspace, preferredWorkspaceId, voiceClient }) => [{
  id: 'harness',
  title: 'Harness',
  icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="2" /><path d="m7 9 3 3-3 3m6 0h4" />
  </svg>,
  component: HarnessFields,
  componentActions: true,
  componentProps: { client, workspace, preferredWorkspaceId, voiceClient },
  submitLabel: 'Send to harness',
  config: { fields: {
    workspaceId: { type: 'select', defaultValue: '', required: true, requiredMessage: 'Choose a workspace' },
    provider: { type: 'select', defaultValue: '', required: true, requiredMessage: 'Choose a provider' },
    model: { type: 'select', defaultValue: '' },
    sessionOverride: { type: 'checkbox', defaultValue: false },
    sessionOptions: { type: 'select', defaultValue: {}, format: value => value },
    action: { type: 'select', defaultValue: 'run', required: true },
    prompt: { type: 'textarea', defaultValue: '', required: true, requiredMessage: 'Enter a prompt' },
  } },
  onSubmit: async ({ workspaceId, provider, model, sessionOverride, sessionOptions, action, prompt }) => {
    const { session } = await client.createSession({
      workspaceId,
      defaultsContext: 'external',
      ...(sessionOverride ? { provider, model: model || null,
        ...(PROVIDER_OPTIONS[provider] ? { [provider]: sessionOptions } : {}),
      } : {}),
    })
    try {
      const response = action === 'run'
        ? await client.run(session.id, { prompt, mode: 'agent' })
        : await client[action](session.id, prompt)
      return { session, ...response }
    } catch (error) {
      const failure = new Error(`Session ${session.id} was created, but ${action} failed: ${error.message}. Submitting again will create another session.`)
      failure.sessionId = session.id
      throw failure
    }
  },
}]

export default createHarnessForms
