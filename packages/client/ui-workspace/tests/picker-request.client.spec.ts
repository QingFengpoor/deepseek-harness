/** Directory-picker requests settle on their own, so an unanswered picker cannot hang a dialog. */
import { describe, expect, it, vi } from 'vitest'
import { startPickerRequest } from '../src/client/rows/picker-request.ts'

/** A promise nobody settles, standing in for a picker with no desktop session behind it. */
function unanswered(): { promise: Promise<string | null>; resolve: (path: string | null) => void; reject: (reason: unknown) => void } {
  let resolve: (path: string | null) => void = () => {}
  let reject: (reason: unknown) => void = () => {}
  const promise = new Promise<string | null>((accept, decline) => {
    resolve = accept
    reject = decline
  })
  return { promise, resolve, reject }
}

describe('startPickerRequest', () => {
  it('reports the chosen path', async () => {
    const request = startPickerRequest(async () => '/w/a')
    await expect(request.outcome).resolves.toEqual({ kind: 'path', path: '/w/a' })
  })

  it('reports a dismissed picker as dismissed, not as a path', async () => {
    const request = startPickerRequest(async () => null)
    await expect(request.outcome).resolves.toEqual({ kind: 'dismissed' })
  })

  it('gives up after the timeout and ignores an answer that arrives later', async () => {
    const picker = unanswered()
    const request = startPickerRequest(() => picker.promise, 5)
    await expect(request.outcome).resolves.toEqual({ kind: 'timed-out' })
    // The picker answering after the dialog moved on must not reopen the decision.
    picker.resolve('/w/late')
    await Promise.resolve()
    await expect(request.outcome).resolves.toEqual({ kind: 'timed-out' })
  })

  it('reports a cancel immediately and drops the pending answer', async () => {
    const picker = unanswered()
    const request = startPickerRequest(() => picker.promise, 10_000)
    request.cancel()
    await expect(request.outcome).resolves.toEqual({ kind: 'cancelled' })
    picker.resolve('/w/late')
    await Promise.resolve()
    await expect(request.outcome).resolves.toEqual({ kind: 'cancelled' })
  })

  it('reports a picker rejection as a failure with its reason', async () => {
    const picker = unanswered()
    const request = startPickerRequest(() => picker.promise)
    const reason = new Error('portal refused')
    picker.reject(reason)
    await expect(request.outcome).resolves.toEqual({ kind: 'failed', reason })
  })

  it('reports a picker that throws synchronously instead of rejecting', async () => {
    const reason = new Error('no picker here')
    const pick = vi.fn((): Promise<string | null> => { throw reason })
    const request = startPickerRequest(pick)
    await expect(request.outcome).resolves.toEqual({ kind: 'failed', reason })
    expect(pick).toHaveBeenCalledTimes(1)
  })

  it('settles once even when cancelled after the answer landed', async () => {
    const request = startPickerRequest(async () => '/w/a')
    await expect(request.outcome).resolves.toEqual({ kind: 'path', path: '/w/a' })
    request.cancel()
    await expect(request.outcome).resolves.toEqual({ kind: 'path', path: '/w/a' })
  })
})
