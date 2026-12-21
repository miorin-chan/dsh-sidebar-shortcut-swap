import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { ShortcutConfigSnapshot } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { Button, IconKeyboardOutlineMedium, ShortcutKeys, StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { KnobRow, KnobsPanel } from '@miorin/dsh-plugin-knobs-ui'
import { useEffect, useId, useRef, useState } from 'react'
import type { LabelKey } from './labels.js'
import { evaluateSwap, NS, PACKAGE_NAME, type SwapAvailability, type SwapOutcome } from './swap.js'

export type TransientNotice = { readonly key: LabelKey; readonly tone: 'status' | 'alert' }

export interface SwapControllerState {
  readonly busy: boolean
}

export interface SwapInjected {
  readonly hooks: {
    readonly config: ObservableSnapshot<ShortcutConfigSnapshot>
    readonly catalog: ObservableSnapshot<readonly ShortcutCatalogEntry[]>
    readonly action: ObservableSnapshot<SwapControllerState>
  }
  readonly triggerSwap: () => Promise<SwapOutcome>
}

export type DetailSwapProps = PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof NS> & InjectFace<SwapInjected>
export type GeneralSwapProps = PropsRuntime<'settings.general.group.interaction.item'> & PropsLocale<typeof NS> & InjectFace<SwapInjected>

const PAIR_STYLES = `
  .dsh-sss-pair {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    margin-top: 6px;
    font-size: 12px;
    line-height: 18px;
    color: var(--dsw-alias-label-secondary);
  }
  .dsh-sss-entry {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .dsh-sss-name {
    color: var(--dsw-alias-label-secondary);
    overflow-wrap: anywhere;
  }
  .dsh-sss-entry .dsh-sss-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-height: 22px;
    padding: 0 8px;
    border-radius: 8px;
    background: var(--dsw-alias-bg-module-platform);
    color: var(--dsw-alias-label-secondary);
    font-size: 12px;
    line-height: 16px;
    white-space: nowrap;
  }
  .dsh-sss-entry .dsh-sss-badge[data-unbound] {
    color: var(--dsw-alias-label-tertiary);
  }
  .dsh-sss-arrow {
    color: var(--dsw-alias-label-tertiary);
    user-select: none;
  }
  @container (max-width: 440px) {
    .dsh-sss-pair {
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
    }
    .dsh-sss-arrow {
      display: none;
    }
  }
`

const GENERAL_STYLES = `
  .dsh-sss-general {
    min-width: 0;
    container-type: inline-size;
  }
  .dsh-sss-general-inner {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px 20px;
    min-height: 60px;
    padding: 16px 0;
  }
  .dsh-sss-general-text {
    flex: 1 1 200px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .dsh-sss-general-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--dsw-alias-label-primary);
    font-size: 14px;
    line-height: 22px;
  }
  .dsh-sss-general-desc {
    margin: 0;
    color: var(--dsw-alias-label-tertiary);
    font-size: 12px;
    line-height: 18px;
    overflow-wrap: anywhere;
  }
  .dsh-sss-general-feedback {
    margin: 2px 0 0;
    font-size: 12px;
    line-height: 18px;
    color: var(--dsw-alias-label-tertiary);
    overflow-wrap: anywhere;
  }
  .dsh-sss-general-feedback[data-tone='alert'] {
    color: var(--dsw-alias-state-error-primary);
  }
  .dsh-sss-general-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    height: 36px;
    min-width: 90px;
    max-width: 280px;
    padding: 0 14px;
    border: none;
    border-radius: var(--dsw-radius-md);
    background: var(--dsw-alias-bg-module-platform);
    color: var(--dsw-alias-label-primary);
    font: inherit;
    font-size: 14px;
    line-height: 22px;
    cursor: pointer;
    white-space: nowrap;
  }
  .dsh-sss-general-button:disabled {
    cursor: default;
    opacity: 0.45;
  }
  @media (hover: hover) {
    .dsh-sss-general-button:enabled:hover {
      background: var(--dsw-alias-interactive-bg-hover);
    }
  }
  .dsh-sss-general-button:enabled:active {
    background: var(--dsw-alias-interactive-bg-active);
  }
  .dsh-sss-general-button:focus-visible {
    outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
    outline-offset: 2px;
  }
  @container (max-width: 440px) {
    .dsh-sss-general-inner {
      flex-wrap: wrap;
      align-items: flex-start;
    }
    .dsh-sss-general-text {
      padding-right: 0;
      flex-basis: 100%;
    }
  }
  ${PAIR_STYLES}
`

export function noticeFromOutcome(outcome: SwapOutcome): TransientNotice | undefined {
  switch (outcome.status) {
    case 'swapped': return { key: 'swapped', tone: 'status' }
    case 'stale': return { key: 'staleError', tone: 'alert' }
    case 'conflict': return { key: 'conflictError', tone: 'alert' }
    case 'unreadable': return { key: 'unreadable', tone: 'alert' }
    case 'failed': return { key: outcome.rolledBack ? 'failedError' : 'partialError', tone: 'alert' }
    case 'unavailable': return undefined
  }
}

function availabilityFeedback(availability: SwapAvailability): TransientNotice | undefined {
  switch (availability.status) {
    case 'loading': return { key: 'loading', tone: 'status' }
    case 'unreadable': return { key: 'unreadable', tone: 'alert' }
    case 'unbound': return { key: 'bothUnbound', tone: 'status' }
    case 'same': return { key: 'sameBinding', tone: 'status' }
    case 'conflict': return { key: 'conflictHint', tone: 'alert' }
    case 'ready': return undefined
  }
}

function resolveFeedback(
  availability: SwapAvailability,
  busy: boolean,
  notice: TransientNotice | undefined,
): TransientNotice | undefined {
  if (busy) return { key: 'swapping', tone: 'status' }
  if (availability.status !== 'ready') return availabilityFeedback(availability)
  return notice
}

function useSurfaceSwap(
  revision: ShortcutConfigSnapshot['revision'],
  busy: boolean,
  triggerSwap: () => Promise<SwapOutcome>,
) {
  const [notice, setNotice] = useState<{ readonly value: TransientNotice; readonly revision: ShortcutConfigSnapshot['revision'] } | undefined>()
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const activeNotice = notice !== undefined && notice.revision === revision ? notice.value : undefined
  const onSwap = () => {
    if (busy) return
    setNotice(undefined)
    void triggerSwap().then((outcome) => {
      if (!mounted.current) return
      const next = noticeFromOutcome(outcome)
      if (next === undefined) {
        setNotice(undefined)
        return
      }
      const targetRevision = outcome.status === 'unavailable' ? revision : outcome.revision
      setNotice({ value: next, revision: targetRevision })
    })
  }
  return { notice: activeNotice, onSwap }
}

function KeyBadge({ entry, unboundLabel }: { entry: ShortcutCatalogEntry; unboundLabel: string }) {
  if (entry.keys.length === 0) {
    return <span className="dsh-sss-badge" data-unbound="">{unboundLabel}</span>
  }
  return <ShortcutKeys keys={entry.keys} className="dsh-sss-badge" />
}

function ShortcutPair({
  availability,
  t,
}: {
  availability: SwapAvailability
  t: PropsLocale<typeof NS>['t']
}) {
  if (!('left' in availability)) return null
  const leftName = availability.left.label || t('leftFallback')
  const rightName = availability.right.label || t('rightFallback')
  const unboundLabel = t('unbound')
  return (
    <div className="dsh-sss-pair" data-dsh-sidebar-shortcut-swap-pair="">
      <span className="dsh-sss-entry" data-shortcut-side="left">
        <span className="dsh-sss-name">{leftName}</span>
        <KeyBadge entry={availability.left} unboundLabel={unboundLabel} />
      </span>
      <span className="dsh-sss-arrow" aria-hidden="true">⇄</span>
      <span className="dsh-sss-entry" data-shortcut-side="right">
        <span className="dsh-sss-name">{rightName}</span>
        <KeyBadge entry={availability.right} unboundLabel={unboundLabel} />
      </span>
    </div>
  )
}

export function BundleSwapPanel({
  view,
  t,
  useConfig,
  useCatalog,
  useAction,
  triggerSwap,
}: DetailSwapProps) {
  const config = useConfig(state => state)
  const catalog = useCatalog(state => state)
  const action = useAction(state => state)
  const statusId = useId()
  if (view !== 'page') return null

  const availability = evaluateSwap(config, catalog)
  const { notice, onSwap } = useSurfaceSwap(config.revision, action.busy, triggerSwap)
  const disabled = action.busy || availability.status !== 'ready'
  const feedback = resolveFeedback(availability, action.busy, notice)

  return (
    <KnobsPanel
      scope={PACKAGE_NAME}
      heading={t('sectionTitle')}
      styles={PAIR_STYLES}
      data-dsh-sidebar-shortcut-swap-settings=""
    >
      <KnobRow
        aria-busy={action.busy || undefined}
        wrap="wide"
        icon={<IconKeyboardOutlineMedium size={16} />}
        title={t('rowTitle')}
        indicator={action.busy ? <StateDot state="ongoing" size={12} /> : undefined}
        description={t('description')}
        extraCopy={<ShortcutPair availability={availability} t={t} />}
        feedback={feedback === undefined ? undefined : { id: statusId, text: t(feedback.key), tone: feedback.tone }}
        control={
          <Button
            variant="outline"
            size="sm"
            disabled={disabled}
            aria-describedby={feedback === undefined ? undefined : statusId}
            data-dsh-sidebar-shortcut-swap-button=""
            onClick={onSwap}
          >
            {t('swapAction')}
          </Button>
        }
      />
    </KnobsPanel>
  )
}

export function GeneralSwapRow({
  t,
  useConfig,
  useCatalog,
  useAction,
  triggerSwap,
}: GeneralSwapProps) {
  const config = useConfig(state => state)
  const catalog = useCatalog(state => state)
  const action = useAction(state => state)
  const statusId = useId()

  const availability = evaluateSwap(config, catalog)
  const { notice, onSwap } = useSurfaceSwap(config.revision, action.busy, triggerSwap)
  const disabled = action.busy || availability.status !== 'ready'
  const feedback = resolveFeedback(availability, action.busy, notice)

  return (
    <div
      className="dsh-sss-general"
      data-dsh-sidebar-shortcut-swap-general=""
      aria-busy={action.busy || undefined}
    >
      <style>{GENERAL_STYLES}</style>
      <div className="dsh-sss-general-inner">
        <div className="dsh-sss-general-text">
          <div className="dsh-sss-general-title">
            <span>{t('rowTitle')}</span>
            {action.busy && <StateDot state="ongoing" size={12} />}
          </div>
          <p className="dsh-sss-general-desc">{t('description')}</p>
          <ShortcutPair availability={availability} t={t} />
          {feedback !== undefined && (
            <p
              id={statusId}
              className="dsh-sss-general-feedback"
              data-tone={feedback.tone}
              role={feedback.tone === 'alert' ? 'alert' : 'status'}
            >
              {t(feedback.key)}
            </p>
          )}
        </div>
        <button
          type="button"
          className="dsh-sss-general-button"
          disabled={disabled}
          aria-describedby={feedback === undefined ? undefined : statusId}
          data-dsh-sidebar-shortcut-swap-button=""
          onClick={onSwap}
        >
          {t('swapAction')}
        </button>
      </div>
    </div>
  )
}
