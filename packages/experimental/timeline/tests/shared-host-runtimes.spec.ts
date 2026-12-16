/**
 * A profile installs this package from npm beside the dsh installation, so the
 * host runtimes it uses must resolve to the installation's single module
 * instance. `dsh-session-store` keeps the `Session` class and its private record
 * commit per module instance: a profile copy's `appendPluginRecord` rejects the
 * installation's sessions with `Receiver must be an instance of class Session`,
 * which is how timeline reads kept working while every task update failed.
 *
 * A dependency edge installs a second copy instead. Profile pnpm settings are
 * `nodeLinker: hoisted` with `autoInstallPeers: false`, so a peer is not
 * installed into the profile and the import reaches the installation's single
 * instance through the runtime resolution's interception layer.
 */
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

interface Manifest {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

const manifestPath = fileURLToPath(new URL('../package.json', import.meta.url))

/** Host runtimes whose module-local state must not be duplicated. */
const SHARED_HOST_RUNTIMES = [
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-error',
  '@deepseek-ai/dsh-scope',
  '@deepseek-ai/dsh-session-store',
  '@deepseek-ai/dsh-tools',
] as const

describe('profile installs share the installation host runtime instances', () => {
  it('declares every identity-bearing host runtime as a peer, never a dependency', async () => {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest
    for (const name of SHARED_HOST_RUNTIMES) {
      const peer = manifest.peerDependencies?.[name]
      expect(peer, `${name} must be a peerDependency`).toBeDefined()
      expect(manifest.devDependencies?.[name], `${name} devDependency must match its peer`).toBe(peer)
      expect(manifest.dependencies?.[name], `${name} must not be a dependency`).toBeUndefined()
    }
  })
})
