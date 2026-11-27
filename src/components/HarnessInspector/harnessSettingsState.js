import { useEffect, useRef, useState } from 'react'

const emptyState = { data: null, loading: true, saving: false, dirty: false, error: '', notice: '' }
const errorMessage = error => error?.message || String(error)

// A request belongs to one client and effect lifetime, including during retries.
export const useSettingsResource = (client, load, persist) => {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState({ ...emptyState, client })
  const currentClient = useRef(client)
  const lifetime = useRef(null)
  currentClient.current = client

  useEffect(() => {
    const request = { client, active: true, busy: false }
    lifetime.current = request
    const current = () => request.active && currentClient.current === client
    setState({ ...emptyState, client })
    Promise.resolve().then(() => load(client))
      .then(data => {
        if (current()) setState({ ...emptyState, client, data, loading: false })
      })
      .catch(error => {
        if (current()) setState({ ...emptyState, client, loading: false, error: errorMessage(error) })
      })
    return () => { request.active = false }
  }, [client, load, attempt])

  const visible = state.client === client ? state : emptyState
  const change = data => {
    if (visible.loading || lifetime.current?.busy || lifetime.current?.client !== client) return
    setState(previous => ({ ...previous, data, dirty: true, error: '', notice: '' }))
  }
  const save = async (value = visible.data) => {
    const request = lifetime.current
    if (!request?.active || request.client !== client || request.busy || visible.loading || !visible.data) return
    request.busy = true
    const current = () => request.active && currentClient.current === client
    setState(previous => ({ ...previous, saving: true, error: '', notice: '' }))
    try {
      const result = await persist(client, value)
      if (current()) setState(previous => ({ ...previous, data: result.data, dirty: false, saving: false, notice: result.notice || 'Saved.' }))
    } catch (error) {
      if (current()) setState(previous => ({ ...previous, saving: false, error: errorMessage(error) }))
    } finally {
      request.busy = false
    }
  }

  return { ...visible, change, save, retry: () => setAttempt(value => value + 1) }
}

export const loadGeneral = async client => {
  const [config, { settings }] = await Promise.all([client.getConfig(), client.getUiSettings()])
  if (!config || !settings) throw new Error('Harness returned incomplete general settings')
  const ttsSpeed = Number.isFinite(settings.ttsSpeed) && settings.ttsSpeed >= 0.5 && settings.ttsSpeed <= 2 ? settings.ttsSpeed : 1
  return { config, settings: { ...settings, ttsSpeed, ttsVoice: settings.ttsVoice || '', ttsSpeakerId: settings.ttsSpeakerId ?? '' } }
}

export const saveGeneral = async (client, data) => {
  const { sessionNaming, audioAutoSubmit, transcriptFontSize, maxSubagentDepth, ttsSpeed, ttsVoice, ttsSpeakerId } = data.settings
  const { settings } = await client.setUiSettings({ sessionNaming, audioAutoSubmit, transcriptFontSize, maxSubagentDepth, ttsSpeed, ttsVoice, ttsSpeakerId })
  if (!settings) throw new Error('Harness did not return saved settings. Reload before retrying.')
  return { data: { ...data, settings: { ...data.settings, ...settings } }, notice: 'General settings saved in Harness.' }
}

const plainKey = key => ({ key, ctrl: false, alt: false, shift: false, meta: false })
export const HOTKEY_ACTIONS = [
  { id: 'newChat', label: 'New chat', binding: { ...plainKey(' '), ctrl: true } },
  { id: 'workspace', label: 'Workspace picker', binding: plainKey('a') },
  { id: 'editor', label: 'Editor', binding: plainKey('c') },
  { id: 'terminal', label: 'Terminal', binding: plainKey('t') },
  { id: 'kanban', label: 'Kanban', binding: plainKey('k') },
  { id: 'notes', label: 'Notes', binding: plainKey('n') },
  { id: 'git', label: 'Git', binding: plainKey('g') },
  { id: 'analytics', label: 'Analytics', binding: plainKey('y') },
]

const sameHotkey = (a, b) => a && b && ['key', 'ctrl', 'alt', 'shift', 'meta'].every(key => a[key] === b[key])

export const resolveHotkeys = (stored = {}) => {
  const hotkeys = { ...Object.fromEntries(HOTKEY_ACTIONS.map(action => [action.id, action.binding])), ...stored }
  const claimed = []
  const actions = [...HOTKEY_ACTIONS].sort((a, b) => Number(Object.hasOwn(stored, b.id)) - Number(Object.hasOwn(stored, a.id)))
  actions.forEach(({ id }) => {
    if (!hotkeys[id]) return
    if (claimed.some(binding => sameHotkey(binding, hotkeys[id]))) hotkeys[id] = null
    else claimed.push(hotkeys[id])
  })
  return hotkeys
}

export const formatHotkey = binding => {
  if (!binding) return 'Disabled'
  const key = binding.key === ' ' ? 'Space' : binding.key.length === 1 ? binding.key.toUpperCase() : `${binding.key[0].toUpperCase()}${binding.key.slice(1)}`
  return [binding.ctrl && 'Ctrl', binding.alt && 'Alt', binding.shift && 'Shift', binding.meta && 'Meta', key].filter(Boolean).join(' + ')
}

export const hotkeyFromEvent = (event, action) => {
  if (event.isComposing || event.keyCode === 229 || event.repeat || event.getModifierState?.('AltGraph')) return null
  if (['Control', 'Alt', 'Shift', 'Meta', 'Dead', 'Unidentified', 'Process', 'Tab', 'Escape'].includes(event.key)) return null
  if (action === 'newChat' && !event.ctrlKey && !event.altKey && !event.metaKey && !/^F([1-9]|1[0-2])$/.test(event.key)) return null
  return { key: event.key.toLowerCase(), ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey }
}

export const loadHotkeys = async client => {
  const { settings } = await client.getUiSettings()
  if (!settings) throw new Error('Harness returned no hotkey settings')
  return { ...settings, hotkeys: resolveHotkeys(settings.hotkeys) }
}

export const saveHotkeys = async (client, data) => {
  const { settings } = await client.setUiSettings({ hotkeys: data.hotkeys })
  if (!settings) throw new Error('Harness did not return saved shortcuts. Reload before retrying.')
  return { data: { ...data, ...settings, hotkeys: resolveHotkeys(settings.hotkeys) }, notice: 'Shortcut saved in Harness.' }
}

export const loadRemotes = async client => {
  const { config } = await client.getRemotes()
  if (!config) throw new Error('Harness returned no remote configuration')
  return { ...config, self: config.self || '', resolver: config.resolver || '', machines: config.machines || [] }
}

export const saveRemotes = async (client, data) => {
  const result = await client.setRemotes({
    ...data,
    self: data.self.trim() || null,
    resolver: data.resolver.trim() || null,
    machines: data.machines.map(machine => ({ ...machine, name: machine.name.trim(), host: machine.host.trim() })),
  })
  if (!result.config) throw new Error('Harness did not return saved remotes. Reload before retrying.')
  return {
    data: { ...data, ...result.config, self: result.config.self || '', resolver: result.config.resolver || '' },
    notice: result.applied ? 'Remotes saved. Routing reloaded.' : 'Remotes saved. Start the Harness nginx service to use these routes.',
  }
}

export const loadDefaults = async client => {
  const [defaults, catalog] = await Promise.all([client.getSessionDefaults(), client.getProviders()])
  if (!defaults?.harness || !defaults.external || !Array.isArray(catalog?.providers)) throw new Error('Harness returned incomplete session defaults or providers')
  return { defaults, providers: catalog.providers }
}

export const saveDefaults = async (client, data) => {
  const defaults = await client.saveSessionDefaults(data.defaults)
  if (!defaults?.harness || !defaults.external) throw new Error('Harness did not return saved defaults. Reload before retrying.')
  return { data: { ...data, defaults: { ...data.defaults, ...defaults } }, notice: 'Session defaults saved.' }
}

export const loadModelWorkspaces = async client => {
  const result = await client.listWorkspaces()
  if (!Array.isArray(result?.workspaces)) throw new Error('Harness returned no workspace list')
  return result.workspaces.filter(workspace => !workspace.deleted)
}

export const loadModelSettings = async client => {
  const [config, catalog] = await Promise.all([client.getModelSettings(), client.getProviders()])
  if (!Array.isArray(config?.settings) || !Array.isArray(catalog?.providers)) throw new Error('Harness returned incomplete workflow settings or providers')
  return { ...config, providers: catalog.providers, changes: {} }
}

export const saveModelSettings = async (client, data) => {
  const config = await client.saveModelSettings(data.changes)
  if (!Array.isArray(config?.settings)) throw new Error('Harness did not return saved workflow settings. Reload before retrying.')
  return { data: { ...data, ...config, changes: {} }, notice: 'Workflow models saved.' }
}

export const PROVIDER_OPTIONS = {
  codex: { reasoningEffort: '', sandbox: 'danger-full-access', approvalPolicy: 'never', webSearch: 'cached' },
  grok: { reasoningEffort: '' },
  claude: { reasoningEffort: '', permissionMode: 'bypassPermissions' },
}

export const providerSessionDefaults = (context, provider, catalog = []) => {
  if (context?.providers?.[provider]) return context.providers[provider]
  if (context?.provider === provider) return context
  const models = catalog.find(item => item.id === provider)?.models || []
  const model = models.find(item => item.isDefault) || models[0]
  return { provider, model: model?.id || null,
    ...(PROVIDER_OPTIONS[provider] ? { [provider]: { ...PROVIDER_OPTIONS[provider], reasoningEffort: model?.defaultReasoningEffort || '' } } : {}),
  }
}

export const optionFields = (provider, model) => {
  const reasoning = { key: 'reasoningEffort', label: 'Reasoning effort', options: [
    ['', `Model default${model?.defaultReasoningEffort ? ` (${model.defaultReasoningEffort})` : ''}`],
    ...(model?.supportedReasoningEfforts || []).map(effort => [effort.reasoningEffort, effort.reasoningEffort]),
  ] }
  if (provider === 'grok') return [reasoning]
  if (provider === 'claude') return [reasoning, { key: 'permissionMode', label: 'Permissions', options: [
    ['default', 'Ask when needed'], ['acceptEdits', 'Auto-accept file edits'], ['auto', 'Auto (classifier decides)'], ['bypassPermissions', 'Bypass all permission checks'],
  ] }]
  if (provider !== 'codex') return []
  return [reasoning,
    { key: 'sandbox', label: 'File access', options: [['read-only', 'Read only'], ['workspace-write', 'Write in workspace'], ['danger-full-access', 'Full system access']] },
    { key: 'approvalPolicy', label: 'Execution approvals', options: [['on-request', 'Ask when needed'], ['never', 'Never ask (deny requests for extra access)']] },
    { key: 'webSearch', label: 'Web search', options: [['disabled', 'Disabled'], ['cached', 'Cached'], ['live', 'Live']] },
  ]
}
