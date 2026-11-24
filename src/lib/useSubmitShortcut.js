import { useLayoutEffect } from 'react'

export const createSubmitKeyHandler = (onSubmit) => (event) => {
  if (event.defaultPrevented || !onSubmit) return
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
  if (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) return
  event.preventDefault()
  if (!event.repeat) onSubmit(event)
}

const useSubmitShortcut = (onSubmit, { enabled = true } = {}) => {
  useLayoutEffect(() => {
    if (!enabled) return
    const handleKeyDown = createSubmitKeyHandler(onSubmit)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [onSubmit, enabled])
}

export default useSubmitShortcut
