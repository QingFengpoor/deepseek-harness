// A Session reopened in a fresh Host process: its durable job/settled records
// survive, the process-local job registry does not. The panel must list those
// terminal jobs as read-only history rows while live work keeps its controls.
import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { JobId } from '@deepseek-ai/dsh-jobs'
import { type ToolCallId, createAssistantMessage, createToolResultMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION, type SessionId } from '@deepseek-ai/dsh-session'
import { openSyntheticSession } from './synthetic-session.ts'
import { launchWebScaffold, seedSession, watchConsole } from './scaffold.ts'
import { newEnglishPage, saveEvidenceShot } from './support.ts'

const SECTION = '[data-session-panel-section="background-jobs"]'
const OWNER = 'background-job-history-browser'
const COMPLETED = 'bash-00000000000000a1' as JobId
const FAILED = 'bash-00000000000000a2' as JobId
const KILLED = 'bash-00000000000000a3' as JobId
const UNSETTLED = 'bash-00000000000000a4' as JobId
const FOREIGN = 'bash-00000000000000a5' as JobId
const INHERITED = 'bash-00000000000000a6' as JobId

/** One session log holding terminal lifecycle records plus a live shell call. */
async function historicalFixture(): Promise<string> {
  await using fixture = await openSyntheticSession('background-job-history-source')
  const { session } = fixture
  const owner = brandString<SessionId>(OWNER)
  const settled = (jobId: JobId, label: string, status: 'completed' | 'killed' | 'failed', detail: string, finishedAt: number): void => {
    session.append('job/registered', { jobId, owner, kind: 'bash', label, startedAt: finishedAt - 5_000 })
    session.append('job/settled', {
      jobId, owner, kind: 'bash', label, startedAt: finishedAt - 5_000, finishedAt,
      status, cause: status === 'killed' ? 'kill' : 'producer', producerReported: true, detail,
    })
  }
  settled(COMPLETED, 'release build finished', 'completed', 'exit code: 0', 1_700_000_010_000)
  settled(FAILED, 'typecheck failed', 'failed', 'exit code: 2', 1_700_000_020_000)
  settled(KILLED, 'watch stopped by user', 'killed', 'cancelled by the user', 1_700_000_030_000)
  // Registered without a settlement: an outcome nobody recorded is not history.
  session.append('job/registered', { jobId: UNSETTLED, owner, kind: 'bash', label: 'never settled', startedAt: 1_700_000_040_000 })
  // Records that must never reach this Session's history: another owner's job
  // recorded in this log, and a job inherited from a forked parent.
  session.append('job/settled', {
    jobId: FOREIGN, owner: brandString<SessionId>('other-session'), kind: 'bash', label: 'foreign owner job',
    startedAt: 1_700_000_050_000, finishedAt: 1_700_000_051_000,
    status: 'completed', cause: 'producer', producerReported: true,
  })
  session.append('job/settled', {
    jobId: INHERITED, owner: brandString<SessionId>('parent-session'), kind: 'bash', label: 'parent job',
    startedAt: 1_700_000_060_000, finishedAt: 1_700_000_061_000,
    status: 'completed', cause: 'producer', producerReported: true,
  })

  const callId = brandString<ToolCallId>('background-job-history-live-call')
  const args = JSON.stringify({ command: 'sleep 30', description: 'Hold a live slot', run_in_background: true })
  session.append('turn/start', { turn: 1 })
  session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Check the history.' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('assistant/message', {
    stream: [], turn: 1, step: 1,
    message: createAssistantMessage({
      content: [{ type: 'tool-call', id: callId, name: 'bash', arguments: args }],
      source: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
    }),
  }, { surfaceOp: 'append' })
  const call = session.append('tool/call', { turn: 1, step: 1, callId, name: 'bash', arguments: args })
  session.append('tool/result', {
    turn: 1, step: 1,
    message: createToolResultMessage({ callId, content: [{ type: 'text', text: 'started background job bash-00000000000000b1' }], isError: false }),
  }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
  session.append('step/end', { turn: 1, step: 1 })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  return [
    JSON.stringify({ type: 'session', version: SESSION_FORMAT_VERSION, id: '{{sessionId}}', createdAt: 0, isSeeded: false, delegationDepth: 0 }),
    ...session.snapshotEvents().map(event => JSON.stringify(event)),
    '',
  ].join('\n')
}

it('restores persisted terminal jobs as read-only history after a restart, without leaking other owners', async () => {
  const scaffold = await launchWebScaffold({})
  try {
    const id = await seedSession(scaffold, await historicalFixture(), OWNER)
    const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd)
    await workspace.attachSession(id)
    // The seeded Host has an empty job registry: every row below is history.
    expect(scaffold.ctx.jobs.list(brandString<SessionId>(OWNER))).toEqual([])
    const browser = await chromium.launch()
    try {
      const page = await newEnglishPage(browser)
      const tripwire = watchConsole(page)
      await page.addInitScript((sessionId) => {
        localStorage.setItem('dsh.sessions.current', JSON.stringify({ sessionId }))
      }, id)
      await page.goto(scaffold.authenticatedUrl)
      await page.getByRole('button', { name: 'Session panel', exact: true }).click()
      const section = page.locator(SECTION)
      const list = section.getByRole('list')
      await list.waitFor({ timeout: 20_000 })

      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
      for (const [jobId, label] of [[COMPLETED, 'release build finished'], [FAILED, 'typecheck failed'], [KILLED, 'watch stopped by user']] as const) {
        const row = list.getByRole('listitem').filter({ hasText: label })
        await row.waitFor({ timeout: 10_000 })
        const copy = row.getByRole('button', { name: `Copy job ID · ${jobId}`, exact: true })
        await copy.waitFor({ timeout: 10_000 })
        // Read-only history: no live output panel and no stop control.
        expect(await row.getByRole('button', { name: /^Show live output of /u }).count()).toBe(0)
        expect(await row.locator('[data-kill-state]').count()).toBe(0)
        await row.locator('[data-job-label]').hover()
        await page.getByText(`Job ID ${jobId}`, { exact: true }).waitFor()
        await page.evaluate(() => navigator.clipboard.writeText(''))
        await copy.click()
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(jobId)
        await page.mouse.move(0, 0)
      }
      await saveEvidenceShot(page, 'job-history-panel-evidence')

      // Unsettled, foreign-owner, and inherited-parent records stay invisible.
      for (const label of ['never settled', 'foreign owner job', 'parent job']) {
        expect(await list.getByText(label, { exact: true }).count()).toBe(0)
      }
      expect(await section.getByRole('button', { name: 'Finished 3', exact: true }).count()).toBe(1)

      // A wide and a narrow panel both keep every ID reachable.
      await page.setViewportSize({ width: 390, height: 700 })
      if (!await section.isVisible()) {
        await page.getByRole('button', { name: 'Session panel', exact: true }).click()
        await section.waitFor()
      }
      for (const jobId of [COMPLETED, FAILED, KILLED]) {
        const copy = list.getByRole('button', { name: `Copy job ID · ${jobId}`, exact: true })
        await copy.waitFor()
        expect(await copy.isVisible()).toBe(true)
      }
      expect(tripwire.pageErrors).toEqual([])
    } finally {
      await browser.close()
    }
  } finally {
    await scaffold.close()
  }
}, 180_000)
