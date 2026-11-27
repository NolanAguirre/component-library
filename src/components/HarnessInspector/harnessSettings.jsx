import { useEffect, useId, useMemo, useRef, useState } from 'react'
import Button from '../Button/button'
import { FormInput, FormLabel, FormSelect } from '../Form/form'
import FormRange from '../FormRange/formRange'
import FormToggle from '../FormToggle/formToggle'
import TtsVoiceSettings from '../TtsVoiceSettings/ttsVoiceSettings'
import { Tab, TabList, TabsDisplay } from '../Tabs/tabs'
import {
  HOTKEY_ACTIONS, PROVIDER_OPTIONS, providerSessionDefaults, formatHotkey, hotkeyFromEvent, optionFields,
  loadDefaults, loadGeneral, loadHotkeys, loadRemotes,
  saveDefaults, saveGeneral, saveHotkeys, saveRemotes, useSettingsResource,
  loadModelWorkspaces, loadModelSettings, saveModelSettings,
} from './harnessSettingsState'
import { preferredWorkspace } from './harnessForms'
import './harnessSettings.css'

const SettingsField = ({ label, hint, children }) => {
  const id = useId()
  return (
    <div className="harness-settings__field column">
      <FormLabel field={{ name: id }}>{label}</FormLabel>
      {children(id, hint ? `${id}-hint` : undefined)}
      {hint && <p id={`${id}-hint`} className="harness-settings__hint">{hint}</p>}
    </div>
  )
}

const SettingsSelect = ({ label, value, options, onChange, hint, disabled }) => {
  const choices = options.some(([key]) => key === value) ? options : [...options, [value, `${value || 'Default'} (saved)`]]
  // Numeric option values preserve case and allow an enabled empty/default choice.
  return (
    <SettingsField label={label} hint={hint}>
      {(name, description) => <FormSelect aria-describedby={description} disabled={disabled} field={{
        name,
        value: String(choices.findIndex(([key]) => key === value)),
        options: choices.map(([, displayValue], index) => ({ value: String(index), displayValue })),
        onChange: event => onChange(choices[Number(event.target.value)][0]),
      }} />}
    </SettingsField>
  )
}

const SettingsText = ({ label, value, onChange, hint, placeholder, required = false }) => {
  return (
    <SettingsField label={label} hint={hint}>
      {(name, description) => <FormInput aria-describedby={description} placeholder={placeholder}
        required={required} autoCapitalize="none" autoComplete="off" spellCheck={false}
        field={{ name, value, onChange: event => onChange(event.target.value) }} />}
    </SettingsField>
  )
}

const Feedback = ({ resource, label }) => {
  return (
    <div className="harness-settings__feedback column" aria-busy={resource.loading || resource.saving}>
      {resource.loading && <p role="status">Loading {label}…</p>}
      {resource.saving && <p role="status">Saving {label}…</p>}
      {resource.notice && <p role="status">{resource.notice}</p>}
      {resource.error && <>
        <p className="harness-settings__error" role="alert">{resource.error}</p>
        {!resource.data && <Button type="button" size="sm" variant="secondary" onClick={resource.retry}>Retry</Button>}
      </>}
    </div>
  )
}

const SaveActions = ({ resource, label }) => {
  return (
    <div className="harness-settings__actions row">
      <Button type="submit" size="sm" loading={resource.saving} disabled={resource.saving || !resource.dirty}>{label}</Button>
      {resource.dirty && <span className="harness-settings__hint">Unsaved changes</span>}
    </div>
  )
}

const GeneralSettings = ({ client }) => {
  const resource = useSettingsResource(client, loadGeneral, saveGeneral)
  const { data } = resource
  const change = (key, value) => resource.change({ ...data, settings: { ...data.settings, [key]: value } })
  return (
    <form className="harness-settings__section column" onSubmit={event => {
      event.preventDefault()
      resource.save()
    }}>
      <h3 className="harness-settings__heading">General</h3>
      <Feedback resource={resource} label="general settings" />
      {data && !resource.loading && <>
        <p className="harness-settings__hint">Spellcheck: <strong>{data.config.spellcheck ? 'On' : 'Off'}</strong>. Configured by the Harness service.</p>
        <fieldset className="harness-settings__fields column" disabled={resource.saving}>
          <SettingsField label="Session naming" hint={!data.config.sessionNaming ? 'The categorizer is not configured.' : 'Automatically name new Harness sessions.'}>
            {(name, description) => <FormToggle disabled={!data.config.sessionNaming || resource.saving} aria-describedby={description}
              field={{ name, value: data.settings.sessionNaming, onChange: event => change('sessionNaming', event.target.checked) }} />}
          </SettingsField>
          <SettingsField label="Audio auto-submit" hint="Send the prompt, including existing text, when recording finishes transcribing.">
            {(name, description) => <FormToggle disabled={resource.saving} aria-describedby={description}
              field={{ name, value: data.settings.audioAutoSubmit, onChange: event => change('audioAutoSubmit', event.target.checked) }} />}
          </SettingsField>
          <SettingsField label="Text-to-speech speed" hint="1× is normal. Higher is faster. Applies to all new speech, including read-aloud and briefings.">
            {(name, description) => <FormRange min={0.5} max={2} step={0.1} showValue={false} aria-describedby={description}
              aria-valuetext={`${data.settings.ttsSpeed} times normal speed`}
              field={{ name, value: data.settings.ttsSpeed, onChange: event => change('ttsSpeed', Number(event.target.value)) }} />}
          </SettingsField>
          <p className="harness-settings__value">{data.settings.ttsSpeed}×</p>
          <TtsVoiceSettings client={client} voice={data.settings.ttsVoice} speakerId={data.settings.ttsSpeakerId}
            disabled={resource.saving}
            onChange={patch => resource.change({ ...data, settings: { ...data.settings, ...patch } })} />
          <SettingsField label="Transcript and prompt text size" hint="12–24 pixels in Harness.">
            {(name, description) => <FormRange min={12} max={24} step={1} showValue={false} aria-describedby={description}
              field={{ name, value: data.settings.transcriptFontSize, onChange: event => change('transcriptFontSize', Math.round(event.target.value)) }} />}
          </SettingsField>
          <p className="harness-settings__value">{data.settings.transcriptFontSize} px</p>
          <SettingsField label="Maximum subagent depth" hint="Root depth is 0. Set 0 to disable delegation, 1 for children, or 2 to let children delegate once.">
            {(name, description) => <FormRange min={0} max={10} step={1} showValue={false} aria-describedby={description}
              field={{ name, value: data.settings.maxSubagentDepth, onChange: event => change('maxSubagentDepth', Math.round(event.target.value)) }} />}
          </SettingsField>
          <p className="harness-settings__value">{data.settings.maxSubagentDepth}</p>
          <SaveActions resource={resource} label="Save general settings" />
        </fieldset>
      </>}
    </form>
  )
}

const HotkeySettings = ({ client, active }) => {
  const resource = useSettingsResource(client, loadHotkeys, saveHotkeys)
  const [recording, setRecording] = useState(null)
  const [hint, setHint] = useState('')
  const swallowedKeys = useRef(new Set())
  const recordingClient = useRef(client)
  const cancel = () => {
    setRecording(null)
    setHint('')
  }

  useEffect(() => {
    setRecording(null)
    setHint('')
    swallowedKeys.current.clear()
    recordingClient.current = client
  }, [client, active])

  const change = (action, binding) => {
    cancel()
    resource.save({ ...resource.data, hotkeys: { ...resource.data.hotkeys, [action]: binding } })
  }
  const record = (event, action) => {
    if (recording !== action || recordingClient.current !== client || event.key === 'Tab') return
    event.preventDefault()
    event.stopPropagation()
    swallowedKeys.current.add(event.key)
    if (event.isComposing || event.keyCode === 229 || event.repeat) return
    if (event.key === 'Escape') {
      cancel()
      return
    }
    const binding = hotkeyFromEvent(event, action)
    if (!binding) {
      setHint(action === 'newChat' ? 'Use Ctrl, Alt, or Meta with a key, or F1–F12.' : 'Press a key with optional modifiers.')
      return
    }
    change(action, binding)
  }

  return (
    <section className="harness-settings__section column" aria-label="Harness hotkeys" data-hotkey-recorder data-hotkeys-ignore>
      <h3 className="harness-settings__heading">Hotkeys</h3>
      <p className="harness-settings__hint">Changes save immediately to Harness. These bindings control Harness, not this host app.</p>
      <p className="harness-settings__hint">New chat works while typing in Harness. Other shortcuts work outside inputs and terminals, when their workspace panels are enabled.</p>
      <Feedback resource={resource} label="shortcuts" />
      {resource.data && !resource.loading && <div className="harness-settings__hotkeys column">
        {HOTKEY_ACTIONS.map(({ id, label, binding }) => {
          const current = resource.data.hotkeys[id]
          return (
            <div key={id} className="harness-settings__hotkey card-section column">
              <span className="harness-settings__label">{label}</span>
              <div className="harness-settings__actions row">
                <Button type="button" variant="secondary" size="sm" disabled={resource.saving}
                  aria-label={`${label}: ${formatHotkey(current)}. Change shortcut`} aria-pressed={recording === id}
                  onClick={() => {
                    setRecording(id)
                    setHint('Press a shortcut. Escape cancels. Tab moves focus.')
                  }}
                  onKeyDownCapture={event => record(event, id)}
                  onKeyUpCapture={event => {
                    if (swallowedKeys.current.delete(event.key)) {
                      event.preventDefault()
                      event.stopPropagation()
                    }
                  }}
                  onBlur={cancel}>
                  {recording === id ? 'Press a shortcut…' : formatHotkey(current)}
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={resource.saving || !current}
                  aria-label={`Clear ${label} shortcut`} onClick={() => change(id, null)}>Clear</Button>
                <Button type="button" variant="ghost" size="sm" disabled={resource.saving}
                  aria-label={`Reset ${label} shortcut`} onClick={() => change(id, binding)}>Reset</Button>
              </div>
            </div>
          )
        })}
        <p className="harness-settings__hint">If Harness reports a conflict, clear the other binding or choose another shortcut.</p>
        {hint && <p className="harness-settings__hint" role="status">{hint}</p>}
      </div>}
    </section>
  )
}

const RemoteSettings = ({ client }) => {
  const resource = useSettingsResource(client, loadRemotes, saveRemotes)
  const config = resource.data
  const updateMachine = (index, key, value) => resource.change({
    ...config,
    self: key === 'name' && config.self && config.self === config.machines[index].name ? value : config.self,
    machines: config.machines.map((machine, position) => position === index ? { ...machine, [key]: value } : machine),
  })
  return (
    <form className="harness-settings__section column" onSubmit={event => {
      event.preventDefault()
      resource.save()
    }}>
      <h3 className="harness-settings__heading">Remotes</h3>
      <p className="harness-settings__hint">Connect other Harness instances. Their workspaces appear as workspace@name.</p>
      <Feedback resource={resource} label="remotes" />
      {config && !resource.loading && <fieldset className="harness-settings__fields column" disabled={resource.saving}>
        {!config.machines.length && <p className="harness-settings__hint">No remote machines configured.</p>}
        {config.machines.map((machine, index) => {
          return (
            <section className="harness-settings__machine card-section column" key={index} aria-label={`Remote ${index + 1}`}>
              <SettingsText label="Name" value={machine.name} required placeholder="enclave-host"
                hint="Lowercase letters, numbers, hyphens, and underscores." onChange={value => updateMachine(index, 'name', value)} />
              <SettingsText label="Address" value={machine.host} required placeholder="10.0.0.20:6060"
                hint="Nginx host and port, without http:// or a path. Existing SSH tunnel addresses are supported."
                onChange={value => updateMachine(index, 'host', value)} />
              <div className="harness-settings__actions row">
                <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${machine.name || `remote ${index + 1}`}`}
                  onClick={() => resource.change({
                    ...config,
                    self: config.self === machine.name ? '' : config.self,
                    machines: config.machines.filter((_, position) => position !== index),
                  })}>Remove</Button>
              </div>
            </section>
          )
        })}
        <div className="harness-settings__actions row">
          <Button type="button" variant="secondary" size="sm"
            onClick={() => resource.change({ ...config, machines: [...config.machines, { name: '', host: '' }] })}>Add remote</Button>
        </div>
        <SettingsText label="DNS resolver" value={config.resolver} placeholder="10.0.0.1"
          hint="Required for hostnames. Optional for IP addresses. Use a DNS server that can resolve the remote names."
          onChange={resolver => resource.change({ ...config, resolver })} />
        <SettingsSelect label="Local machine route" value={config.self}
          hint="Only select a route that points back to this machine."
          options={[
            ['', 'Use local services directly'],
            ...[...new Set(config.machines.map(machine => machine.name).filter(Boolean))].map(name => [name, name]),
          ]} onChange={self => resource.change({ ...config, self })} />
        <SaveActions resource={resource} label="Save remotes" />
      </fieldset>}
    </form>
  )
}

const CONTEXTS = [
  { id: 'harness', label: 'Harness', description: 'New sessions opened in Harness, including keyboard shortcuts.' },
  { id: 'external', label: 'External callers', description: 'New sessions from the dev inspector, CLI, and API callers.' },
]

const SessionDefaults = ({ client }) => {
  const resource = useSettingsResource(client, loadDefaults, saveDefaults)
  const [editing, setEditing] = useState({})
  const { data } = resource
  const change = (context, preset) => resource.change({ ...data, defaults: { ...data.defaults, [context]: preset } })
  return (
    <form className="harness-settings__section column" onSubmit={event => {
      event.preventDefault()
      resource.save()
    }}>
      <h3 className="harness-settings__heading">Session defaults</h3>
      <p className="harness-settings__hint">Choose a default provider and save starting settings for each provider. Explicit caller choices take priority.</p>
      <Feedback resource={resource} label="session defaults" />
      {data && !resource.loading && <fieldset className="harness-settings__fields column" disabled={resource.saving}>
        {CONTEXTS.map(context => {
          const defaults = data.defaults[context.id]
          const editingProvider = editing[context.id] || defaults.provider
          const preset = providerSessionDefaults(defaults, editingProvider, data.providers)
          const provider = data.providers.find(item => item.id === preset.provider)
          const models = provider?.models || []
          const model = models.find(item => item.id === preset.model) || models.find(item => item.isDefault) || models[0]
          const settings = { ...PROVIDER_OPTIONS[preset.provider], ...preset[preset.provider] }
          const update = next => change(context.id, {
            ...defaults,
            ...(editingProvider === defaults.provider ? next : {}),
            providers: { ...defaults.providers, [editingProvider]: next },
          })
          return (
            <section key={context.id} className="harness-settings__preset card-section column" aria-label={`${context.label} defaults`}>
              <h4 className="harness-settings__heading">{context.label}</h4>
              <p className="harness-settings__hint">{context.description}</p>
              <SettingsSelect label="Default provider" value={defaults.provider}
                options={data.providers.map(item => [item.id, `${item.displayName || item.name || item.id}${!item.implemented || item.error ? ' (unavailable)' : ''}`])}
                onChange={next => {
                  setEditing(previous => ({ ...previous, [context.id]: editingProvider }))
                  change(context.id, { ...defaults, ...providerSessionDefaults(defaults, next, data.providers) })
                }} />
              <SettingsSelect label="Edit provider settings" value={editingProvider}
                hint="Editing settings does not change the default provider."
                options={data.providers.map(item => [item.id, item.displayName || item.name || item.id])}
                onChange={next => setEditing(previous => ({ ...previous, [context.id]: next }))} />
              <SettingsSelect label="Model" value={preset.model || ''}
                options={[
                  ['', 'Provider default'],
                  ...models.map(item => [item.id, item.displayName || item.id]),
                ]}
                onChange={next => update({
                  ...preset,
                  model: next || null,
                  ...(PROVIDER_OPTIONS[preset.provider] ? { [preset.provider]: { ...settings, reasoningEffort: '' } } : {}),
                })} />
              {optionFields(preset.provider, model).map(field => {
                return <SettingsSelect key={field.key} label={field.label} value={settings[field.key] ?? ''} options={field.options}
                  onChange={next => update({ ...preset, [preset.provider]: { ...settings, [field.key]: next } })} />
              })}
              {preset.provider === 'cursor' && <p className="harness-settings__hint">Cursor has no additional session default options.</p>}
              {(!provider || !provider.implemented || provider.error) && <p className="harness-settings__warning" role="status">{provider?.error || `${preset.provider} is unavailable.`}</p>}
            </section>
          )
        })}
        <SaveActions resource={resource} label="Save defaults" />
      </fieldset>}
    </form>
  )
}

const WorkflowModelFields = ({ client }) => {
  const resource = useSettingsResource(client, loadModelSettings, saveModelSettings)
  const { data } = resource
  const change = (id, value) => resource.change({ ...data, changes: { ...data.changes, [id]: value } })
  const groups = new Map()
  for (const setting of data?.settings || []) {
    const label = setting.group || 'Workflow models'
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push(setting)
  }

  return (
    <form className="harness-settings__section column" onSubmit={event => {
      event.preventDefault()
      resource.save()
    }}>
      <Feedback resource={resource} label="workflow models" />
      {data && !resource.loading && <fieldset className="harness-settings__fields column" disabled={resource.saving}>
        {[...groups].map(([group, entries]) => {
          return (
            <section key={group} className="harness-settings__section column" aria-label={group}>
              <h3 className="harness-settings__heading">{group}</h3>
              {entries.map(setting => {
                const changed = Object.hasOwn(data.changes, setting.id)
                const value = changed ? data.changes[setting.id] || setting.default : setting.value
                const inherited = value.model === 'inherit'
                const available = data.providers.filter(provider => provider.implemented && !provider.error
                  && (!setting.supportedProviders || setting.supportedProviders.includes(provider.id))
                  && !(provider.id === 'grok' && setting.mode && setting.mode !== 'agent'))
                const provider = data.providers.find(item => item.id === value.provider)
                const models = provider?.models || []
                const model = models.find(item => item.id === value.model) || models.find(item => item.isDefault) || models[0]
                const options = { ...PROVIDER_OPTIONS[value.provider], ...value[value.provider] }
                const overridden = changed ? data.changes[setting.id] !== null : Object.hasOwn(data.values || {}, setting.id)
                const update = next => change(setting.id, next)
                return (
                  <section key={setting.id} className="harness-settings__preset card-section column" aria-label={setting.label}>
                    <h4 className="harness-settings__heading">{setting.label}</h4>
                    {setting.description && <p className="harness-settings__hint">{setting.description}</p>}
                    <SettingsSelect label="Provider" value={inherited ? 'inherit' : value.provider}
                      options={[
                        ...(setting.allowInherit ? [['inherit', 'Inherit parent provider and model']] : []),
                        ...available.map(item => [item.id, item.displayName || item.name || item.id]),
                      ]}
                      onChange={next => update(next === 'inherit' ? { model: 'inherit' } : { provider: next, model: null })} />
                    {inherited ? <p className="harness-settings__hint">Uses the parent’s provider, model, and options when this call starts.</p> : <>
                      <SettingsSelect label="Model" value={value.model || ''}
                        options={[
                          ['', 'Provider default'],
                          ...models.map(item => [item.id, item.displayName || item.id]),
                        ]}
                        onChange={next => update({ ...value, model: next || null,
                          ...(value[value.provider] ? { [value.provider]: { ...value[value.provider], reasoningEffort: '' } } : {}),
                        })} />
                      {optionFields(value.provider, model).map(field => {
                        return <SettingsSelect key={field.key} label={field.label} value={options[field.key] ?? ''} options={field.options}
                          onChange={next => update({ ...value, [value.provider]: { ...value[value.provider], [field.key]: next } })} />
                      })}
                      {!available.some(item => item.id === value.provider) && <p className="harness-settings__warning" role="status">
                        {provider?.error || `${value.provider} is unavailable for this call.`}
                      </p>}
                      {value.model && !models.some(item => item.id === value.model) && <p className="harness-settings__warning">The saved model is not in the current catalog.</p>}
                    </>}
                    <div className="harness-settings__actions row">
                      <Button type="button" variant="ghost" size="sm" disabled={!overridden}
                        aria-label={`Reset ${setting.label} to its registered default`} onClick={() => change(setting.id, null)}>Reset to default</Button>
                      {!overridden && <span className="harness-settings__hint">Using registered default</span>}
                    </div>
                  </section>
                )
              })}
            </section>
          )
        })}
        {!data.settings.length && <p className="harness-settings__hint">No workflow model settings are registered.</p>}
        <SaveActions resource={resource} label="Save workflow models" />
      </fieldset>}
    </form>
  )
}

const WorkflowModels = ({ client, workspace, preferredWorkspaceId }) => {
  const scopes = useSettingsResource(client, loadModelWorkspaces, null)
  const [selection, setSelection] = useState(null)
  const selected = selection?.client === client ? selection.id : null
  const workspaceId = selected ?? preferredWorkspace(scopes.data || [], workspace, preferredWorkspaceId)?.id ?? ''
  const scopedClient = useMemo(() => ({
    getProviders: () => client.getProviders(),
    getModelSettings: () => client.getModelSettings(workspaceId),
    saveModelSettings: values => client.patchModelSettings(workspaceId, values),
  }), [client, workspaceId])
  return (
    <section className="harness-settings__section column" aria-label="Workflow models">
      <p className="harness-settings__hint">Settings come from the available plugins and internal services. Changes apply to future calls. Per-run choices take priority.</p>
      <Feedback resource={scopes} label="workspaces" />
      {!scopes.loading && <>
        <SettingsSelect label="Plugin workspace" value={workspaceId}
          hint="Choose which workspace’s plugins to show. Saved choices apply globally to each registered setting."
          options={[
            ['', 'Global plugins'],
            ...(scopes.data || []).map(item => [item.id, item.name || item.cwd || item.id]),
          ]} onChange={id => setSelection({ client, id })} />
        <WorkflowModelFields client={scopedClient} />
      </>}
    </section>
  )
}

const HarnessSettings = ({ client, workspace, preferredWorkspaceId }) => {
  const [tab, setTab] = useState(0)
  return (
    <div className="harness-settings column" data-hotkeys-ignore>
      <p className="harness-settings__intro">Settings are saved in Harness and apply to its sessions.</p>
      <TabsDisplay index={tab} select={setTab}>
        <TabList>
          <Tab>General</Tab>
          <Tab>Hotkeys</Tab>
          <Tab>Remotes</Tab>
          <Tab>Session defaults</Tab>
          <Tab>Workflow models</Tab>
        </TabList>
      </TabsDisplay>
      <div hidden={tab !== 0} role="tabpanel" aria-label="General"><GeneralSettings client={client} /></div>
      <div hidden={tab !== 1} role="tabpanel" aria-label="Hotkeys"><HotkeySettings client={client} active={tab === 1} /></div>
      <div hidden={tab !== 2} role="tabpanel" aria-label="Remotes"><RemoteSettings client={client} /></div>
      <div hidden={tab !== 3} role="tabpanel" aria-label="Session defaults"><SessionDefaults client={client} /></div>
      {tab === 4 && <div role="tabpanel" aria-label="Workflow models"><WorkflowModels client={client} workspace={workspace} preferredWorkspaceId={preferredWorkspaceId} /></div>}
    </div>
  )
}

export default HarnessSettings
