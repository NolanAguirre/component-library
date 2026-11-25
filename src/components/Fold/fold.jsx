import { useState, Children, cloneElement } from 'react'
import { DevScope } from '../DevInspector/devInspector.jsx'
import './styles.css'

/**
 * FoldDisplay — pure display controller.
 *
 * Props:
 *   isOpen  {boolean}  — whether the fold is expanded
 *   toggle  {function} — triggers the open/closed state change
 *   children          — expects <FoldTrigger> and <FoldContent> as children;
 *                       both receive fold:{ isOpen, toggle } via cloneElement
 */
export const FoldDisplay = ({ isOpen = false, toggle = () => {}, children }) => {
  const enhanced = Children.map(children, (child) =>
    cloneElement(child, { fold: { isOpen, toggle } })
  )

  return (
    <div className="fold">
      {enhanced}
    </div>
  )
}

/**
 * FoldTrigger — the clickable header that toggles the fold.
 *
 * Receives fold:{ isOpen, toggle } from FoldDisplay (via cloneElement).
 * Can also accept arbitrary children as label content.
 * devId {string} — instance-root DevScope id
 */
export const FoldTrigger = ({ fold: { isOpen, toggle } = {}, devId, children }) => {
  const node = (
    <button
      type="button"
      className={`fold__trigger${isOpen ? ' fold__trigger--open' : ''}`}
      onClick={toggle}
      aria-expanded={isOpen}
    >
      <span className="fold__trigger-label">{children}</span>
      <span className="fold__trigger-icon" aria-hidden="true">
        {isOpen ? '▲' : '▼'}
      </span>
    </button>
  )
  return devId ? <DevScope id={devId}>{node}</DevScope> : node
}

/**
 * FoldContent — the collapsible content area.
 *
 * Receives fold:{ isOpen } from FoldDisplay (via cloneElement).
 */
export const FoldContent = ({ fold: { isOpen } = {}, children }) => (
  <div
    className={`fold__content${isOpen ? ' fold__content--open' : ''}`}
    aria-hidden={!isOpen}
  >
    <div className="fold__content-inner">
      {children}
    </div>
  </div>
)

/**
 * withFold — state controller HOC.
 *
 * Manages the open/closed state and delegates all rendering to the wrapped
 * display component. Accepts an optional `defaultOpen` prop to set the
 * initial state.
 */
const withFold = (WrappedComponent) => ({ defaultOpen = false, ...props }) => {
  const [isOpen, setIsOpen] = useState(defaultOpen)

  const toggle = () => setIsOpen((prev) => !prev)

  return <WrappedComponent isOpen={isOpen} toggle={toggle} {...props} />
}

const Fold = withFold(FoldDisplay)
export default Fold
