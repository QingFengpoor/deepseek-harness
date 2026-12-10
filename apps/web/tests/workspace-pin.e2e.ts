/** Browser acceptance for pinned Workspace ordering in the shipped Web surface. */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { launchWebScaffold, seedSession, watchConsole, type WebScaffold } from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'

const FIXTURE = fileURLToPath(new URL('../../../snapshots/web/seeded-history/session.v3.jsonl', import.meta.url))
const ARTIFACTS = fileURLToPath(new URL('../../../.artifacts/', import.meta.url))
const PREF_KEY = 'dsh.workspace.view.v5'
const GAMMA_NAME = 'Gamma project with a deliberately long workspace name'
/** Read the persisted Workspace-view pins; the blob is the store's own JSON. */
const readPins = (key: string): string[] => {
  const raw = localStorage.getItem(key)
  return raw === null ? [] : (JSON.parse(raw) as { pinnedWorkspaceIds?: string[] }).pinnedWorkspaceIds ?? []
}

describe('web e2e: Workspace pinning', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let workspaceIds: WorkspaceId[]

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    const seed = await readFile(FIXTURE, 'utf8')
    const now = Date.now()
    const entries = [
      { id: 'pin-alpha', name: 'Alpha project', updated: 10, title: 'Alpha conversation' },
      { id: 'pin-beta', name: 'Beta project', updated: 30, title: 'Beta conversation' },
      { id: 'pin-gamma', name: GAMMA_NAME, updated: 20, title: 'Gamma conversation' },
      { id: 'pin-delta', name: 'Delta project', updated: 35, title: 'Delta conversation' },
    ] as const
    type TestWorkspace = Awaited<ReturnType<typeof scaffold.ctx.workspaceRegistry.create>>
    const workspaces: TestWorkspace[] = []
    for (const [index, entry] of entries.entries()) {
      const path = join(scaffold.workspaceCwd, `pin-workspace-${index}`)
      await mkdir(path)
      workspaces.push(await scaffold.ctx.workspaceRegistry.create(path, entry.name))
    }
    workspaceIds = workspaces.map(workspace => workspace.id)
    const sessions = await Promise.all(entries.map(async ({ id, title, updated }, index) => {
      const sessionScaffold = { ...scaffold, workspaceCwd: workspaces[index]!.path }
      const sessionId = await seedSession(sessionScaffold, seed, id, undefined, { createdAt: now - (40 - updated) * 60_000 })
      await workspaces[index]!.attachSession(sessionId)
      await scaffold.ctx.sessionController.rename({ sessionId, title })
      return sessionId
    }))

    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    await page.clock.setFixedTime(now)
    await page.addInitScript(({ workspaceIds, preferenceKey }) => {
      // Seed once: this script also runs on every reload, and re-seeding would
      // erase the pins the reload is supposed to restore.
      if (localStorage.getItem(preferenceKey) !== null) return
      localStorage.setItem(preferenceKey, JSON.stringify({
        groupBy: 'workspace', orderBy: 'updated', groupsByActive: false,
        groupExpansion: Object.fromEntries(workspaceIds.map(id => [id, true])),
        sessionOrderByAccount: {}, pinnedWorkspaceIds: [],
      }))
    }, { workspaceIds, preferenceKey: PREF_KEY })
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[role="tree"][aria-label="Sessions"]', { timeout: 30_000 })
    await page.waitForFunction(
      () => document.querySelectorAll('[role="treeitem"][aria-expanded]').length === 4,
      undefined,
      { timeout: 30_000 },
    )
    expect(sessions).toHaveLength(4)
  })

  afterAll(async () => {
    try {
      await browser?.close()
    } finally {
      await scaffold?.close()
    }
  })

  it('pins, persists, unpins back to current activity, and stays usable in narrow and dark layouts', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-workspace-pin'))
    const tripwire = watchConsole(page)
    const row = (id: string) => page.locator(`[data-row-key="workspace:${id}"]`)
    const order = () => page.locator('[role="treeitem"][aria-expanded]').evaluateAll(rows =>
      rows.map(element => element.getAttribute('data-row-key')?.replace('workspace:', '')))
    const alpha = row(workspaceIds[0]!)
    const gamma = row(workspaceIds[2]!)
    const pin = (name: string) => page.getByRole('button', { name: new RegExp(`^(Pin|Unpin) workspace ${name}$`, 'u') })
    const alphaId = workspaceIds[0]!.replace('workspace:', '')
    const gammaId = workspaceIds[2]!.replace('workspace:', '')
    const deltaId = workspaceIds[3]!.replace('workspace:', '')
    const betaId = workspaceIds[1]!.replace('workspace:', '')
    await expect.poll(() => page.locator('[role="treeitem"][aria-expanded]').count()).toBe(4)
    // Registry order is Host-owned; capture it instead of assuming creation order.
    const baseline = (await order()) as string[]
    expect(baseline).toHaveLength(4)
    const ordinary = baseline.filter(id => id !== alphaId && id !== gammaId)

    await alpha.hover()
    await pin('Alpha project').click()
    await expect.poll(order).toEqual([alphaId, ...baseline.filter(id => id !== alphaId)])
    await gamma.hover()
    await pin(GAMMA_NAME).click()
    await expect.poll(order).toEqual([gammaId, alphaId, ...ordinary])
    const pinnedOrder = (await order()) as string[]
    expect(pinnedOrder).toEqual([gammaId, alphaId, ...ordinary])
    expect(await page.getByRole('button', { name: `Unpin workspace ${GAMMA_NAME}`, exact: true }).getAttribute('aria-pressed')).toBe('true')
    expect(await page.getByRole('button', { name: 'Unpin workspace Alpha project', exact: true }).getAttribute('aria-pressed')).toBe('true')
    expect(await page.evaluate(readPins, PREF_KEY))
      .toEqual([workspaceIds[2], workspaceIds[0]])

    // Activity ordering keeps the pinned block ahead of every ordinary Workspace.
    await page.getByRole('button', { name: 'View options' }).click()
    await page.getByRole('menuitem', { name: 'Sort by recent activity', exact: true }).click()
    await expect.poll(order).toEqual([gammaId, alphaId, deltaId, betaId])
    await page.getByRole('button', { name: 'View options' }).click()
    await page.getByRole('menuitem', { name: 'Workspace order', exact: true }).click()
    await expect.poll(order).toEqual([gammaId, alphaId, ...ordinary])

    // Between SIDEBAR_AUTO_COLLAPSE (1024) and the default 1440: docked and expanded, but constrained.
    await page.setViewportSize({ width: 1100, height: 720 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await mkdir(ARTIFACTS, { recursive: true })
    await gamma.hover()
    expect(await pin(GAMMA_NAME).isVisible()).toBe(true)
    await page.screenshot({ path: join(ARTIFACTS, 'workspace-pin-dark-narrow.png'), fullPage: true })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.reload({ waitUntil: 'load' })
    await expect.poll(async () => ({
      order: await order(),
      pins: await page.evaluate(readPins, PREF_KEY),
    })).toEqual({ order: pinnedOrder, pins: [workspaceIds[2], workspaceIds[0]] })

    await page.getByRole('button', { name: 'View options' }).click()
    await page.getByRole('menuitem', { name: 'In one list', exact: true }).click()
    await expect.poll(() => page.locator('[role="treeitem"][aria-expanded]').count()).toBe(0)
    expect(await page.getByRole('button', { name: /^(Pin|Unpin) workspace /u }).count()).toBe(0)
    await page.getByRole('button', { name: 'View options' }).click()
    await page.getByRole('menuitem', { name: 'WorkSpace', exact: true }).click()
    await expect.poll(order).toEqual([gammaId, alphaId, ...ordinary])

    await page.getByRole('button', { name: 'View options' }).click()
    await page.getByRole('menuitem', { name: 'Sort by recent activity', exact: true }).click()
    await expect.poll(order).toEqual([gammaId, alphaId, deltaId, betaId])
    await page.getByRole('button', { name: `Unpin workspace ${GAMMA_NAME}`, exact: true }).click()
    await expect.poll(order).toEqual([alphaId, deltaId, betaId, gammaId])
    expect(await page.getByRole('button', { name: `Pin workspace ${GAMMA_NAME}`, exact: true }).getAttribute('aria-pressed')).toBe('false')
    expect(await row(workspaceIds[2]!).getAttribute('aria-expanded')).toBe('true')
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
    await mkdir(ARTIFACTS, { recursive: true })
    await writeFile(join(ARTIFACTS, 'workspace-pin-browser.txt'),
      `baseline order: ${baseline.join(' → ')}\nfinal order: ${(await order())?.join(' → ')}\n`
      + 'viewport: 1100x720, dark theme screenshot: workspace-pin-dark-narrow.png\n')
  })

  it('keeps focus and row interactions independent', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-workspace-pin-focus'))
    const tripwire = watchConsole(page)
    await page.evaluate((key) => {
      const saved = JSON.parse(localStorage.getItem(key)!) as { pinnedWorkspaceIds?: string[] }
      localStorage.setItem(key, JSON.stringify({ ...saved, pinnedWorkspaceIds: [] }))
    }, PREF_KEY)
    await page.emulateMedia({ colorScheme: 'light' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.reload({ waitUntil: 'load' })
    await expect.poll(() => page.locator('[role="treeitem"][aria-expanded]').count()).toBe(4)
    const alpha = page.locator(`[data-row-key="workspace:${workspaceIds[0]}"]`)
    const pin = () => page.getByRole('button', { name: /^(Pin|Unpin) workspace Alpha project$/u })
    await alpha.hover()
    await expect.poll(() => pin().isVisible()).toBe(true)
    const focused = await (await pin().elementHandle())?.evaluate((element) => {
      (element as HTMLElement).focus()
      return element === document.activeElement
    })
    expect(focused).toBe(true)
    const before = await pin().getAttribute('aria-pressed')
    await page.keyboard.press('Space')
    await expect.poll(() => pin().getAttribute('aria-pressed')).toBe(before === 'true' ? 'false' : 'true')
    expect(await alpha.getAttribute('aria-expanded')).toBe('true')
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  })
})
