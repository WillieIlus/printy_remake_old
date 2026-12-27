// App-wide dialog modal (rendered once by AppModal inside AppShell).
// `confirmDialog` replaces window.confirm; `showInfoModal` pops an
// action-required notice (e.g. a manager requesting artwork changes) with
// an optional call-to-action route.
export type AppModalOptions = {
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string | null
  danger?: boolean
  /** When set, confirming navigates here instead of just closing. */
  ctaTo?: string
}

type ModalEntry = AppModalOptions & {
  open: boolean
  resolve?: (value: boolean) => void
}

export function useModalState() {
  return useState<ModalEntry>('app-modal', () => ({ open: false, title: '', danger: false }))
}

function openModal(opts: AppModalOptions): Promise<boolean> {
  const state = useModalState()
  return new Promise((resolve) => {
    state.value = { ...opts, open: true, resolve }
  })
}

/** Promise-based replacement for window.confirm. Resolves true on confirm. */
export function confirmDialog(opts: AppModalOptions): Promise<boolean> {
  return openModal({ confirmLabel: 'Confirm', cancelLabel: 'Cancel', ...opts })
}

/** A notice with a single action button (and optional navigation CTA). */
export function showInfoModal(opts: AppModalOptions): Promise<boolean> {
  return openModal({ confirmLabel: 'OK', cancelLabel: null, ...opts })
}
