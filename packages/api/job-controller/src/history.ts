/** Incremental, Session-owned projection of persisted terminal job records. */
import type { JobSettledData } from '@deepseek-ai/dsh-jobs'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { SessionStateDefinition } from '@deepseek-ai/dsh-session-data'
import type {} from '@deepseek-ai/dsh-session-data'
import type { HistoricalJobView } from './types.ts'

interface SettledJobHistoryState {
  readonly owner: SessionId
  readonly byId: ReadonlyMap<string, HistoricalJobView>
}

/**
 * Keep only terminal jobs owned by the Session being projected. The event fold
 * is attached to SessionData, so each Session scans its existing history once
 * and subsequent calls apply only new events.
 */
export const settledJobHistoryDefinition: SessionStateDefinition<string, SettledJobHistoryState> = {
  key: 'job-controller.settled-history',
  init: header => ({ owner: header.id, byId: new Map() }),
  apply: (state, event) => {
    if (event.type !== 'job/settled' || event.data.owner !== state.owner) return state
    const byId = new Map(state.byId)
    byId.set(String(event.data.jobId), toHistoricalJobView(event.data))
    return { ...state, byId }
  },
}

/** Read persisted terminal jobs for one already-open Session. */
export function settledJobsForSession(session: Session): readonly HistoricalJobView[] {
  return [...session.readonlyView().evaluateState(settledJobHistoryDefinition).byId.values()]
}

function toHistoricalJobView(event: JobSettledData): HistoricalJobView {
  return {
    id: event.jobId,
    kind: event.kind,
    label: event.label,
    status: event.status,
    startedAt: event.startedAt,
    finishedAt: event.finishedAt,
    ...event.detail === undefined ? {} : { detail: event.detail },
  }
}
