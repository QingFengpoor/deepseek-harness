/** Literal display for text-derived quote nodes. */
import { QuotePreview } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { UserTextNodeProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import css from './QuotedUserText.module.css'

/**
 * Display decoded quote text without further interpretation; annotated quotes
 * additionally show their ordinal and comment.
 * @param props - the quote node produced by the registered blockquote matcher.
 * @returns the shared literal excerpt and clipped full-text popover.
 */
export function QuotedUserText({ node }: UserTextNodeProps<'quote'>) {
  const annotation = node.data.annotation
  if (annotation === undefined) return <QuotePreview text={node.data.text} />
  return (
    <span className={css.annotated} data-quote-seq={annotation.seq}>
      <span className={css.seq} aria-hidden>{annotation.seq}</span>
      <QuotePreview text={node.data.text} />
      {annotation.comment !== undefined && annotation.comment !== ''
        && <span className={css.comment}>{annotation.comment}</span>}
    </span>
  )
}
