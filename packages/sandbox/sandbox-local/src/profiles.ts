/**
 * Internal Landlock and Seatbelt profile builders for the local sandbox
 * provider; `@deepseek-ai/dsh-util-bwrap` builds the bwrap profile.
 *
 * @module @deepseek-ai/dsh-sandbox-local/profiles
 */

import { existsSync } from 'node:fs'
import { grantArgs as landlockGrantArgs } from '@deepseek-ai/node-addon-system/landlock-run'
import { canonicalPath, workspaceWritableRoots, writableRoots } from '@deepseek-ai/dsh-sandbox'
import type { SandboxPolicy } from '@deepseek-ai/dsh-sandbox'

/**
 * Build the Landlock launcher grants for one file-effect policy.
 *
 * Landlock rules reference real inodes, so a sibling workspace root deleted
 * from disk after registration is skipped (`--bind-try` parity), while the
 * primary workspace root and explicit extra grants stay unfiltered so a
 * vanished primary workdir fails fast at ruleset construction.
 * @param policy - file-effect policy to express as Landlock allow-list grants.
 * @returns launcher grant arguments before the trailing separator and command argv.
 */
export function landlockProfileArgs(policy: SandboxPolicy): string[] {
  const readWrite = ['/dev/null']
  if (policy.mode === 'workspace-write') {
    const primary = canonicalPath(policy.workspaceRoot)
    const extras = new Set((policy.additionalWritableRoots ?? []).map(canonicalPath))
    // Keep the primary workspace root and explicit extra grants unfiltered so
    // a deleted primary workdir fails fast; only sibling workspace roots skip missing paths.
    readWrite.push(
      '/tmp',
      ...workspaceWritableRoots(policy).filter(root => root === primary || extras.has(root) || existsSync(root)),
    )
  }
  return landlockGrantArgs({ readOnly: ['/'], readWrite })
}

/** Quote one path as an SBPL string literal. */
function sbplString(path: string): string {
  return `"${path.replaceAll('\\', String.raw`\\`).replaceAll('"', String.raw`\"`)}"`
}

/**
 * Build the sandbox-exec arguments and SBPL profile for one policy. The
 * workspace-owned writable roots (workspace plus explicit extra directories)
 * come from the shared {@link writableRoots} helper (canonical, deduplicated)
 * so the Seatbelt grant and the in-process fs fence
 * (`@deepseek-ai/dsh-fs-sandbox`) can never drift apart; the helper adds the
 * documented Seatbelt temp areas.
 * @param policy - file-effect policy to express as an SBPL profile.
 * @returns sandbox-exec arguments before the trailing separator and command argv.
 */
export function seatbeltProfileArgs(policy: SandboxPolicy): string[] {
  const forms = ['(version 1)', '(allow default)', '(deny file-write*)', `(allow file-write* (literal ${sbplString('/dev/null')}))`]
  const roots = writableRoots(policy)
  if (roots.length > 0) {
    forms.push(`(allow file-write* ${roots.map(root => `(subpath ${sbplString(root)})`).join(' ')})`)
  }
  return ['-p', forms.join(' ')]
}
