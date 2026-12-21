import type { ShortcutCatalogEntry, Shortcuts } from '@deepseek-ai/dsh-client-shortcuts/client'
import type {
  ShortcutBinding,
  ShortcutCommandId,
  ShortcutConfigSnapshot,
  ShortcutEdit,
  ShortcutRevision,
} from '@deepseek-ai/dsh-client-shortcuts/protocol'

export const PACKAGE_NAME = '@miorin/dsh-sidebar-shortcut-swap'
export const NS = 'dsh-sidebar-shortcut-swap'
export const LEFT = 'sidebar.left.toggle' as ShortcutCommandId
export const RIGHT = 'sidebar.right.toggle' as ShortcutCommandId

type Side = typeof LEFT | typeof RIGHT
type ProfileKey = `${Shortcuts['runtime']}:${Shortcuts['platform']}`
type Override = { readonly has: boolean; readonly binding: ShortcutBinding | null }
export type SwapResult = { readonly ok: boolean; readonly revision: ShortcutRevision }

function sameBinding(a: ShortcutBinding | null | undefined, b: ShortcutBinding | null | undefined): boolean {
  if (a == null || b == null) return a === b
  return a.code === b.code && a.secondCode === b.secondCode && a.modifiers.join(',') === b.modifiers.join(',')
}

function readOverride(snapshot: ShortcutConfigSnapshot, profile: ProfileKey, id: Side): Override {
  const table = snapshot.document.profiles[profile]
  return table && Object.hasOwn(table, id) ? { has: true, binding: table[id] ?? null } : { has: false, binding: null }
}

const sameOverride = (a: Override, b: Override) => a.has === b.has && sameBinding(a.binding, b.binding)

export function inspectSwap(config: ShortcutConfigSnapshot, catalog: readonly ShortcutCatalogEntry[]) {
  const left = catalog.find(row => row.id === LEFT)
  const right = catalog.find(row => row.id === RIGHT)
  const bad = Boolean(left && right && (left.issue || right.issue
    || left.conflicts.some(id => id !== RIGHT) || right.conflicts.some(id => id !== LEFT)))
  const blocked = config.status === 'unreadable' || bad
  const canSwap = config.status === 'ready' && Boolean(left && right) && !blocked && !sameBinding(left?.binding, right?.binding)
  return { left, right, canSwap, blocked }
}

/**
 * Swap whatever bindings left and right sidebar toggle commands currently hold.
 * Holds no persistent state; releases an occupied key before reassigning it and
 * rolls partial writes back to each command's exact pre-click override unless superseded.
 */
export async function swapCurrentBindings(shortcuts: Shortcuts, isDisposed: () => boolean): Promise<SwapResult> {
  const profile: ProfileKey = `${shortcuts.runtime}:${shortcuts.platform}`
  const start = shortcuts.config.getSnapshot()
  const { left, right, canSwap } = inspectSwap(start, shortcuts.catalog.getSnapshot())
  if (!canSwap || !left || !right) return { ok: false, revision: start.revision }

  const before: Record<Side, Override> = { [LEFT]: readOverride(start, profile, LEFT), [RIGHT]: readOverride(start, profile, RIGHT) }
  const steps: readonly ({ readonly type: 'set'; readonly id: Side; readonly binding: ShortcutBinding | null })[] =
    left.binding && right.binding
      ? [{ type: 'set', id: LEFT, binding: null }, { type: 'set', id: RIGHT, binding: left.binding }, { type: 'set', id: LEFT, binding: right.binding }]
      : left.binding
        ? [{ type: 'set', id: LEFT, binding: null }, { type: 'set', id: RIGHT, binding: left.binding }]
        : [{ type: 'set', id: RIGHT, binding: null }, { type: 'set', id: LEFT, binding: right.binding }]

  const edit = async (op: ShortcutEdit, revision: ShortcutRevision) => {
    try { return await shortcuts.edit(op, revision) }
    catch (error) { console.warn(`${NS}: shortcut preferences could not be updated`, error); return undefined }
  }

  let accepted = start
  let latest = start
  let saved = 0
  let retried = false

  for (let i = 0; i < steps.length;) {
    if (isDisposed()) break
    const res = await edit(steps[i], accepted.revision)
    if (res?.snapshot) latest = res.snapshot
    if (res?.status === 'saved') { accepted = res.snapshot; saved += 1; i += 1; continue }
    if (saved === 0 && res?.status === 'stale' && !retried && !isDisposed()) {
      retried = true
      const next = shortcuts.config.getSnapshot()
      const nextSnap = next.sequence > latest.sequence ? next : latest
      const check = inspectSwap(nextSnap, shortcuts.catalog.getSnapshot())
      if (check.canSwap && sameBinding(check.left?.binding, left.binding) && sameBinding(check.right?.binding, right.binding)
        && sameOverride(readOverride(nextSnap, profile, LEFT), before[LEFT])
        && sameOverride(readOverride(nextSnap, profile, RIGHT), before[RIGHT])) {
        accepted = nextSnap
        continue
      }
    }
    if (saved > 0) console.warn(`${NS}: sidebar shortcuts were not swapped (${res?.status ?? 'error'})`)
    break
  }

  if (saved === steps.length) return { ok: true, revision: accepted.revision }

  for (const id of [...new Set(steps.slice(0, saved).map(s => s.id).reverse())]) {
    const live = shortcuts.config.getSnapshot()
    const current = live.sequence > latest.sequence ? live : latest
    if (current.status !== 'ready' || !sameOverride(readOverride(current, profile, id), readOverride(accepted, profile, id))) continue
    const op: ShortcutEdit = before[id].has ? { type: 'set', id, binding: before[id].binding } : { type: 'reset', id }
    const res = await edit(op, current.revision)
    if (res?.snapshot) latest = res.snapshot
    if (res?.status !== 'saved') console.warn(`${NS}: could not restore the intermediate shortcut edit (${res?.status ?? 'error'})`)
  }

  const end = shortcuts.config.getSnapshot()
  return { ok: false, revision: (end.sequence > latest.sequence ? end : latest).revision }
}
