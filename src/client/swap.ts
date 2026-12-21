import type { ShortcutCatalogEntry, Shortcuts } from '@deepseek-ai/dsh-client-shortcuts/client'
import type {
  NormalizedBinding,
  ShortcutBinding,
  ShortcutCommandId,
  ShortcutConfigSnapshot,
  ShortcutEdit,
} from '@deepseek-ai/dsh-client-shortcuts/protocol'

export const PACKAGE_NAME = '@miorin/dsh-sidebar-shortcut-swap'
export const NS = 'dsh-sidebar-shortcut-swap'
export const LEFT = 'sidebar.left.toggle' as ShortcutCommandId
export const RIGHT = 'sidebar.right.toggle' as ShortcutCommandId

type ProfileKey = `${Shortcuts['runtime']}:${Shortcuts['platform']}`
type ProfileOverrides = Readonly<Record<string, ShortcutBinding | null>>
type OverrideState = { readonly has: boolean; readonly binding: ShortcutBinding | null }

export type SwapAvailability =
  | { readonly status: 'loading' }
  | { readonly status: 'unreadable' }
  | { readonly status: 'unbound'; readonly left: ShortcutCatalogEntry; readonly right: ShortcutCatalogEntry }
  | { readonly status: 'same'; readonly left: ShortcutCatalogEntry; readonly right: ShortcutCatalogEntry }
  | { readonly status: 'conflict'; readonly left: ShortcutCatalogEntry; readonly right: ShortcutCatalogEntry }
  | { readonly status: 'ready'; readonly left: ShortcutCatalogEntry; readonly right: ShortcutCatalogEntry }

export type SwapOutcome =
  | { readonly status: 'swapped'; readonly revision: ShortcutConfigSnapshot['revision'] }
  | { readonly status: 'unavailable'; readonly reason: Exclude<SwapAvailability['status'], 'ready'> }
  | { readonly status: 'stale'; readonly revision: ShortcutConfigSnapshot['revision'] }
  | { readonly status: 'conflict'; readonly revision: ShortcutConfigSnapshot['revision'] }
  | { readonly status: 'unreadable'; readonly revision: ShortcutConfigSnapshot['revision'] }
  | { readonly status: 'failed'; readonly rolledBack: boolean; readonly revision: ShortcutConfigSnapshot['revision'] }

export function sameBinding(a: ShortcutBinding | null | undefined, b: ShortcutBinding | null | undefined): boolean {
  if (a == null || b == null) return a === b
  return a.code === b.code && a.secondCode === b.secondCode && a.modifiers.join(',') === b.modifiers.join(',')
}

function cloneBinding(binding: NormalizedBinding | ShortcutBinding | null): ShortcutBinding | null {
  if (binding === null) return null
  return {
    code: binding.code,
    modifiers: [...binding.modifiers],
    ...(binding.secondCode === undefined ? {} : { secondCode: binding.secondCode }),
  }
}

function readOverride(snapshot: ShortcutConfigSnapshot, profile: ProfileKey, id: ShortcutCommandId): OverrideState {
  const table: ProfileOverrides | undefined = snapshot.document.profiles[profile]
  if (!table || !Object.hasOwn(table, id)) return { has: false, binding: null }
  return { has: true, binding: cloneBinding(table[id] ?? null) }
}

function sameOverride(a: OverrideState, b: OverrideState): boolean {
  return a.has === b.has && sameBinding(a.binding, b.binding)
}

function pickLatest(live: ShortcutConfigSnapshot, candidate: ShortcutConfigSnapshot): ShortcutConfigSnapshot {
  if (typeof live.sequence === 'number' && typeof candidate.sequence === 'number' && candidate.sequence > live.sequence) {
    return candidate
  }
  return live
}

export function evaluateSwap(
  config: ShortcutConfigSnapshot,
  catalog: readonly ShortcutCatalogEntry[],
): SwapAvailability {
  const left = catalog.find(row => row.id === LEFT)
  const right = catalog.find(row => row.id === RIGHT)
  if (config.status === 'loading' || left === undefined || right === undefined) {
    return { status: 'loading' }
  }
  if (config.status === 'unreadable') {
    return { status: 'unreadable' }
  }
  if (left.binding === null && right.binding === null) {
    return { status: 'unbound', left, right }
  }
  if (sameBinding(left.binding, right.binding)) {
    const onlyMutual = left.issue === null && right.issue === null
      && left.conflicts.every(id => id === RIGHT)
      && right.conflicts.every(id => id === LEFT)
    return { status: onlyMutual ? 'same' : 'conflict', left, right }
  }
  if (left.issue !== null || right.issue !== null || left.conflicts.length > 0 || right.conflicts.length > 0) {
    return { status: 'conflict', left, right }
  }
  return { status: 'ready', left, right }
}

function buildSequence(
  leftBinding: ShortcutBinding | null,
  rightBinding: ShortcutBinding | null,
): readonly { readonly id: typeof LEFT | typeof RIGHT; readonly edit: ShortcutEdit }[] {
  if (leftBinding !== null && rightBinding !== null) {
    return [
      { id: LEFT, edit: { type: 'set', id: LEFT, binding: null } },
      { id: RIGHT, edit: { type: 'set', id: RIGHT, binding: leftBinding } },
      { id: LEFT, edit: { type: 'set', id: LEFT, binding: rightBinding } },
    ]
  }
  if (leftBinding !== null) {
    return [
      { id: LEFT, edit: { type: 'set', id: LEFT, binding: null } },
      { id: RIGHT, edit: { type: 'set', id: RIGHT, binding: leftBinding } },
    ]
  }
  return [
    { id: RIGHT, edit: { type: 'set', id: RIGHT, binding: null } },
    { id: LEFT, edit: { type: 'set', id: LEFT, binding: rightBinding } },
  ]
}

/**
 * Swap whatever bindings `sidebar.left.toggle` and `sidebar.right.toggle` hold at click time.
 * Stores no state across clicks; native edits are revision-checked and single-command, so a
 * non-null key is released before assigning it to the other command, and partial writes roll back
 * to each command's exact pre-click override unless externally superseded.
 */
export async function swapCurrentBindings(
  shortcuts: Shortcuts,
  isDisposed: () => boolean,
): Promise<SwapOutcome> {
  const profile: ProfileKey = `${shortcuts.runtime}:${shortcuts.platform}`
  const readStart = () => {
    const config = shortcuts.config.getSnapshot()
    const catalog = shortcuts.catalog.getSnapshot()
    return { config, catalog, availability: evaluateSwap(config, catalog) }
  }

  const initial = readStart()
  if (initial.availability.status !== 'ready') {
    return { status: 'unavailable', reason: initial.availability.status }
  }

  const initialLeft = cloneBinding(initial.availability.left.binding)
  const initialRight = cloneBinding(initial.availability.right.binding)
  const before: Record<typeof LEFT | typeof RIGHT, OverrideState> = {
    [LEFT]: readOverride(initial.config, profile, LEFT),
    [RIGHT]: readOverride(initial.config, profile, RIGHT),
  }
  const sequence = buildSequence(initialLeft, initialRight)

  const submit = async (operation: ShortcutEdit, revision: ShortcutConfigSnapshot['revision']) => {
    try {
      return await shortcuts.edit(operation, revision)
    } catch (error) {
      console.warn(`${NS}: shortcut preferences could not be updated`, error)
      return undefined
    }
  }

  let accepted = initial.config
  let latest = initial.config
  let saved = 0
  let retried = false
  let firstFailure: 'stale' | 'conflict' | 'unreadable' | 'failed' = 'failed'

  for (let index = 0; index < sequence.length;) {
    if (isDisposed()) break
    const step = sequence[index]
    const result = await submit(step.edit, accepted.revision)
    if (result?.snapshot) latest = result.snapshot
    if (result?.status === 'saved') {
      accepted = result.snapshot
      saved += 1
      index += 1
      continue
    }
    if (saved === 0 && result?.status === 'stale' && !retried && !isDisposed()) {
      retried = true
      const next = readStart()
      const nextConfig = pickLatest(next.config, latest)
      if (
        next.availability.status === 'ready'
        && sameBinding(next.availability.left.binding, initialLeft)
        && sameBinding(next.availability.right.binding, initialRight)
        && sameOverride(readOverride(nextConfig, profile, LEFT), before[LEFT])
        && sameOverride(readOverride(nextConfig, profile, RIGHT), before[RIGHT])
      ) {
        accepted = nextConfig
        continue
      }
      return { status: 'stale', revision: nextConfig.revision }
    }
    if (saved === 0) {
      if (result?.status === 'stale') firstFailure = 'stale'
      else if (result?.status === 'conflict') firstFailure = 'conflict'
      else if (result?.status === 'unreadable') firstFailure = 'unreadable'
      else firstFailure = 'failed'
    } else {
      console.warn(`${NS}: sidebar shortcuts were not swapped (${result?.status ?? 'error'})`)
    }
    break
  }

  if (saved === sequence.length) return { status: 'swapped', revision: accepted.revision }
  if (saved === 0) {
    const rev = pickLatest(shortcuts.config.getSnapshot(), latest).revision
    if (firstFailure === 'stale' || firstFailure === 'conflict' || firstFailure === 'unreadable') {
      return { status: firstFailure, revision: rev }
    }
    return { status: 'failed', rolledBack: true, revision: rev }
  }

  // Restore only the commands we modified, in reverse order. A newer external edit wins.
  const touched: (typeof LEFT | typeof RIGHT)[] = []
  for (let i = saved - 1; i >= 0; i -= 1) {
    const id = sequence[i].id
    if (!touched.includes(id)) touched.push(id)
  }

  let rolledBack = true
  for (const id of touched) {
    const current = pickLatest(shortcuts.config.getSnapshot(), latest)
    if (current.status !== 'ready') {
      rolledBack = false
      continue
    }
    const actual = readOverride(current, profile, id)
    const expected = readOverride(accepted, profile, id)
    if (!sameOverride(actual, expected)) continue
    const restore = before[id]
    const operation: ShortcutEdit = restore.has
      ? { type: 'set', id, binding: restore.binding }
      : { type: 'reset', id }
    const result = await submit(operation, current.revision)
    if (result?.snapshot) latest = result.snapshot
    if (result?.status !== 'saved') {
      rolledBack = false
      console.warn(`${NS}: could not restore the intermediate shortcut edit (${result?.status ?? 'error'})`)
    }
  }

  return { status: 'failed', rolledBack, revision: pickLatest(shortcuts.config.getSnapshot(), latest).revision }
}
