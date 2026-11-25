import { createElement } from 'react'
import createHarnessClient from './harnessClient'
import createVoiceClient from './voiceClient'
import SessionExplorer from './sessionExplorer'

const harnessIcon = () => createElement('svg', {
  width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': true,
},
  createElement('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
  createElement('path', { d: 'm7 9 3 3-3 3m6 0h4' }),
)

/**
 * createHarnessPlugin — harness prompt and session logs for DevInspector.
 *
 *   const { forms, views } = createHarnessPlugin({ baseUrl: '/vpr/harness-api', workspace: { name: 'vpr' } })
 *   <DevInspector forms={forms} views={views}>…</DevInspector>
 *
 * The view has two tabs: Send (the harness prompt) and Logs (sessions and output).
 *
 * Options:
 *   client               {object}  — harness client (see harnessClient.js); used instead of baseUrl
 *   baseUrl              {string}  — harness API proxy path for the default fetch client
 *   workspace            {object}  — { name, cwdPatterns: RegExp[], label } used to preselect a workspace
 *   preferredWorkspaceId {string}  — fallback workspace id when nothing matches
 *   speech               {boolean} — opt into microphone dictation (default false)
 *   voiceBaseUrl         {string}  — voice API path (default /api/voice), overrides client speech methods
 */
const createHarnessPlugin = ({ client, baseUrl, workspace, preferredWorkspaceId, speech = false, voiceBaseUrl } = {}) => {
  const harness = client || createHarnessClient({ baseUrl, voiceBaseUrl })
  const voiceClient = speech === true
    ? voiceBaseUrl === undefined && typeof harness.getVoiceConfig === 'function' && typeof harness.transcribeAudio === 'function'
      ? {
        getVoiceConfig: options => harness.getVoiceConfig(options),
        transcribeAudio: (audio, options) => harness.transcribeAudio(audio, options),
      }
      : createVoiceClient({ voiceBaseUrl })
    : null
  return {
    forms: [],
    views: [{
      id: 'harness',
      title: 'Harness',
      icon: harnessIcon(),
      component: SessionExplorer,
      props: { client: harness, workspace, preferredWorkspaceId, voiceClient },
    }],
  }
}

export default createHarnessPlugin
