import { useState, useRef, useEffect, useLayoutEffect, Children, cloneElement } from 'react'
import { createPortal } from 'react-dom'
import { DevScope } from '../DevInspector/devInspector'
import { fuzzyScore } from '../../lib/fuzzyScore'
import './styles.css'

const MENU_GAP = 4
const VIEWPORT_PAD = 8
const MENU_MAX = 480
const MENU_MIN = 72

// The menu is portalled so an overflow container (a popup panel) cannot scroll
// it out of view. Height is capped to the larger side of the trigger.
const placeMenu = (anchor, menu) => {
  const rect = anchor.getBoundingClientRect()
  const width = Math.min(rect.width, Math.max(0, window.innerWidth - VIEWPORT_PAD * 2))
  const maxLeft = Math.max(VIEWPORT_PAD, window.innerWidth - width - VIEWPORT_PAD)
  const left = Math.min(Math.max(rect.left, VIEWPORT_PAD), maxLeft)

  menu.style.left = `${left}px`
  menu.style.width = `${width}px`

  const spaceBelow = window.innerHeight - rect.bottom - MENU_GAP - VIEWPORT_PAD
  const spaceAbove = rect.top - MENU_GAP - VIEWPORT_PAD
  const openBelow = spaceBelow >= spaceAbove
  const available = Math.max(openBelow ? spaceBelow : spaceAbove, MENU_MIN)
  const list = menu.querySelector('.form-dropdown__items')
  const chrome = Math.max(0, menu.offsetHeight - (list?.offsetHeight ?? 0))
  const listMax = Math.min(MENU_MAX, Math.max(available - chrome, MENU_MIN))

  if (list) list.style.maxHeight = `${listMax}px`

  if (openBelow) {
    menu.style.top = `${rect.bottom + MENU_GAP}px`
    menu.style.bottom = 'auto'
  } else {
    menu.style.top = 'auto'
    menu.style.bottom = `${window.innerHeight - rect.top + MENU_GAP}px`
  }
}

const revealHighlighted = (menu) => {
  const list = menu.querySelector('.form-dropdown__items')
  const highlighted = list?.querySelector('.form-dropdown__item--highlighted')
  if (!list || !highlighted) return

  const listRect = list.getBoundingClientRect()
  const itemRect = highlighted.getBoundingClientRect()
  if (itemRect.top < listRect.top) list.scrollTop -= listRect.top - itemRect.top
  else if (itemRect.bottom > listRect.bottom) list.scrollTop += itemRect.bottom - listRect.bottom
}

// searchValue lets an option render a node as its displayValue and still be filterable
const optionText = (option) => String(option.searchValue ?? option.displayValue ?? option.value ?? '')

const defaultFilterOptions = (options, query) => {
  const normalizedQuery = query.trim()
  if (!normalizedQuery) return options

  return options
    .map((option) => ({
      option,
      score: fuzzyScore(optionText(option), normalizedQuery),
    }))
    .filter((entry) => entry.score !== null)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.option)
}

const commonPrefix = (a, b) => {
  const limit = Math.min(a.length, b.length)
  let index = 0
  while (index < limit && a[index].toLowerCase() === b[index].toLowerCase()) index += 1
  return a.slice(0, index)
}

/**
 * prefixCompletion — longest prefix shared by every option starting with the
 * query, for tab completion. Returns null when nothing starts with the query
 * or the shared prefix adds nothing to what is already typed.
 */
const prefixCompletion = (options, query) => {
  if (!query) return null

  const lowered = query.toLowerCase()
  const matches = options
    .map(optionText)
    .filter((text) => text.toLowerCase().startsWith(lowered))

  if (matches.length === 0) return null

  const completion = matches.reduce(commonPrefix)
  return completion === query ? null : completion
}

/**
 * DropdownTypeaheadTrigger — the button that toggles the typeahead menu.
 *
 * Receives dropdown:{ isOpen, toggle, selected, displayValue } via cloneElement.
 */
export const DropdownTypeaheadTrigger = ({ dropdown: { isOpen, toggle, displayValue } = {}, placeholder = 'Select an option…', children, ...rest }) => (
  <button
    type="button"
    className={`form-dropdown__trigger${isOpen ? ' form-dropdown__trigger--open' : ''}`}
    onClick={toggle}
    aria-haspopup="listbox"
    aria-expanded={isOpen}
    {...rest}
  >
    <span className={`form-dropdown__trigger-label${!displayValue ? ' form-dropdown__trigger-label--placeholder' : ''}`}>
      {children || displayValue || placeholder}
    </span>
    <span className="form-dropdown__trigger-icon" aria-hidden="true">
      {isOpen ? '▲' : '▼'}
    </span>
  </button>
)

/**
 * DropdownTypeaheadMenu — positioned list container.
 *
 * Receives dropdown:{ isOpen, highlightedIndex, select, selected } via cloneElement.
 * Only renders its children when the menu is open. The open menu is portalled to
 * document.body so a scrolling popup cannot clip it or steal the wheel.
 */
export const DropdownTypeaheadMenu = ({
  dropdown: {
    isOpen,
    highlightedIndex,
    select,
    selected,
    filterable = false,
    query = '',
    setQuery = () => {},
    clearQuery = () => {},
    filteredOptions = [],
    canCreate = false,
    createValue = '',
    create = () => {},
    containerRef,
    menuRef,
    keyboardNavigation = false,
    numberSelection = false,
  } = {},
  filterPlaceholder = 'Filter options...',
  emptyMessage = 'No options found',
  createLabel = (value) => `Create "${value}"`,
  children,
}) => {
  useLayoutEffect(() => {
    if (!isOpen || !filterable || keyboardNavigation) return

    // Wait until the portal's menu ref is attached so blur recognizes the input.
    menuRef?.current?.querySelector('.form-dropdown__filter-input')?.focus()
  }, [isOpen, filterable, keyboardNavigation, menuRef])

  useLayoutEffect(() => {
    if (!isOpen) return undefined

    const anchor = containerRef?.current
    const menu = menuRef?.current
    if (!anchor || !menu) return undefined

    const place = () => {
      placeMenu(anchor, menu)
      revealHighlighted(menu)
    }
    const onScroll = (event) => {
      if (menu.contains(event.target)) return
      place()
    }

    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onScroll, true)

    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [isOpen, containerRef, menuRef, query, filteredOptions.length, canCreate, highlightedIndex])

  if (!isOpen) return null

  const childItems = Children.toArray(children)
  const items = childItems.length > 0
    ? filterable
      ? filteredOptions.flatMap((option) => childItems.filter((child) => child.props.value === option.value))
      : childItems
    : filteredOptions.map((opt) => (
      <DropdownTypeaheadItem key={String(opt.value ?? 'null')} value={opt.value} favorite={Boolean(opt.favorite)}>
        {opt.displayValue}
      </DropdownTypeaheadItem>
    ))

  const enhanced = items.map((child, index) =>
    cloneElement(child, {
      shortcut: numberSelection && index < 9 ? index + 1 : undefined,
      favorite: Boolean(child.props.favorite) || Boolean(filteredOptions.find((opt) => opt.value === child.props.value)?.favorite),
      dropdown: { select, selected, highlighted: index === highlightedIndex },
    })
  )

  return createPortal(
    <DevScope id="p4w8n2c">
      <div className="form-dropdown__menu" ref={menuRef}>
        {filterable && (
          <div className="form-dropdown__filter">
            <input
              className="form-dropdown__filter-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={filterPlaceholder}
            />
            {query && (
              <button className="form-dropdown__filter-clear" type="button" onClick={clearQuery} aria-label="Clear filter">
                ×
              </button>
            )}
          </div>
        )}
        {numberSelection && (
          <p className="form-dropdown__keyboard-hint">Arrows / Enter select. 1–9 select outside the filter. Tab to search.</p>
        )}
        {enhanced.length > 0 && (
          <ul className="form-dropdown__items" role="listbox">
            {enhanced}
          </ul>
        )}
        {canCreate ? (
          <button
            type="button"
            className={`form-dropdown__create${highlightedIndex === -1 ? ' form-dropdown__create--highlighted' : ''}`}
            onClick={() => create()}
          >
            {createLabel(createValue)}
          </button>
        ) : (
          enhanced.length === 0 && <div className="form-dropdown__empty">{emptyMessage}</div>
        )}
      </div>
    </DevScope>,
    document.body,
  )
}

/**
 * DropdownTypeaheadItem — individual option.
 *
 * Receives dropdown:{ select, selected, highlighted } via DropdownTypeaheadMenu.
 */
export const DropdownTypeaheadItem = ({ value, children, favorite = false, shortcut, dropdown: { select, selected, highlighted } = {} }) => {
  const isSelected = selected === value

  return (
    <li
      className={`form-dropdown__item${isSelected ? ' form-dropdown__item--selected' : ''}${highlighted ? ' form-dropdown__item--highlighted' : ''}${favorite ? ' form-dropdown__item--favorite' : ''}`}
      role="option"
      aria-selected={isSelected}
      onClick={() => select?.(value)}
    >
      {shortcut && <kbd className="form-dropdown__shortcut">{shortcut}</kbd>}
      {children}
      {favorite ? (
        <span className="form-dropdown__item-favorite" aria-hidden="true">
          ★
          {isSelected && <span className="form-dropdown__item-check">✓</span>}
        </span>
      ) : (
        isSelected && <span className="form-dropdown__item-check" aria-hidden="true">✓</span>
      )}
    </li>
  )
}

/**
 * DropdownTypeaheadDisplay — pure display controller.
 *
 * Manages the rendering of trigger, menu, and items.
 * Clones children (DropdownTypeaheadTrigger, DropdownTypeaheadMenu) and injects
 * the dropdown namespace via cloneElement.
 */
export const DropdownTypeaheadDisplay = ({
  isOpen = false,
  toggle = () => {},
  selected = '',
  select = () => {},
  options = [],
  filteredOptions = options,
  highlightedIndex = -1,
  filterable = false,
  query = '',
  setQuery = () => {},
  clearQuery = () => {},
  canCreate = false,
  createValue = '',
  create = () => {},
  containerRef,
  menuRef,
  handleKeyDown,
  handleBlur,
  keyboardNavigation = false,
  numberSelection = false,
  children,
}) => {
  const displayValue = options.find((opt) => opt.value === selected)?.displayValue ?? ''

  const enhanced = Children.map(children, (child) => {
    if (child.type === DropdownTypeaheadTrigger) {
      return cloneElement(child, {
        dropdown: { isOpen, toggle, selected, displayValue },
      })
    }
    if (child.type === DropdownTypeaheadMenu) {
      return cloneElement(child, {
        dropdown: {
          isOpen,
          highlightedIndex,
          select,
          selected,
          filterable,
          query,
          setQuery,
          clearQuery,
          filteredOptions,
          canCreate,
          createValue,
          create,
          containerRef,
          menuRef,
          keyboardNavigation,
          numberSelection,
        },
      })
    }
    return child
  })

  return (
    <div
      className="form-dropdown"
      ref={containerRef}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
      tabIndex={-1}
    >
      {enhanced}
    </div>
  )
}

/**
 * withDropdownTypeahead — state controller HOC.
 *
 * Manages open state, selected value, highlighted index, and keyboard navigation.
 * Accepts `change` as the action prop (plain verb, per naming convention).
 */
// eslint-disable-next-line react-refresh/only-export-components
export const withDropdownTypeahead = (WrappedComponent) => ({
  defaultValue = '',
  options = [],
  change,
  create,
  filter = false,
  filterable = false,
  filterOptions = defaultFilterOptions,
  keyboardOpenRequest = 0,
  onKeyboardOpen,
  numberSelection = false,
  ...props
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const [keyboardNavigation, setKeyboardNavigation] = useState(false)
  const lastKeyboardRequest = useRef(0)
  const [selected, setSelected] = useState(defaultValue)
  const [query, setQuery] = useState('')
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const containerRef = useRef(null)
  const menuRef = useRef(null)
  const isFilterable = filter || filterable
  const filteredOptions = isFilterable ? filterOptions(options, query) : options
  const normalizedQuery = query.trim()
  const hasExactMatch = options.some((opt) =>
    String(opt.displayValue ?? opt.value ?? '').trim().toLowerCase() === normalizedQuery.toLowerCase()
  )
  const canCreate = Boolean(create) && isFilterable && normalizedQuery.length > 0 && !hasExactMatch
  const Component = WrappedComponent

  // Sync selected with external value changes (form resets, etc.)
  useEffect(() => {
    setSelected(defaultValue)
  }, [defaultValue])

  useEffect(() => {
    if (!isOpen) return

    setHighlightedIndex((prev) => {
      if (filteredOptions.length === 0) return -1
      if (prev >= 0 && prev < filteredOptions.length) return prev
      return 0
    })
  }, [filteredOptions.length, isOpen])

  useLayoutEffect(() => {
    if (!keyboardOpenRequest) {
      lastKeyboardRequest.current = 0
      return
    }
    if (lastKeyboardRequest.current === keyboardOpenRequest) return
    lastKeyboardRequest.current = keyboardOpenRequest
    setKeyboardNavigation(true)
    setQuery('')
    setIsOpen(true)
    const selectedIndex = options.findIndex((opt) => opt.value === selected)
    setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0)
    containerRef.current?.querySelector('.form-dropdown__trigger')?.focus()
    onKeyboardOpen?.()
  }, [keyboardOpenRequest, onKeyboardOpen, options, selected])

  const focusTrigger = () => containerRef.current?.querySelector('.form-dropdown__trigger')?.focus()

  const toggle = () => {
    setKeyboardNavigation(false)
    setIsOpen((prev) => {
      if (prev) {
        setQuery('')
      } else {
        const selectedIndex = filteredOptions.findIndex((opt) => opt.value === selected)
        setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0)
      }
      return !prev
    })
  }

  const select = (value) => {
    setSelected(value)
    setIsOpen(false)
    setQuery('')
    if (numberSelection) focusTrigger()
    if (change) change(value)
  }

  const clearQuery = () => {
    setQuery('')
  }

  const complete = () => {
    const completion = prefixCompletion(options, query)
    if (!completion) return false

    setQuery(completion)
    return true
  }

  const triggerCreate = () => {
    if (!canCreate) return
    setIsOpen(false)
    setQuery('')
    create(normalizedQuery)
  }

  const handleKeyDown = (e) => {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.getModifierState?.('AltGraph')) return
    if (e.ctrlKey || e.altKey || e.metaKey || (e.shiftKey && e.key !== 'Tab')) return
    if (e.repeat && ['Enter', ' ', 'Escape'].includes(e.key)) {
      e.preventDefault()
      return
    }
    if (isOpen && numberSelection && /^[1-9]$/.test(e.key)
      && !e.target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) {
      const option = filteredOptions[Number(e.key) - 1]
      if (option) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) select(option.value)
      }
      return
    }
    if (!isOpen) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault()
        setKeyboardNavigation(numberSelection)
        setIsOpen(true)
        const selectedIndex = filteredOptions.findIndex((opt) => opt.value === selected)
        setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0)
      }
      return
    }

    if (e.target.tagName === 'INPUT' && e.key === ' ') return

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setHighlightedIndex((prev) => filteredOptions.length === 0 ? -1 : (prev + 1) % filteredOptions.length)
        break
      case 'ArrowUp':
        e.preventDefault()
        setHighlightedIndex((prev) => filteredOptions.length === 0 ? -1 : (prev - 1 + filteredOptions.length) % filteredOptions.length)
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
          select(filteredOptions[highlightedIndex].value)
        } else if (canCreate) {
          triggerCreate()
        }
        break
      case 'Tab':
        if (numberSelection && !e.shiftKey && !menuRef.current?.contains(e.target)) {
          const input = menuRef.current?.querySelector('.form-dropdown__filter-input')
          if (input) {
            e.preventDefault()
            input.focus()
            break
          }
        }
        // Only swallow Tab when it completes something, otherwise focus moves on
        if (!e.shiftKey && complete()) e.preventDefault()
        break
      case 'Escape':
        e.preventDefault()
        e.stopPropagation()
        if (numberSelection) focusTrigger()
        setIsOpen(false)
        setQuery('')
        break
      default:
        break
    }
  }

  const handleBlur = (event) => {
    if (!numberSelection || !event.relatedTarget) return
    if (containerRef.current?.contains(event.relatedTarget) || menuRef.current?.contains(event.relatedTarget)) return
    setIsOpen(false)
    setQuery('')
  }

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return

    const handleClickOutside = (e) => {
      const insideField = containerRef.current?.contains(e.target)
      const insideMenu = menuRef.current?.contains(e.target)
      if (!insideField && !insideMenu) {
        setIsOpen(false)
        setQuery('')
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  return (
    <Component
      isOpen={isOpen}
      toggle={toggle}
      selected={selected}
      select={select}
      options={options}
      filteredOptions={filteredOptions}
      highlightedIndex={highlightedIndex}
      filterable={isFilterable}
      query={query}
      setQuery={setQuery}
      clearQuery={clearQuery}
      canCreate={canCreate}
      createValue={normalizedQuery}
      create={triggerCreate}
      containerRef={containerRef}
      menuRef={menuRef}
      handleKeyDown={handleKeyDown}
      handleBlur={handleBlur}
      keyboardNavigation={keyboardNavigation}
      numberSelection={numberSelection}
      {...props}
    />
  )
}

export const DropdownTypeahead = withDropdownTypeahead(DropdownTypeaheadDisplay)

/**
 * FormDropdown — form-integrated dropdown.
 *
 * Receives field:{ name, value, options, onChange, onBlur } from FormField
 * via cloneElement. Bridges the form field interface into the DropdownTypeahead
 * system.
 *
 * Options are sourced from the field config:
 *   options: [{ value: 'eng', displayValue: 'Engineer' }, …]
 */
const FormDropdown = ({ field: { name, value, options = [], onChange, onBlur } = {}, placeholder = 'Select an option…', ...rest }) => {
  const handleChange = (selectedValue) => {
    if (onChange) {
      onChange({ target: { value: selectedValue } })
    }
  }

  return (
    <div id={name} onBlur={onBlur}>
      <DropdownTypeahead
        defaultValue={value}
        options={options}
        change={handleChange}
        {...rest}
      >
        <DropdownTypeaheadTrigger placeholder={placeholder} />
        <DropdownTypeaheadMenu>
          {options.map((opt) => (
            <DropdownTypeaheadItem key={String(opt.value ?? 'null')} value={opt.value}>
              {opt.displayValue}
            </DropdownTypeaheadItem>
          ))}
        </DropdownTypeaheadMenu>
      </DropdownTypeahead>
    </div>
  )
}

export default FormDropdown
