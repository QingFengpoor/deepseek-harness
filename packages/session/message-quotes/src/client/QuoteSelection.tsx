/** Quote and side-chat actions rendered through the Chat text-interaction Slot. */
import { useEffect } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { requestSideChat, sideChatAvailable } from './side-chat-bridge.ts'
import css from './QuoteSelection.module.css'

/**
 * Capture the chat anchor key of the message that owns the current DOM
 * selection. The surface's pointer-down prevention keeps the selection alive,
 * so the anchor node still points into the quoted message at click time.
 * @returns the `data-chat-anchor-key` value, or undefined outside a chat node.
 */
function selectionAnchorKey(): string | undefined {
  const node = document.getSelection()?.anchorNode
  const element = node instanceof Element ? node : node?.parentElement ?? null
  return element?.closest('[data-chat-anchor-key]')?.getAttribute('data-chat-anchor-key') ?? undefined
}

/**
 * Render the actions for a selection admitted by the Quote plugin: annotate
 * the selection into the composer, or hand it to the side chat when one is
 * installed.
 * @param props - area-local text interaction and standard Session/composer seats.
 * @returns the action buttons after a valid selection in a writable conversation.
 */
export function QuoteSelectionAction({ dismiss, readText, clearSelection, inputActions, useSession, sessionId, t }:
PropsRuntime<'conversation.chat.text-interaction'> & PropsLocale<'messageQuotes'>) {
  const enabled = useSession(s => !s.removed && (s.subagent === null
    || s.subagent.address.mode === 'continuable'))
  useEffect(() => {
    if (!enabled) dismiss()
  }, [enabled, dismiss])
  if (!enabled) return null
  return <span className={css.actions}>
    <button type="button" className={css.action} aria-label={t('quote.annotate')}
      onPointerDown={(event) => { event.preventDefault() }}
      onClick={() => {
        const text = readText()
        if (text === null) { dismiss(); return }
        const source = selectionAnchorKey()
        if (!inputActions.insertQuote(text, undefined, { annotate: true, ...(source === undefined ? {} : { source }) })) return
        clearSelection()
        dismiss()
      }}>{t('quote.annotate')}</button>
    {sideChatAvailable() && <button type="button" className={css.action} aria-label={t('quote.sideChat')}
      onPointerDown={(event) => { event.preventDefault() }}
      onClick={() => {
        const text = readText()
        if (text === null) { dismiss(); return }
        requestSideChat({ sessionId, text })
        clearSelection()
        dismiss()
      }}>{t('quote.sideChat')}</button>}
  </span>
}
