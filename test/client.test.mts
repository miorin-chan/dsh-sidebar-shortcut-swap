import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import React, { useSyncExternalStore } from 'react'
import TestRenderer, { act } from 'react-test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const require = createRequire(import.meta.url)

// Minimal stand-in for seeded host primitives when exercising the built client bundle under Node.
const primitivesStub = {
  Button({ children, icon, variant: _variant, size: _size, ...rest }) {
    return React.createElement('button', { type: 'button', ...rest }, icon, children)
  },
  IconKeyboardOutlineMedium({ size }) {
    return React.createElement('svg', { 'data-icon': 'keyboard', width: size, height: size })
  },
  ShortcutKeys({ keys, className }) {
    return React.createElement(
      'span',
      { className, 'data-shortcut-keys': keys.join(' ') },
      ...keys.map((key, index) => React.createElement('kbd', { key: index }, key)),
    )
  },
  StateDot({ state }) {
    return React.createElement('span', { 'data-state-dot': state })
  },
}

let registration
globalThis.window = { __ModuleLoader__: { load(entry) { registration = entry } } }
await import('../client.js')
assert.equal(registration.id, '@miorin/dsh-sidebar-shortcut-swap')
const plugin = registration.factory(id => (id === '@deepseek-ai/dsh-client-ui-primitives' ? primitivesStub : require(id)))

const PACKAGE = '@miorin/dsh-sidebar-shortcut-swap'
const NS = 'dsh-sidebar-shortcut-swap'
const LEFT = 'sidebar.left.toggle'
const RIGHT = 'sidebar.right.toggle'
const leftKey = { code: 'KeyB', modifiers: ['meta'] }
const rightKey = { code: 'KeyB', modifiers: ['meta', 'alt'] }
const customKey = { code: 'KeyK', modifiers: ['meta', 'shift'] }
const chordKey = { code: 'KeyF', secondCode: 'KeyG', modifiers: [] }
const ids = [LEFT, RIGHT]

function formatKeys(binding) {
  if (!binding) return []
  const mods = binding.modifiers.map(m => ({ meta: '⌘', alt: '⌥', shift: '⇧', control: '⌃', primary: '⌘' }[m] ?? m))
  const key = binding.code.replace(/^Key/, '')
  const second = binding.secondCode ? [binding.secondCode.replace(/^Key/, '')] : []
  return [...mods, key, ...second]
}

function sameBinding(a, b) {
  if (a == null || b == null) return a === b
  return a.code === b.code && a.secondCode === b.secondCode && a.modifiers.join(',') === b.modifiers.join(',')
}

function fixture({
  overrides = {},
  defaults = { [LEFT]: leftKey, [RIGHT]: rightKey },
  status: initialStatus = 'ready',
  missingCommand = false,
  leftIssue = null,
  rightIssue = null,
  leftConflicts = [],
  rightConflicts = [],
  failAt = 0,
  failStatus = 'write-failed',
  failRollback = false,
  staleAt = 0,
  beforeStale,
  beforeFailure,
  pauseEdit,
} = {}) {
  let revision = 0
  let sequence = 0
  let preferences = { ...overrides }
  let status = initialStatus
  const listeners = new Set()
  const buildConfig = () => ({
    status,
    revision: `rev-${revision}`,
    sequence,
    error: status === 'unreadable' ? 'invalid' : null,
    usingDefaults: Object.keys(preferences).length === 0,
    document: { schemaVersion: 2, profiles: { 'desktop:macos': { ...preferences } } },
  })
  const buildCatalog = () => (missingCommand ? [LEFT] : ids).map((id) => {
    const modified = Object.hasOwn(preferences, id)
    const binding = modified ? preferences[id] : (defaults[id] ?? null)
    return {
      id,
      label: id === LEFT ? 'Toggle left sidebar' : 'Toggle right sidebar',
      aliases: [],
      keys: formatKeys(binding),
      aria: undefined,
      binding,
      modified,
      issue: id === LEFT ? leftIssue : rightIssue,
      conflicts: id === LEFT ? leftConflicts : rightConflicts,
    }
  })
  let cachedConfig = buildConfig()
  let cachedCatalog = buildCatalog()
  const snapshot = () => cachedConfig
  const catalogSnapshot = () => cachedCatalog
  const emit = () => {
    cachedConfig = buildConfig()
    cachedCatalog = buildCatalog()
    for (const callback of [...listeners]) callback()
  }
  const observable = getSnapshot => ({
    getSnapshot,
    subscribe(callback) {
      listeners.add(callback)
      return () => listeners.delete(callback)
    },
  })

  const calls = []
  let rollbackCalls = 0
  const shortcuts = {
    runtime: 'desktop',
    platform: 'macos',
    config: observable(snapshot),
    catalog: observable(catalogSnapshot),
    async edit(operation, expected) {
      if (pauseEdit) await pauseEdit(operation, calls.length + 1)
      calls.push(operation)
      const callIndex = calls.length
      if (expected !== `rev-${revision}`) {
        return { status: 'stale', snapshot: snapshot() }
      }
      if (callIndex === staleAt) {
        preferences = beforeStale?.(preferences) ?? preferences
        revision += 1
        sequence += 1
        emit()
        return { status: 'stale', snapshot: snapshot() }
      }
      if (callIndex === failAt) {
        preferences = beforeFailure?.(preferences) ?? preferences
        revision += 1
        sequence += 1
        emit()
        return { status: failStatus, snapshot: snapshot() }
      }
      if (failRollback && failAt > 0 && callIndex > failAt) {
        rollbackCalls += 1
        return { status: 'write-failed', snapshot: snapshot() }
      }
      if (operation.type === 'reset') delete preferences[operation.id]
      else preferences[operation.id] = operation.binding
      revision += 1
      sequence += 1
      emit()
      return { status: 'saved', snapshot: snapshot() }
    },
  }

  const dictionaries = new Map()
  const registeredSlots = new Map()
  const disposers = []

  const ctx = {
    shortcuts,
    effect(install) {
      const off = install()
      if (typeof off === 'function') disposers.push(off)
      return () => { if (typeof off === 'function') off() }
    },
    locale: {
      register(ns, labels) {
        dictionaries.set(ns, labels)
        return () => { dictionaries.delete(ns) }
      },
    },
    slots: {
      inject(slotName, install) {
        const off = install()
        disposers.push(() => { if (typeof off === 'function') off() })
        return () => { if (typeof off === 'function') off() }
      },
      register(options, component) {
        registeredSlots.set(options.name, { options, component })
        return () => {
          if (registeredSlots.get(options.name)?.component === component) registeredSlots.delete(options.name)
        }
      },
    },
  }

  plugin.apply(ctx)

  function makeHooks(injected) {
    return {
      triggerSwap: injected.triggerSwap,
      useConfig: selector => selector(useSyncExternalStore(injected.hooks.config.subscribe, injected.hooks.config.getSnapshot)),
      useCatalog: selector => selector(useSyncExternalStore(injected.hooks.catalog.subscribe, injected.hooks.catalog.getSnapshot)),
      useAction: selector => selector(useSyncExternalStore(injected.hooks.action.subscribe, injected.hooks.action.getSnapshot)),
    }
  }

  function translate(locale = 'en') {
    const dict = dictionaries.get(NS)[locale]
    return key => dict[key]
  }

  function renderSlot(slotName, extraProps = {}, locale = 'en') {
    const entry = registeredSlots.get(slotName)
    assert.ok(entry, `slot ${slotName} should be registered`)
    const injected = entry.options.inject()
    const props = { ...makeHooks(injected), t: translate(locale), ...extraProps }
    let renderer
    act(() => {
      renderer = TestRenderer.create(React.createElement(entry.component, props))
    })
    return { renderer, entry, injected }
  }

  return {
    calls,
    listeners,
    dictionaries,
    registeredSlots,
    rollbackCalls: () => rollbackCalls,
    current: () => ({ ...preferences }),
    effective: () => {
      const rows = catalogSnapshot()
      return {
        left: rows.find(r => r.id === LEFT)?.binding ?? null,
        right: rows.find(r => r.id === RIGHT)?.binding ?? null,
      }
    },
    setPreferences(next) {
      preferences = { ...next }
      revision += 1
      sequence += 1
      emit()
    },
    setStatus(next) {
      status = next
      revision += 1
      sequence += 1
      emit()
    },
    bumpRevision() {
      revision += 1
      sequence += 1
      emit()
    },
    injected(slotName = 'plugins.bundle.config') {
      const entry = registeredSlots.get(slotName)
      assert.ok(entry, `slot ${slotName} should be registered`)
      return entry.options.inject()
    },
    renderDetail(view = 'page', locale = 'en') {
      return renderSlot('plugins.bundle.config', { view }, locale)
    },
    renderGeneral(locale = 'en') {
      return renderSlot('settings.general.group.interaction.item', {}, locale)
    },
    dispose() {
      for (const off of disposers.reverse()) off()
      disposers.length = 0
    },
  }
}

test('declares shortcuts, locale, and slots services and performs zero writes on enable', () => {
  assert.deepEqual([...plugin.inject], ['shortcuts', 'locale', 'slots'])
  const f = fixture()
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.current(), {})

  const detail = f.registeredSlots.get('plugins.bundle.config')
  assert.equal(detail.options.key, PACKAGE)
  assert.equal(detail.options.locale, NS)

  const general = f.registeredSlots.get('settings.general.group.interaction.item')
  assert.equal(general.options.id, NS)
  assert.equal(general.options.order, 25)
  assert.equal(general.options.locale, NS)

  // All 8 locales have identical key coverage.
  const dict = f.dictionaries.get(NS)
  const expectedKeys = Object.keys(dict.en).sort()
  for (const locale of ['en', 'zh', 'ja', 'de', 'es', 'fr', 'pt', 'ru']) {
    assert.deepEqual(Object.keys(dict[locale]).sort(), expectedKeys)
    for (const key of expectedKeys) assert.ok(dict[locale][key].trim().length > 0, `empty ${locale}.${key}`)
  }

  f.dispose()
  assert.equal(f.listeners.size, 0)
  assert.equal(f.registeredSlots.size, 0)
  assert.equal(f.dictionaries.size, 0)
})

test('swaps live shortcuts on click, swaps back on second click, and adapts to later custom edits without stored state', async () => {
  const other = { code: 'KeyG', modifiers: ['meta'] }
  const f = fixture({ overrides: { 'other.command': other } })
  const { renderer } = f.renderDetail('page', 'zh')

  // Initial keycaps show defaults; button is enabled.
  const button = () => renderer.root.findByProps({ 'data-dsh-sidebar-shortcut-swap-button': '' })
  assert.equal(button().props.disabled, false)
  const pairText = () => renderer.root.findAllByProps({ 'data-shortcut-keys': undefined })
    .filter(node => typeof node.props['data-shortcut-keys'] === 'string')
  const keys = () => renderer.root.findAll(node => node.props['data-shortcut-keys'] !== undefined)
    .map(node => node.props['data-shortcut-keys'])
  assert.deepEqual(keys(), ['⌘ B', '⌘ ⌥ B'])

  // Click 1: swaps defaults (⌘B, ⌥⌘B) -> (⌥⌘B, ⌘B).
  await act(async () => { button().props.onClick() })
  assert.deepEqual(f.calls, [
    { type: 'set', id: LEFT, binding: null },
    { type: 'set', id: RIGHT, binding: leftKey },
    { type: 'set', id: LEFT, binding: rightKey },
  ])
  assert.deepEqual(f.current(), { 'other.command': other, [LEFT]: rightKey, [RIGHT]: leftKey })
  assert.deepEqual(keys(), ['⌘ ⌥ B', '⌘ B'])
  assert.equal(renderer.root.findByProps({ role: 'status' }).children.join(''), '已交换左右侧栏快捷键。')

  // Click 2: swaps current values right back (⌥⌘B, ⌘B) -> (⌘B, ⌥⌘B).
  await act(async () => { button().props.onClick() })
  assert.deepEqual(f.effective(), { left: leftKey, right: rightKey })
  assert.deepEqual(keys(), ['⌘ B', '⌘ ⌥ B'])

  // External custom edit changes LEFT to customKey; notice clears automatically.
  act(() => { f.setPreferences({ 'other.command': other, [LEFT]: customKey, [RIGHT]: rightKey }) })
  assert.equal(renderer.root.findAllByProps({ role: 'status' }).length, 0)
  assert.deepEqual(keys(), ['⌘ ⇧ K', '⌘ ⌥ B'])

  // Click 3: swaps live custom pair (customKey, rightKey) -> (rightKey, customKey).
  await act(async () => { button().props.onClick() })
  assert.deepEqual(f.effective(), { left: rightKey, right: customKey })
  assert.deepEqual(keys(), ['⌘ ⌥ B', '⌘ ⇧ K'])

  // Unrelated command stays untouched throughout.
  assert.deepEqual(f.current()['other.command'], other)
  assert.ok(pairText)
  act(() => { renderer.unmount() })
  f.dispose()
})

test('swaps cleanly when one side is unbound or uses a two-key chord', async () => {
  // Left bound, right unbound -> 2-step move, then click again moves back.
  const f1 = fixture({ overrides: { [RIGHT]: null } })
  const inj1 = f1.injected('settings.general.group.interaction.item')
  let outcome = await inj1.triggerSwap()
  assert.equal(outcome.status, 'swapped')
  assert.deepEqual(f1.calls, [
    { type: 'set', id: LEFT, binding: null },
    { type: 'set', id: RIGHT, binding: leftKey },
  ])
  assert.deepEqual(f1.effective(), { left: null, right: leftKey })

  f1.calls.length = 0
  outcome = await inj1.triggerSwap()
  assert.equal(outcome.status, 'swapped')
  assert.deepEqual(f1.calls, [
    { type: 'set', id: RIGHT, binding: null },
    { type: 'set', id: LEFT, binding: leftKey },
  ])
  assert.deepEqual(f1.effective(), { left: leftKey, right: null })
  f1.dispose()

  // Two-key chord preserved across swap.
  const f2 = fixture({ overrides: { [LEFT]: chordKey } })
  const inj2 = f2.injected()
  const res = await inj2.triggerSwap()
  assert.equal(res.status, 'swapped')
  assert.equal(sameBinding(f2.effective().left, rightKey), true)
  assert.equal(sameBinding(f2.effective().right, chordKey), true)
  f2.dispose()
})

test('disables swap and makes zero writes when loading, unreadable, both unbound, identical, or conflicted', async () => {
  const cases = [
    { name: 'loading', opts: { status: 'loading' }, reason: 'loading', role: 'status' },
    { name: 'missing', opts: { missingCommand: true }, reason: 'loading', role: 'status' },
    { name: 'unreadable', opts: { status: 'unreadable' }, reason: 'unreadable', role: 'alert' },
    { name: 'unbound', opts: { overrides: { [LEFT]: null, [RIGHT]: null } }, reason: 'unbound', role: 'status' },
    {
      name: 'same',
      opts: { overrides: { [LEFT]: leftKey, [RIGHT]: leftKey }, leftConflicts: [RIGHT], rightConflicts: [LEFT] },
      reason: 'same',
      role: 'status',
    },
    { name: 'conflict', opts: { leftConflicts: ['other.command'] }, reason: 'conflict', role: 'alert' },
    { name: 'issue', opts: { rightIssue: 'reserved' }, reason: 'conflict', role: 'alert' },
  ]

  for (const c of cases) {
    const f = fixture(c.opts)
    const { renderer, injected } = f.renderGeneral('en')
    const button = renderer.root.findByProps({ 'data-dsh-sidebar-shortcut-swap-button': '' })
    assert.equal(button.props.disabled, true, `${c.name}: button should be disabled`)
    assert.ok(renderer.root.findByProps({ role: c.role }), `${c.name}: should render ${c.role} feedback`)
    let outcome
    await act(async () => { outcome = await injected.triggerSwap() })
    assert.deepEqual(outcome, { status: 'unavailable', reason: c.reason }, c.name)
    assert.deepEqual(f.calls, [], `${c.name}: zero writes expected`)
    act(() => { renderer.unmount() })
    f.dispose()
  }
})

test('summary view on plugins.bundle.config renders null and general settings row triggers swap', async () => {
  const f = fixture()
  const { renderer: summary } = f.renderDetail('summary')
  assert.equal(summary.toJSON(), null)
  act(() => { summary.unmount() })

  const { renderer: general } = f.renderGeneral('en')
  const btn = general.root.findByProps({ 'data-dsh-sidebar-shortcut-swap-button': '' })
  assert.equal(btn.props.disabled, false)
  await act(async () => { btn.props.onClick() })
  assert.deepEqual(f.effective(), { left: rightKey, right: leftKey })
  assert.equal(general.root.findByProps({ role: 'status' }).children.join(''), 'Sidebar shortcuts swapped.')
  act(() => { general.unmount() })
  f.dispose()
})

test('retries a harmless stale first write once, but aborts if sidebar bindings actually changed', async () => {
  // Unrelated revision bump on first write: left/right unchanged -> retries once and succeeds.
  const harmless = fixture({ staleAt: 1 })
  const inj1 = harmless.injected()
  const res1 = await inj1.triggerSwap()
  assert.equal(res1.status, 'swapped')
  assert.equal(harmless.calls.length, 4)
  assert.deepEqual(harmless.effective(), { left: rightKey, right: leftKey })
  harmless.dispose()

  // Concurrent change to LEFT on first write -> does NOT retry; reports stale.
  const changed = fixture({
    staleAt: 1,
    beforeStale: prefs => ({ ...prefs, [LEFT]: customKey }),
  })
  const { renderer } = changed.renderGeneral('en')
  const btn = renderer.root.findByProps({ 'data-dsh-sidebar-shortcut-swap-button': '' })
  await act(async () => { btn.props.onClick() })
  assert.equal(changed.calls.length, 1)
  assert.deepEqual(changed.current(), { [LEFT]: customKey })
  assert.match(renderer.root.findByProps({ role: 'alert' }).children.join(''), /changed elsewhere/i)
  act(() => { renderer.unmount() })
  changed.dispose()
})

test('rolls back mid-swap failures to exact pre-click overrides without clobbering concurrent user edits', async () => {
  // Case 1: Both were unmodified defaults; failure at step 3 resets RIGHT then LEFT back to {}.
  const onDefaults = fixture({ failAt: 3 })
  const res1 = await onDefaults.injected().triggerSwap()
  assert.equal(res1.status, 'failed')
  assert.equal(res1.rolledBack, true)
  assert.deepEqual(onDefaults.calls.slice(3), [{ type: 'reset', id: RIGHT }, { type: 'reset', id: LEFT }])
  assert.deepEqual(onDefaults.current(), {})
  onDefaults.dispose()

  // Case 2: LEFT was custom, RIGHT was default; failure at step 3 resets RIGHT and sets LEFT back to customKey.
  const mixed = fixture({ overrides: { [LEFT]: customKey }, failAt: 3 })
  const res2 = await mixed.injected().triggerSwap()
  assert.equal(res2.status, 'failed')
  assert.equal(res2.rolledBack, true)
  assert.deepEqual(mixed.calls.slice(3), [
    { type: 'reset', id: RIGHT },
    { type: 'set', id: LEFT, binding: customKey },
  ])
  assert.deepEqual(mixed.current(), { [LEFT]: customKey })
  mixed.dispose()

  // Case 3: Failure at step 2 with concurrent edit on RIGHT restores LEFT and leaves user's RIGHT edit intact.
  const concurrentRight = fixture({
    failAt: 2,
    beforeFailure: prefs => ({ ...prefs, [RIGHT]: customKey }),
  })
  const res3 = await concurrentRight.injected().triggerSwap()
  assert.equal(res3.status, 'failed')
  assert.equal(res3.rolledBack, true)
  assert.deepEqual(concurrentRight.calls.slice(2), [{ type: 'reset', id: LEFT }])
  assert.deepEqual(concurrentRight.current(), { [RIGHT]: customKey })
  concurrentRight.dispose()

  // Case 4: Failure at step 2 with concurrent edit on LEFT skips restoring LEFT (newer user edit wins).
  const concurrentLeft = fixture({
    failAt: 2,
    beforeFailure: prefs => ({ ...prefs, [LEFT]: customKey }),
  })
  const res4 = await concurrentLeft.injected().triggerSwap()
  assert.equal(res4.status, 'failed')
  assert.equal(res4.rolledBack, true)
  assert.equal(concurrentLeft.calls.length, 2)
  assert.deepEqual(concurrentLeft.current(), { [LEFT]: customKey })
  concurrentLeft.dispose()

  // Case 5: Rollback write itself fails -> reports rolledBack: false with partial error alert.
  const brokenRollback = fixture({ failAt: 2, failRollback: true })
  const { renderer } = brokenRollback.renderDetail('page', 'en')
  const btn = renderer.root.findByProps({ 'data-dsh-sidebar-shortcut-swap-button': '' })
  await act(async () => { btn.props.onClick() })
  assert.equal(brokenRollback.rollbackCalls(), 1)
  assert.match(renderer.root.findByProps({ role: 'alert' }).children.join(''), /could not restore/i)
  act(() => { renderer.unmount() })
  brokenRollback.dispose()
})

test('coalesces overlapping clicks while a swap is already in flight', async () => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const f = fixture({
    pauseEdit: async (_op, callNumber) => { if (callNumber === 1) await gate },
  })
  const injected = f.injected()
  const first = injected.triggerSwap()
  const second = injected.triggerSwap()
  assert.equal(first, second)
  release()
  const [a, b] = await Promise.all([first, second])
  assert.equal(a.status, 'swapped')
  assert.equal(b.status, 'swapped')
  assert.equal(f.calls.length, 3)
  assert.deepEqual(f.effective(), { left: rightKey, right: leftKey })
  f.dispose()
})
