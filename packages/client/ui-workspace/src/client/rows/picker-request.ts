/**
 * One directory-picker call the caller can walk away from.
 *
 * The picker is a front-end capability answered over D-Bus: with no desktop
 * session nothing ever settles its promise, so an `await` on it can hang
 * forever. A dialog must not spend that time disabled - the user has to be able
 * to cancel, close, or take the manual path instead. Each call is therefore
 * wrapped in a request that settles on its own, whichever comes first:
 *
 * - the picker answers (a path, or null when the user dismissed it),
 * - the caller cancels it,
 * - the timeout elapses.
 *
 * Whichever settles first wins, and a later picker answer is dropped instead of
 * being applied to a form the user has since changed.
 */

/** How a picker request ended. */
export type PickerOutcome =
  | { readonly kind: 'path'; readonly path: string }
  | { readonly kind: 'dismissed' }
  | { readonly kind: 'timed-out' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly reason: unknown }

/** A picker call that settles without waiting for an unresponsive picker. */
export interface PickerRequest {
  /** Settles once: with the picker's answer, a timeout, a cancel, or a failure. */
  readonly outcome: Promise<PickerOutcome>
  /** Abandon the request now; a later picker answer is ignored. */
  cancel(): void
}

/**
 * How long a picker may stay unanswered before the dialog offers the manual
 * path instead. Long enough for a desktop picker to open and be used, short
 * enough that a headless host does not look frozen.
 */
export const PICK_TIMEOUT_MS = 15_000

/**
 * Start one picker call under a timeout and a cancel handle.
 * @param pick - the front-end picker; resolves null when the user dismissed it.
 * @param timeoutMs - how long to wait before reporting a timeout.
 * @returns the request, whose outcome settles exactly once.
 */
export function startPickerRequest(
  pick: () => Promise<string | null>,
  timeoutMs: number = PICK_TIMEOUT_MS,
): PickerRequest {
  let settle: (outcome: PickerOutcome) => void = () => {}
  let settled = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const finish = (outcome: PickerOutcome): void => {
    if (settled) return
    settled = true
    if (timer !== undefined) clearTimeout(timer)
    settle(outcome)
  }

  const outcome = new Promise<PickerOutcome>((resolve) => {
    settle = resolve
    timer = setTimeout(() => { finish({ kind: 'timed-out' }) }, timeoutMs)
    // Route the picker through a promise chain rather than calling it inside a
    // try: a synchronous throw, a non-thenable return, and a `then` accessor that
    // throws all become a rejection this chain handles, instead of rejecting
    // `outcome` (which no caller catches) and leaving the timer armed.
    Promise.resolve()
      .then(() => pick())
      .then((path) => {
        finish(path === null ? { kind: 'dismissed' } : { kind: 'path', path })
      }, (reason: unknown) => {
        finish({ kind: 'failed', reason })
      })
  })

  return { outcome, cancel: () => { finish({ kind: 'cancelled' }) } }
}
