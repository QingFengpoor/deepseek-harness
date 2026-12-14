import { describe, expect, it } from 'vitest'
import type { JobId } from '@deepseek-ai/dsh-jobs'
import { brandString } from '@deepseek-ai/dsh-brand'
import { streamJobRows } from '../src/rows.ts'
import { settledJobsForSession } from '../src/history.ts'
import { harness, next, registerAgent, startJob, wait } from './host-harness.ts'

const ROWS = { flushMs: 5 }

describe('streamJobRows', () => {
  it('folds only settled jobs of the Session owner and catches settlements appended later', async () => {
    const ctx = await harness()
    const alice = await registerAgent(ctx, 'alice')
    const bob = await registerAgent(ctx, 'bob')
    const completed = startJob(ctx, { owner: alice.id, label: 'completed build' })
    await completed.settle({ status: 'completed', detail: 'exit code: 0' })
    const failed = startJob(ctx, { owner: alice.id, label: 'failed test' })
    await failed.settle({ status: 'failed', detail: 'exit code: 4' })
    const killed = startJob(ctx, { owner: alice.id, label: 'cancelled watch' })
    await killed.settle({ status: 'killed', detail: 'cancelled by the user' })
    const incomplete = startJob(ctx, { owner: alice.id, label: 'no settlement' })
    const foreign = startJob(ctx, { owner: bob.id, label: 'foreign owner' })
    const unowned = startJob(ctx, { label: 'unowned' })
    await foreign.settle({ status: 'completed' })
    await unowned.settle({ status: 'completed' })
    // A persisted event with a foreign owner must also be rejected, even if it
    // happens to occur in the requesting Session's log (e.g. forked history).
    alice.session.append('job/settled', {
      jobId: brandString<JobId>('bash-0000000000000002'),
      owner: bob.id,
      kind: 'bash',
      label: 'foreign event in the fork',
      startedAt: 1,
      finishedAt: 2,
      status: 'completed',
      cause: 'producer',
      producerReported: true,
    })

    const first = settledJobsForSession(alice.session)
    expect(first.map(({ label, status }) => [label, status])).toEqual([
      ['completed build', 'completed'], ['failed test', 'failed'], ['cancelled watch', 'killed'],
    ])
    expect(first.some(job => job.id === incomplete.id || job.id === foreign.id || job.id === unowned.id)).toBe(false)

    const later = startJob(ctx, { owner: alice.id, label: 'settled after projection' })
    await later.settle({ status: 'completed' })
    const next = settledJobsForSession(alice.session)
    expect(next).toHaveLength(4)
    expect(next.map(job => job.label)).toContain('settled after projection')
    expect(next.filter(job => job.id === completed.id)).toHaveLength(1)

    await alice.disposeScope()
    await bob.disposeScope()
  })

  it('returns read-only persisted history after the process-local registry drops a settled row', async () => {
    const ctx = await harness()
    const alice = await registerAgent(ctx, 'history-after-restart')
    const job = startJob(ctx, { owner: alice.id, label: 'prior process build' })
    await job.settle({ status: 'completed', detail: 'exit code: 0' })
    const sessionHistory = () => settledJobsForSession(alice.session)
    await alice.disposeScope()
    expect(ctx.jobs.list(alice.id)).toEqual([])

    const abort = new AbortController()
    const iterator = streamJobRows(ctx.jobs, { sessionId: alice.id }, ROWS, abort.signal, sessionHistory)[Symbol.asyncIterator]()
    const first = await next(iterator)
    expect(first?.jobs).toEqual([])
    const historical = first?.history?.[0]
    expect(first?.history).toHaveLength(1)
    expect(historical).toMatchObject({
      id: job.id,
      kind: 'bash',
      label: 'prior process build',
      status: 'completed',
      detail: 'exit code: 0',
    })
    expect(typeof historical?.startedAt).toBe('number')
    expect(typeof historical?.finishedAt).toBe('number')
    abort.abort()
    expect(await next(iterator)).toBeUndefined()
  })

  it('projects only the Session owner’s durable settled jobs and updates the fold incrementally', async () => {
    const ctx = await harness()
    const alice = await registerAgent(ctx, 'alice')
    const bob = await registerAgent(ctx, 'bob')
    const completed = startJob(ctx, { owner: alice.id, label: 'completed build' })
    await completed.settle({ status: 'completed', detail: 'exit code: 0' })
    const failed = startJob(ctx, { owner: alice.id, label: 'failed test' })
    await failed.settle({ status: 'failed', detail: 'exit code: 4' })
    const killed = startJob(ctx, { owner: alice.id, label: 'stopped watch' })
    await killed.settle({ status: 'killed', detail: 'cancelled by the user' })

    const pending = startJob(ctx, { owner: alice.id, label: 'not settled' })
    const foreign = startJob(ctx, { owner: bob.id, label: 'another owner' })
    const unowned = startJob(ctx, { label: 'unowned' })
    await foreign.settle({ status: 'completed' })
    await unowned.settle({ status: 'completed' })

    const foreignId = 'bash-0000000000000002' as JobId
    alice.session.append('job/settled', {
      jobId: foreignId,
      owner: bob.id,
      kind: 'bash',
      label: 'foreign record in this log',
      startedAt: 1,
      finishedAt: 2,
      status: 'completed',
      cause: 'producer',
      producerReported: true,
    })

    const original = settledJobsForSession(alice.session)
    expect(original.map(job => [job.label, job.status])).toEqual([
      ['completed build', 'completed'], ['failed test', 'failed'], ['stopped watch', 'killed'],
    ])
    expect(original.some(job => job.id === pending.id)).toBe(false)
    expect(original.some(job => job.id === foreign.id || job.id === unowned.id || job.id === foreignId)).toBe(false)

    alice.session.append('job/settled', {
      jobId: completed.id,
      owner: alice.id,
      kind: 'bash',
      label: 'updated duplicate settlement',
      startedAt: 5,
      finishedAt: Date.now(),
      status: 'completed',
      cause: 'producer',
      producerReported: true,
    })
    const incremental = settledJobsForSession(alice.session)
    expect(incremental.filter(job => job.id === completed.id)).toHaveLength(1)
    expect(incremental.find(job => job.id === completed.id)?.label).toBe('updated duplicate settlement')

    await alice.disposeScope()
    await bob.disposeScope()
  })

  it('sends persisted history after the live registry has dropped its settled rows', async () => {
    const ctx = await harness()
    const alice = await registerAgent(ctx, 'history-after-teardown')
    const job = startJob(ctx, { owner: alice.id, label: 'pre-restart build' })
    await job.settle({ status: 'completed', detail: 'exit code: 0' })
    const history = () => settledJobsForSession(alice.session)

    // Owner disposal mirrors a registry restart: the live record is removed,
    // while its durable Session event remains available to the read model.
    await alice.disposeScope()
    expect(ctx.jobs.list(alice.id)).toEqual([])
    const abort = new AbortController()
    const iterator = streamJobRows(ctx.jobs, { sessionId: alice.id }, ROWS, abort.signal, history)[Symbol.asyncIterator]()
    const frame = await next(iterator)
    expect(frame?.jobs).toEqual([])
    expect(frame?.history).toMatchObject([{
      id: job.id, kind: 'bash', label: 'pre-restart build', status: 'completed', detail: 'exit code: 0',
    }])
    abort.abort()
    expect(await next(iterator)).toBeUndefined()
  })

  it('opens with the visible set and re-sends it after each coalesced lifecycle burst', async () => {
    const ctx = await harness()
    const alice = await registerAgent(ctx, 'alice')
    const bob = await registerAgent(ctx, 'bob')
    startJob(ctx, { label: 'shared' })
    const mine = startJob(ctx, { label: 'mine', owner: alice.id })
    startJob(ctx, { label: 'theirs', owner: bob.id })

    const abort = new AbortController()
    const iterator = streamJobRows(ctx.jobs, { sessionId: alice.id }, ROWS, abort.signal)[Symbol.asyncIterator]()
    const first = await next(iterator)
    expect(first?.jobs.map(job => job.label)).toEqual(['shared', 'mine'])

    // Another owner's lifecycle and this job's own output never wake the roster;
    // the next frame is the one the settlement earns, and it carries the final
    // byte count without a frame per append.
    startJob(ctx, { label: 'theirs too', owner: bob.id })
    mine.append('progress bytes')
    await wait(20)
    const pending = next(iterator)
    await mine.settle({ status: 'completed', detail: 'exit code: 0' })
    const second = await pending
    expect(second?.jobs.map(job => job.label)).toEqual(['shared', 'mine'])
    expect(second?.jobs[1]).toMatchObject({ status: 'completed', detail: 'exit code: 0', output: { total: 14 } })
    abort.abort()
    expect(await next(iterator)).toBeUndefined()
  })

  it('follows progress, stopping, and registration commits', async () => {
    const ctx = await harness()
    const alice = await registerAgent(ctx, 'alice')
    const job = startJob(ctx, { label: 'first', owner: alice.id, slowStop: true })
    const abort = new AbortController()
    const iterator = streamJobRows(ctx.jobs, { sessionId: alice.id }, ROWS, abort.signal)[Symbol.asyncIterator]()
    await next(iterator)

    job.progress('3/10')
    expect((await next(iterator))?.jobs[0]).toMatchObject({ progress: '3/10' })
    ctx.jobs.kill(job.id, alice.id, 'enough')
    expect((await next(iterator))?.jobs[0]).toMatchObject({ status: 'stopping', progress: '3/10' })
    startJob(ctx, { label: 'second', owner: alice.id })
    expect((await next(iterator))?.jobs.map(entry => entry.label)).toEqual(['first', 'second'])
    abort.abort()
    expect(await next(iterator)).toBeUndefined()
    await job.settle({ status: 'killed' })
  })

  it('drops an owner\'s rows when its lifecycle ends, keeping the unowned set', async () => {
    const ctx = await harness()
    const alice = await registerAgent(ctx, 'alice')
    startJob(ctx, { label: 'shared' })
    startJob(ctx, { label: 'mine', owner: alice.id })
    const abort = new AbortController()
    const iterator = streamJobRows(ctx.jobs, { sessionId: alice.id }, ROWS, abort.signal)[Symbol.asyncIterator]()
    expect((await next(iterator))?.jobs).toHaveLength(2)

    await alice.disposeScope()
    // Teardown cancels, settles, and removes the owned job; the frames land in
    // that order, and the last one holds the unowned job alone.
    let frame = await next(iterator)
    while (frame !== undefined && frame.jobs.length !== 1) frame = await next(iterator)
    expect(frame?.jobs.map(job => job.label)).toEqual(['shared'])
    abort.abort()
    expect(await next(iterator)).toBeUndefined()
  })

  it('stops cleanly on abort while idle and refuses an already-aborted signal', async () => {
    const ctx = await harness()
    startJob(ctx, { label: 'idle' })
    const abort = new AbortController()
    const iterator = streamJobRows(ctx.jobs, { sessionId: 'nobody' as never }, ROWS, abort.signal)[Symbol.asyncIterator]()
    expect((await next(iterator))?.jobs.map(job => job.label)).toEqual(['idle'])
    await wait(10)
    abort.abort()
    expect(await next(iterator)).toBeUndefined()

    const aborted = new AbortController()
    aborted.abort()
    const refused = streamJobRows(ctx.jobs, { sessionId: 'nobody' as never }, ROWS, aborted.signal)[Symbol.asyncIterator]()
    await expect(refused.next()).rejects.toThrow()
  })
})
