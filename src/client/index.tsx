import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { ShortcutConfigSnapshot, ShortcutRevision } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import { Button, IconKeyboardOutlineMedium, ShortcutKeys, StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { KnobRow, KnobsPanel } from '@miorin/dsh-plugin-knobs-ui'
import { useEffect, useId, useRef, useState } from 'react'
import { LABELS, type LabelKey } from './labels.js'
import { inspectSwap, NS, PACKAGE_NAME, swapCurrentBindings, type SwapResult } from './swap.js'

const BUNDLE_CONFIG = 'plugins.bundle.config'
const GENERAL_INTERACTION = 'settings.general.group.interaction.item'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    [NS]: LabelKey
  }
}

interface SwapInjected {
  readonly hooks: {
    readonly config: ObservableSnapshot<ShortcutConfigSnapshot>
    readonly catalog: ObservableSnapshot<readonly ShortcutCatalogEntry[]>
  }
  readonly swap: () => Promise<SwapResult>
}

type SwapProps = PropsLocale<typeof NS> & InjectFace<SwapInjected>

const PAIR_CSS = `
  .dsh-sss-pair { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-top: 6px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
  .dsh-sss-entry { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
  .dsh-sss-name { overflow-wrap: anywhere; }
  .dsh-sss-entry .dsh-sss-badge { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-height: 22px; padding: 0 8px; border-radius: 8px; background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 16px; white-space: nowrap; }
  .dsh-sss-entry .dsh-sss-badge[data-unbound] { color: var(--dsw-alias-label-tertiary); }
  .dsh-sss-arrow { color: var(--dsw-alias-label-tertiary); user-select: none; }
  @container (max-width: 440px) { .dsh-sss-pair { flex-direction: column; align-items: flex-start; gap: 4px; } .dsh-sss-arrow { display: none; } }
`

const GENERAL_CSS = `
  .dsh-sss-general { min-width: 0; container-type: inline-size; }
  .dsh-sss-general-inner { box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 12px 20px; min-height: 60px; padding: 16px 0; }
  .dsh-sss-general-text { flex: 1 1 200px; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .dsh-sss-general-title { display: inline-flex; align-items: center; gap: 8px; color: var(--dsw-alias-label-primary); font-size: 14px; line-height: 22px; }
  .dsh-sss-general-desc, .dsh-sss-general-feedback { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
  .dsh-sss-general-feedback { margin-top: 2px; }
  .dsh-sss-general-feedback[data-tone='alert'] { color: var(--dsw-alias-state-error-primary); }
  .dsh-sss-general-button { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; height: 36px; min-width: 90px; max-width: 280px; padding: 0 14px; border: none; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-label-primary); font: inherit; font-size: 14px; line-height: 22px; cursor: pointer; white-space: nowrap; }
  .dsh-sss-general-button:disabled { cursor: default; opacity: 0.45; }
  @media (hover: hover) { .dsh-sss-general-button:enabled:hover { background: var(--dsw-alias-interactive-bg-hover); } }
  .dsh-sss-general-button:enabled:active { background: var(--dsw-alias-interactive-bg-active); }
  .dsh-sss-general-button:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
  @container (max-width: 440px) { .dsh-sss-general-inner { flex-wrap: wrap; align-items: flex-start; } .dsh-sss-general-text { flex-basis: 100%; } }
  ${PAIR_CSS}
`

function useSwap({ useConfig, useCatalog, swap, t }: SwapProps) {
  const config = useConfig(s => s)
  const catalog = useCatalog(s => s)
  const statusId = useId()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ key: 'swapped' | 'failed'; revision: ShortcutRevision }>()
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  const { left, right, canSwap, blocked } = inspectSwap(config, catalog)
  const feedback = busy ? undefined
    : blocked ? { id: statusId, text: t('blocked'), tone: 'alert' as const }
    : notice?.revision === config.revision
      ? { id: statusId, text: t(notice.key), tone: (notice.key === 'failed' ? 'alert' : 'status') as 'status' | 'alert' }
      : undefined

  const onSwap = () => {
    if (busy || !canSwap) return
    setBusy(true)
    setNotice(undefined)
    void swap().then((res) => {
      if (!mounted.current) return
      setBusy(false)
      setNotice({ key: res.ok ? 'swapped' : 'failed', revision: res.revision })
    })
  }
  return { left, right, busy, disabled: busy || !canSwap, feedback, onSwap }
}

function Pair({ left, right, unbound }: { left?: ShortcutCatalogEntry; right?: ShortcutCatalogEntry; unbound: string }) {
  if (!left || !right) return null
  const badge = (entry: ShortcutCatalogEntry) => entry.keys.length
    ? <ShortcutKeys keys={entry.keys} className="dsh-sss-badge" />
    : <span className="dsh-sss-badge" data-unbound="">{unbound}</span>
  return (
    <div className="dsh-sss-pair" data-dsh-sidebar-shortcut-swap-pair="">
      <span className="dsh-sss-entry" data-shortcut-side="left"><span className="dsh-sss-name">{left.label}</span>{badge(left)}</span>
      <span className="dsh-sss-arrow" aria-hidden="true">⇄</span>
      <span className="dsh-sss-entry" data-shortcut-side="right"><span className="dsh-sss-name">{right.label}</span>{badge(right)}</span>
    </div>
  )
}

function BundleSwapPanel(props: PropsRuntime<typeof BUNDLE_CONFIG> & SwapProps) {
  const { left, right, busy, disabled, feedback, onSwap } = useSwap(props)
  if (props.view !== 'page') return null
  const { t } = props
  return (
    <KnobsPanel scope={PACKAGE_NAME} heading={t('sectionTitle')} styles={PAIR_CSS} data-dsh-sidebar-shortcut-swap-settings="">
      <KnobRow
        aria-busy={busy || undefined}
        wrap="wide"
        icon={<IconKeyboardOutlineMedium size={16} />}
        title={t('rowTitle')}
        indicator={busy ? <StateDot state="ongoing" size={12} /> : undefined}
        description={t('description')}
        extraCopy={<Pair left={left} right={right} unbound={t('unbound')} />}
        feedback={feedback}
        control={
          <Button variant="outline" size="sm" disabled={disabled} aria-describedby={feedback?.id}
            data-dsh-sidebar-shortcut-swap-button="" onClick={onSwap}>{t('swap')}</Button>
        }
      />
    </KnobsPanel>
  )
}

function GeneralSwapRow(props: PropsRuntime<typeof GENERAL_INTERACTION> & SwapProps) {
  const { left, right, busy, disabled, feedback, onSwap } = useSwap(props)
  const { t } = props
  return (
    <div className="dsh-sss-general" data-dsh-sidebar-shortcut-swap-general="" aria-busy={busy || undefined}>
      <style>{GENERAL_CSS}</style>
      <div className="dsh-sss-general-inner">
        <div className="dsh-sss-general-text">
          <div className="dsh-sss-general-title"><span>{t('rowTitle')}</span>{busy && <StateDot state="ongoing" size={12} />}</div>
          <p className="dsh-sss-general-desc">{t('description')}</p>
          <Pair left={left} right={right} unbound={t('unbound')} />
          {feedback && (
            <p id={feedback.id} className="dsh-sss-general-feedback" data-tone={feedback.tone} role={feedback.tone}>{feedback.text}</p>
          )}
        </div>
        <button type="button" className="dsh-sss-general-button" disabled={disabled} aria-describedby={feedback?.id}
          data-dsh-sidebar-shortcut-swap-button="" onClick={onSwap}>{t('swap')}</button>
      </div>
    </div>
  )
}

export const inject = ['shortcuts', 'locale', 'slots'] as const

export function apply(ctx: Context): void {
  let disposed = false
  let pending: Promise<SwapResult> | undefined
  const swap = () => pending ??= swapCurrentBindings(ctx.shortcuts, () => disposed).finally(() => { pending = undefined })
  const injected = (): SwapInjected => ({ hooks: { config: ctx.shortcuts.config, catalog: ctx.shortcuts.catalog }, swap })

  ctx.effect(() => () => { disposed = true }, `${NS}: lifecycle`)
  ctx.effect(() => ctx.locale.register(NS, LABELS), `${NS}: dictionaries`)
  ctx.slots.inject(BUNDLE_CONFIG, () => ctx.slots.register({ name: BUNDLE_CONFIG, key: PACKAGE_NAME, locale: NS, inject: injected }, BundleSwapPanel))
  ctx.slots.inject(GENERAL_INTERACTION, () => ctx.slots.register({ name: GENERAL_INTERACTION, id: NS, order: 25, locale: NS, inject: injected }, GeneralSwapRow))
}
