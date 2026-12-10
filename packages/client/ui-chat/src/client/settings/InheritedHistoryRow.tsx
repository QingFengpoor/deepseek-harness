/** General Settings row for turns a forked Session inherited. */

import { useCallback, useMemo } from 'react'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { INHERITED_HISTORY_MODES, type InheritedHistoryMode } from '../../chat-settings.ts'
import type { ChatKey } from '../locale.ts'
import { PreferenceRow } from './PreferenceRow.tsx'

/** Registration-side inherited-turns preference face. */
export interface InheritedHistoryRowInjected {
  hooks: {
    /** Persisted inherited-turns display bound as useInheritedHistory. */
    inheritedHistory: SnapshotStore<InheritedHistoryMode>
  }
  /** Persist how inherited turns are displayed. */
  setInheritedHistory: (mode: InheritedHistoryMode) => void
}

/** Full Settings-row props. */
export type InheritedHistoryRowProps =
  PropsRuntime<'settings.general.group.display.item'>
  & PropsLocale<'chat'>
  & InjectFace<InheritedHistoryRowInjected>

const LABELS = {
  collapse: 'settings.inheritedHistory.collapse',
  hide: 'settings.inheritedHistory.hide',
  show: 'settings.inheritedHistory.show',
} as const satisfies Record<InheritedHistoryMode, ChatKey>

/**
 * Render the inherited-turns selector: fold into one row, hide, or show every turn.
 * @param props - composed Settings slot props.
 * @returns the preference row.
 */
export function InheritedHistoryRow({ useInheritedHistory, setInheritedHistory, t }: InheritedHistoryRowProps) {
  const mode = useInheritedHistory(value => value)
  // Both the handler and the option list keep stable identities: the row is a memo
  // component, so a fresh array or arrow per render would defeat it.
  const pickMode = useCallback((value: string): void => {
    setInheritedHistory(value as InheritedHistoryMode)
  }, [setInheritedHistory])
  const options = useMemo(
    () => INHERITED_HISTORY_MODES.map(id => ({ id, label: t(LABELS[id]) })),
    [t],
  )
  return (
    <PreferenceRow
      title={t('settings.inheritedHistory.title')}
      description={t('settings.inheritedHistory.description')}
      value={mode}
      selectedLabel={t(LABELS[mode])}
      options={options}
      onSelect={pickMode}
    />
  )
}
