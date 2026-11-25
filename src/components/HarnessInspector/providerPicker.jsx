import Button from '../Button/button'
import './providerPicker.css'

const PROVIDERS = [
  { id: 'claude', label: 'Claude' },
  { id: 'codex', label: 'GPT (Codex)' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'grok', label: 'Grok' },
]

const ProviderPicker = ({ providers, value, onChange, disabled }) => {
  return (
    <div className="harness-providers row" role="group" aria-label="Provider">
      {PROVIDERS.map(entry => {
        const provider = providers.find(item => item.id === entry.id)
        const unavailable = !provider?.implemented || Boolean(provider.error)
        const label = `${entry.label}${unavailable ? ' (unavailable)' : ''}`

        return (
          <Button
            key={entry.id}
            type="button"
            variant="ghost"
            className="harness-providers__button"
            aria-label={label}
            title={provider?.error ? `${label}: ${provider.error}` : label}
            aria-pressed={value === entry.id}
            disabled={disabled || unavailable}
            onClick={() => {
              if (value !== entry.id) onChange(provider)
            }}
          >
            <span className={`harness-providers__icon harness-providers__icon--${entry.id}`} aria-hidden="true" />
          </Button>
        )
      })}
    </div>
  )
}

export default ProviderPicker
