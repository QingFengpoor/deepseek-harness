/** Host registration for browser Chat preferences. */
import type {} from '@deepseek-ai/dsh-settings'

import type { Volatile, Context } from '@deepseek-ai/cordis'
import type {
  ChatSettings, CollapseTiming, FoldedReplies, InheritedHistoryMode, LinkOpening, PerformanceUsageMode,
} from './chat-settings.ts'
import z from '@deepseek-ai/schemastery'
import { INHERITED_HISTORY_FIELD, TRANSCRIPT_VIEW_FIELD } from './chat-settings.ts'

import { ChatSettingsFields } from './chat-settings.ts'

export {
  CHAT_SETTINGS_NAMESPACE, DEFAULT_INHERITED_HISTORY, DEFAULT_TRANSCRIPT_VIEW_MODE,
  INHERITED_HISTORY_FIELD, INHERITED_HISTORY_MODES, LEGACY_TRANSCRIPT_VIEW_MODE,
  LEGACY_EXPANDED_TRANSCRIPT_VIEW_MODE, TRANSCRIPT_VIEW_FIELD,
  TRANSCRIPT_VIEW_MODES, type ChatSettings, type InheritedHistoryMode, type TranscriptViewMode,
} from './chat-settings.ts'

/** Runtime preferences projected to the browser. */
export interface Config {
  /** Completed turn transcript presentation. */
  transcriptView: Volatile<ChatSettings['transcriptView']>
  /** When completed work details return to their historical presentation. */
  collapseTiming: Volatile<CollapseTiming>
  /** Assistant replies kept visible while a completed Turn folds its process. */
  foldedReplies: Volatile<FoldedReplies>
  /** Performance and usage detail level. */
  performanceUsage: Volatile<PerformanceUsageMode>
  /** Default destination for Chat HTTP(S) links. */
  linkOpening: Volatile<LinkOpening>
  /** Turns inherited from a fork source: folded into one row, hidden, or shown. */
  inheritedHistory: Volatile<InheritedHistoryMode>
}

/** Live preferences projected to the browser. */
export const Config = z.object({
  [TRANSCRIPT_VIEW_FIELD]: ChatSettingsFields[TRANSCRIPT_VIEW_FIELD].volatile(),
  collapseTiming: ChatSettingsFields.collapseTiming.volatile(),
  foldedReplies: ChatSettingsFields.foldedReplies.volatile(),
  performanceUsage: ChatSettingsFields['performanceUsage'].volatile(),
  linkOpening: ChatSettingsFields.linkOpening.volatile(),
  [INHERITED_HISTORY_FIELD]: ChatSettingsFields[INHERITED_HISTORY_FIELD].volatile(),
})

/** Host preferences are consumed through the configuration form projection.
 * @param ctx Plugin context used for optional settings presentation.
 */
export function apply(ctx: Context): void {
  ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })
}
