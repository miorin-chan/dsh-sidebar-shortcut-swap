import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { Shortcuts } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import { LABELS, type LabelKey } from './labels.js'
import { NS, PACKAGE_NAME, swapCurrentBindings, type SwapOutcome } from './swap.js'
import {
  BundleSwapPanel,
  GeneralSwapRow,
  type SwapControllerState,
  type SwapInjected,
} from './ui.js'

const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config'
const GENERAL_INTERACTION_SLOT = 'settings.general.group.interaction.item'
const GENERAL_ORDER = 25

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    [NS]: LabelKey
  }
}

function createActionStore(shortcuts: Shortcuts) {
  let state: SwapControllerState = { busy: false }
  let disposed = false
  let pending: Promise<SwapOutcome> | undefined
  const listeners = new Set<() => void>()

  const publish = (busy: boolean) => {
    if (state.busy === busy) return
    state = { busy }
    for (const listener of [...listeners]) listener()
  }

  const action: ObservableSnapshot<SwapControllerState> = {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }

  const triggerSwap = (): Promise<SwapOutcome> => {
    if (pending !== undefined) return pending
    if (disposed) return Promise.resolve({ status: 'failed', rolledBack: true, revision: shortcuts.config.getSnapshot().revision })
    publish(true)
    const run = swapCurrentBindings(shortcuts, () => disposed).then(
      (outcome) => {
        pending = undefined
        if (!disposed) publish(false)
        return outcome
      },
      () => {
        pending = undefined
        if (!disposed) publish(false)
        return { status: 'failed', rolledBack: false, revision: shortcuts.config.getSnapshot().revision } satisfies SwapOutcome
      },
    )
    pending = run
    return run
  }

  const dispose = () => {
    disposed = true
    listeners.clear()
  }

  return { action, triggerSwap, dispose }
}

export const inject = ['shortcuts', 'locale', 'slots'] as const

export function apply(ctx: Context): void {
  const controller = createActionStore(ctx.shortcuts)
  const injected = (): SwapInjected => ({
    hooks: {
      config: ctx.shortcuts.config,
      catalog: ctx.shortcuts.catalog,
      action: controller.action,
    },
    triggerSwap: controller.triggerSwap,
  })

  ctx.effect(() => controller.dispose, `${NS}: action controller`)
  ctx.effect(() => ctx.locale.register(NS, LABELS), `${NS}: dictionaries`)
  ctx.slots.inject(BUNDLE_CONFIG_SLOT, () => ctx.slots.register({
    name: BUNDLE_CONFIG_SLOT,
    key: PACKAGE_NAME,
    locale: NS,
    inject: injected,
  }, BundleSwapPanel))
  ctx.slots.inject(GENERAL_INTERACTION_SLOT, () => ctx.slots.register({
    name: GENERAL_INTERACTION_SLOT,
    id: NS,
    order: GENERAL_ORDER,
    locale: NS,
    inject: injected,
  }, GeneralSwapRow))
}
