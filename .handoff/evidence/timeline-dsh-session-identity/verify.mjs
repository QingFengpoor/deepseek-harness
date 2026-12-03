// Isolated mixed-loading verification for the Timeline dsh-session identity fix.
// Runs the SHIPPED installation modules (resolver, session, agent-loop testkit)
// against a REPLICA profile, installs the production runtime interception, then
// mounts the replica's @deepseek-ai/dsh-timeline and drives the real tool flow.
// Usage: node verify.mjs --expect broken|fixed --home <replicaHome> --root <sessionStorageRoot>
import { createRequire } from 'node:module'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const INSTALL = '/home/qizhuo/.local/opt/dsh-multiroot/2026-12-03'
const CLI_ANCHOR = join(INSTALL, 'apps/cli/package.json')

const argv = process.argv.slice(2)
const opt = (name) => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1] }
const expectMode = opt('--expect')
const home = opt('--home')
const storageRoot = opt('--root')
if (!['broken', 'fixed'].includes(expectMode) || !home || !storageRoot) {
  console.error('usage: node verify.mjs --expect broken|fixed --home <dir> --root <dir>')
  process.exit(2)
}
const profileDir = join(home, 'profiles', 'web')

const importEntry = (entry) => import(pathToFileURL(entry).href)
const importPkg = async (name, ...anchors) => {
  for (const anchor of anchors.length > 0 ? anchors : [CLI_ANCHOR]) {
    try {
      return await importEntry(createRequire(anchor).resolve(name))
    } catch { /* try the next anchor */ }
  }
  throw new Error(`cannot resolve ${name} from ${anchors.join(', ')}`)
}

const results = []
const check = (label, ok, detail = '') => {
  results.push({ label, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`)
}

console.log(`mode=${expectMode} node=${process.version}`)
console.log(`install=${INSTALL}`)
console.log(`profile=${profileDir}`)

// --- installation modules (native single-copy resolution) ---
const { Context } = await importPkg('@deepseek-ai/cordis')
const { createRuntimeResolution, loadProfileDirectory, PluginPackages } = await importPkg('@deepseek-ai/dsh-app-boot')
const { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } = await importEntry(
  join(INSTALL, 'packages/test-support/agent-loop-testkit/lib/index.js'))
const Jsonl = await importEntry(join(INSTALL, 'packages/session/session-persistence-jsonl/lib/index.js'))
const { createUserMessage, isAgentLoopRequest, LlmAdapter, ToolCallId } = await importPkg('@deepseek-ai/dsh-llm',
  join(INSTALL, 'packages/test-support/agent-loop-testkit/package.json'))
const { defineTool } = await importPkg('@deepseek-ai/dsh-tools',
  join(INSTALL, 'packages/test-support/agent-loop-testkit/package.json'))
const { SessionId } = await importPkg('@deepseek-ai/dsh-session')
const hostSession = await importPkg('@deepseek-ai/dsh-session')

// --- fixture adapter (copied from packages/experimental/timeline/tests/fixture.ts) ---
const textOutput = {
  schema: { type: 'string' },
  render: (_args, text) => [{ type: 'text', text }],
}
const summary = { progress: ['done'], uncertainties: [], userActions: [] }
const textChunks = (text) => [
  { type: 'block-end', index: 0, block: { type: 'text', text } },
  { type: 'finish', reason: { kind: 'stop' } },
]
async function untilReleased(promise, signal) {
  if (signal?.aborted) return
  const abort = Promise.withResolvers()
  const done = () => { abort.resolve(undefined) }
  signal?.addEventListener('abort', done, { once: true })
  try {
    await Promise.race([promise, abort.promise])
  } finally {
    signal?.removeEventListener('abort', done)
  }
}
class Adapter extends LlmAdapter {
  main = []
  checks = []
  ready = Promise.withResolvers()
  release = Promise.withResolvers()
  answer = JSON.stringify(summary)
  answers = []
  calls = 1
  steps = 1
  fail = false
  mainActions = []
  counts = new Map()
  waiters = []
  waitForMain(count) {
    if (this.main.length >= count) return Promise.resolve()
    return new Promise((resolve) => { this.waiters.push({ count, resolve }) })
  }
  resolveModel(provider, model) {
    return Promise.resolve({ provider, id: model, name: model })
  }
  async *stream(options) {
    if (!isAgentLoopRequest(options)) {
      this.checks.push(options)
      try {
        options.signal?.throwIfAborted()
        if (this.fail) throw new Error('Fixture summary failure')
        const answer = this.answers.shift() ?? this.answer
        yield* textChunks(answer)
      } finally { /* no active counter needed here */ }
      return
    }
    this.main.push(options)
    for (const waiter of this.waiters) if (this.main.length >= waiter.count) waiter.resolve()
    const id = options.sessionId ?? ''
    const step = this.counts.get(id) ?? 0
    this.counts.set(id, step + 1)
    const action = this.mainActions[step]
    if (action !== undefined || (step < this.steps && this.calls > 0)) {
      const calls = action?.(options) ?? Array.from({ length: this.calls }, () => ({ name: 'echo', arguments: '{}' }))
      for (const [index, call] of calls.entries())
        yield { type: 'block-end', index, block: { type: 'tool-call', id: ToolCallId(`${id}-${step}-${index}`), ...call } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
      return
    }
    this.ready.resolve(undefined)
    await untilReleased(this.release.promise, options.signal)
    if (!options.signal?.aborted) yield* textChunks('Main task finished.')
  }
}

// --- runtime resolution + production interception ---
const profile = loadProfileDirectory('dsh', profileDir, CLI_ANCHOR)
console.log(`skipped bundles: ${profile.skippedBundles.map(b => `${b.packageName} (${b.reason.slice(0, 120)})`).join('; ') || '(none)'}`)
const resolution = await createRuntimeResolution({ installAnchor: CLI_ANCHOR, profile, home })

const timelineEntry = join(realpathSync(join(profileDir, 'node_modules', '@deepseek-ai', 'dsh-timeline')), 'lib', 'index.js')
console.log(`timeline entry: ${timelineEntry}`)

const mount = async (ctx) => {
  await ctx.plugin(PluginPackages, { resolution })
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(Jsonl, { root: storageRoot, compression: 'none' })
  const adapter = new Adapter()
  ctx.llm.registerAdapter(['fixture'], adapter)
  ctx.tools.register(defineTool({
    name: 'echo', description: 'Read a fixture', parameters: {}, output: textOutput,
    execute: () => Promise.resolve('Fixture read complete'),
  }))
  const Timeline = await importEntry(timelineEntry)
  await ctx.plugin(Timeline, { intervalMs: 60000, rollupFactors: [5, 12, 24] })
  await mountAgentLoopTestHarness(ctx)
  return adapter
}

const ctx = new Context()
const adapter = await mount(ctx)

// --- assertion 1: where does the plugin's dsh-session import route? ---
const parentURL = pathToFileURL(timelineEntry).href
const routed = ctx.pluginPackages.packageOf('@deepseek-ai/dsh-session', parentURL)
const routedDir = routed?.dir ?? '(unresolved)'
console.log(`plugin dsh-session routes to: ${routedDir}`)
const installationSessionDir = realpathSync(join(INSTALL, 'packages/core/session'))
const routesToInstallation = routed !== undefined && realpathSync(routedDir) === installationSessionDir
check('routing: plugin dsh-session -> installation copy',
  expectMode === 'fixed' ? routesToInstallation : !routesToInstallation, routedDir)

// --- assertion 2: Session class identity through the intercepted CJS resolver ---
const pluginSessionEntry = createRequire(timelineEntry).resolve('@deepseek-ai/dsh-session')
console.log(`plugin dsh-session entry: ${pluginSessionEntry}`)
const pluginSession = await importEntry(pluginSessionEntry)
const sameSession = hostSession.Session === pluginSession.Session
check(`identity: Session constructor ${expectMode === 'fixed' ? 'unified with host' : 'duplicated (differs from host)'}`,
  expectMode === 'fixed' ? sameSession : !sameSession)

// --- scenario: create agent, probe append, scripted tool flow ---
const lifecycle = await ctx.agents.create({
  sessionId: SessionId(`timeline-verify-${Date.now()}`),
  meta: { cwd: process.cwd() },
  agentOptions: { provider: 'fixture', model: 'timeline' },
})
const agent = lifecycle.agent
const sessionId = agent.session.id
console.log(`session: ${sessionId}`)

if (opt('--scenario') === 'history') {
  const tool = async (name, args, callId) => {
    const batch = await ctx.tools.execute({
      agent, signal: new AbortController().signal,
      calls: [{ type: 'tool-call', id: callId, name, arguments: JSON.stringify(args) }],
    })
    return batch.results[0].result
  }
  const t1 = await tool('timeline_tree', { action: 'start', title: 'Verify saved revisions' }, 'probe-c0')
  console.log('history probe tree:', JSON.stringify(t1))
  const details = 'Evidence '.repeat(400)
  const t2 = await tool('timeline_tasks', { tasks: [{ id: 'check', title: 'Verify restart', description: 'Check recovery.', details }] }, 'probe-c1')
  console.log('history probe add:', JSON.stringify(t2).slice(0, 500))
  const t3 = await tool('timeline_tasks', { tasks: [{ id: 'check', done: [1, 2], note: 'Restart check passed.' }] }, 'probe-c2')
  console.log('history probe done-update:', JSON.stringify(t3).slice(0, 800))
  await ctx.sessions.flush(agent.session)
  await ctx.fiber.dispose()
  process.exit(0)
}

const probeRecord = {
  version: 1, sessionId, callId: 'probe-call-1',
  tree: { id: 'tree-0123456789abcdef', title: '探针树', description: '', tasks: [], createdAt: Date.now() },
}
let probeError
try {
  await ctx.timeline.append(agent.session, 'plugin:timeline/tree', probeRecord)
} catch (error) { probeError = error }
const probeText = probeError === undefined ? 'append ok' : String(probeError.stack ?? probeError).split('\n').slice(0, 2).join(' | ')
console.log(`append probe: ${probeText}`)
check('probe: ctx.timeline.append tree record',
  expectMode === 'fixed' ? probeError === undefined : String(probeError).includes('Receiver must be an instance of class Session'),
  probeError === undefined ? 'append succeeded' : String(probeError).split('\n')[0])

adapter.mainActions = [
  () => [{ name: 'timeline_tree', arguments: JSON.stringify({ action: 'start', title: '隔离验证树', description: '混合装载端到端验证' }) }],
  () => [{ name: 'timeline_tasks', arguments: JSON.stringify({ tasks: [{ id: 'check-save', title: '核对保存' }, { id: 'check-reload', title: '核对重载' }] }) }],
  () => [{ name: 'timeline_tasks', arguments: JSON.stringify({ tasks: [{ id: 'check-save', status: 'done', note: '已保存并读回' }] }) }],
]
adapter.release.resolve(undefined)
agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: '执行验证步骤' }] }))
await agent.whenIdle()
const view = ctx.timeline.stateOf(agent.session).view
const toolTree = view.trees.find(tree => tree.title === '隔离验证树')
console.log(`trees after flow: ${JSON.stringify(view.trees.map(tree => ({ id: tree.id, title: tree.title, tasks: tree.tasks.map(task => ({ id: task.id, status: task.status })) })))}`)
if (expectMode === 'fixed') {
  check('flow: timeline_tree created the tree', toolTree !== undefined && toolTree.tasks.length === 2)
  check('flow: timeline_tasks update applied', toolTree?.tasks.find(task => task.id === 'check-save')?.status === 'done')
} else {
  check('flow: writes blocked like production', toolTree === undefined, `${view.trees.length} trees visible`)
}

await ctx.sessions.flush(agent.session)
await ctx.fiber.dispose()

// --- controlled reload: new Context, resume the persisted session ---
const ctx2 = new Context()
await mount(ctx2)
const resumed = await ctx2.agents.resume({ resumeSessionId: sessionId, agentOptions: { provider: 'fixture', model: 'timeline' } })
const restored = ctx2.timeline.stateOf(resumed.agent.session).view
const restoredTree = restored.trees.find(tree => tree.title === '隔离验证树')
console.log(`trees after reload: ${JSON.stringify(restored.trees.map(tree => ({ id: tree.id, title: tree.title, tasks: tree.tasks.map(task => ({ id: task.id, status: task.status })) })))}`)
if (expectMode === 'fixed') {
  check('reload: probe tree persisted', restored.trees.some(tree => tree.id === 'tree-0123456789abcdef'))
  check('reload: tool tree and update persisted',
    restoredTree !== undefined && restoredTree.tasks.find(task => task.id === 'check-save')?.status === 'done'
      && restoredTree.tasks.find(task => task.id === 'check-reload')?.status === 'pending')
} else {
  check('reload: no timeline records persisted', restored.trees.length === 0, `${restored.trees.length} trees`)
}
await ctx2.fiber.dispose()

const failed = results.filter(r => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
