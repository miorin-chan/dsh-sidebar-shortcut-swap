import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'

let registration
globalThis.window = { __ModuleLoader__: { load(entry) { registration = entry } } }
await import('../client.js')
assert.equal(registration.id, '@miorin/dsh-sidebar-shortcut-swap')
const plugin = registration.factory(createRequire(import.meta.url))

const LEFT = 'sidebar.left.toggle'
const RIGHT = 'sidebar.right.toggle'
const leftKey = { code: 'KeyB', modifiers: ['meta'] }
const rightKey = { code: 'KeyB', modifiers: ['meta', 'alt'] }
const ids = [LEFT, RIGHT]

function fixture({
  overrides = {},
  failAt = 0,
  staleAt = 0,
  beforeFailure,
  loading = false,
  bound = true,
  issue = null,
  conflicts = [],
} = {}) {
  let revision = 0
  let preferences = { ...overrides }
  let status = loading ? 'loading' : 'ready'
  const snapshot = () => ({ status, revision, document: { profiles: { 'desktop:macos': { ...preferences } } } })
  const listeners = new Set()
  const observable = getSnapshot => ({
    getSnapshot,
    subscribe(callback) {
      listeners.add(callback)
      return () => listeners.delete(callback)
    },
  })
  const emit = () => { for (const callback of [...listeners]) callback() }
  const calls = []
  const shortcuts = {
    runtime: 'desktop',
    platform: 'macos',
    config: observable(snapshot),
    catalog: observable(() => ids.map((id, index) => ({
      id,
      modified: Object.hasOwn(preferences, id),
      binding: bound ? Object.hasOwn(preferences, id) ? preferences[id] : [leftKey, rightKey][index] : null,
      issue: index === 0 ? issue : null,
      conflicts: index === 0 ? conflicts : [],
    }))),
    async edit(operation, expected) {
      assert.equal(expected, revision)
      calls.push(operation)
      if (calls.length === staleAt) {
        revision += 1
        emit()
        return { status: 'stale', snapshot: snapshot() }
      }
      if (calls.length === failAt) {
        preferences = beforeFailure?.(preferences) ?? preferences
        revision += 1
        emit()
        return { status: 'write-failed', snapshot: snapshot() }
      }
      if (operation.type === 'reset') delete preferences[operation.id]
      else preferences[operation.id] = operation.binding
      revision += 1
      emit()
      return { status: 'saved', snapshot: snapshot() }
    },
  }
  const disposers = []
  const ctx = {
    shortcuts,
    effect(install) { disposers.push(install()) },
  }
  plugin.apply(ctx)
  return {
    calls,
    listeners,
    current: () => preferences,
    ready() { status = 'ready'; revision += 1; emit() },
    dispose() { for (const off of disposers.reverse()) off() },
  }
}

const wait = () => delay(225)

test('declares only the shortcuts service injection', () => {
  assert.deepEqual([...plugin.inject], ['shortcuts'])
})

test('swaps only the two defaults after native preferences are ready', async () => {
  const other = { code: 'KeyG', modifiers: ['meta'] }
  const f = fixture({ overrides: { 'other.command': other }, loading: true })
  assert.deepEqual(f.calls, [])
  f.ready()
  await wait()
  assert.deepEqual(f.calls, [
    { type: 'set', id: LEFT, binding: null },
    { type: 'set', id: RIGHT, binding: leftKey },
    { type: 'set', id: LEFT, binding: rightKey },
  ])
  assert.deepEqual(f.current(), { 'other.command': other, [LEFT]: rightKey, [RIGHT]: leftKey })
  assert.equal(f.listeners.size, 0)
  f.dispose()
})

test('leaves existing modifications, unbound platform, conflicts, issues, and disposed work untouched', async () => {
  const existing = fixture({ overrides: { [LEFT]: null } })
  const unbound = fixture({ bound: false })
  const conflicted = fixture({ conflicts: ['other.command'] })
  const withIssue = fixture({ issue: 'reserved' })
  const disposed = fixture()
  disposed.dispose()
  await wait()
  for (const f of [existing, unbound, disposed]) {
    assert.deepEqual(f.calls, [])
    assert.equal(f.listeners.size, 0)
    f.dispose()
  }
  for (const f of [conflicted, withIssue]) {
    assert.deepEqual(f.calls, [])
    f.dispose()
    assert.equal(f.listeners.size, 0)
  }
})

test('retries a stale first write and restores defaults after a later failure', async () => {
  const stale = fixture({ staleAt: 1 })
  const failed = fixture({ failAt: 3 })
  await delay(400)
  assert.equal(stale.calls.length, 4)
  assert.deepEqual(stale.current(), { [LEFT]: rightKey, [RIGHT]: leftKey })
  assert.deepEqual(failed.calls.slice(3), [{ type: 'reset', id: RIGHT }, { type: 'reset', id: LEFT }])
  assert.deepEqual(failed.current(), {})
  stale.dispose()
  failed.dispose()
})

test('restores the left binding without touching a concurrent right binding edit', async () => {
  const custom = { code: 'KeyG', modifiers: ['meta'] }
  const f = fixture({ failAt: 2, beforeFailure: preferences => ({ ...preferences, [RIGHT]: custom }) })
  await wait()
  assert.deepEqual(f.calls.slice(2), [{ type: 'reset', id: LEFT }])
  assert.deepEqual(f.current(), { [RIGHT]: custom })
  f.dispose()
})

test('does not reset newer user preferences after a failed write', async () => {
  const f = fixture({ failAt: 2, beforeFailure: preferences => ({ ...preferences, [LEFT]: leftKey }) })
  await wait()
  assert.equal(f.calls.length, 2)
  assert.deepEqual(f.current(), { [LEFT]: leftKey })
  f.dispose()
})
