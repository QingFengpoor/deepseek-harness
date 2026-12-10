/** Serialize semantic draft spans without turning quoted references into gestures. */
import { formatAnnotatedQuoteText, formatQuoteText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { DraftQuoteAnnotation, DraftSnapshot } from '../contract/draft-editor.ts'

type DraftToken = { readonly kind: 'text'; text: string } | { readonly kind: 'quote'; readonly text: string; readonly annotation?: DraftQuoteAnnotation }
interface DraftSpan {
  readonly offset: number
  readonly length: number
  readonly token: DraftToken
}

/**
 * The submitted text must stay valid Markdown, yet the transcript also has to
 * reproduce the layout the composer showed: a quote spliced inline with the
 * sentence around it reads differently from a quote the author put on its own
 * line. Markdown cannot spell that difference out, so a quote boundary records
 * the author's own break as a third newline:
 *
 * - `text\n\n> excerpt` — the composer spliced the quote onto the text line.
 * - `text\n\n\n> excerpt` — the author broke the line before the quote.
 * - `> excerpt\n\nanswer` — the answer continues on the excerpt's own line.
 * - `> excerpt\n\n\nanswer` — the author broke the line after the quote.
 *
 * The blank line is required in both cases: one newline only would let a
 * block quote interrupt the paragraph, and a single newline after the quote
 * would make the answer a lazy continuation line OF the quote block. Typed
 * prose never produces the third newline, so hand-written block quotes keep
 * their meaning (`> ` lines stay block quotes; see the transcript rule).
 */
const QUOTE_SEPARATOR = '\n\n'


function pushText(tokens: DraftToken[], text: string): void {
  if (text === '') return
  const last = tokens.at(-1)
  if (last?.kind === 'text') last.text += text
  else tokens.push({ kind: 'text', text })
}

/** Keep only the typed line breaks of whitespace trimmed beside a quote. */
function lineBreaks(whitespace: string): string {
  return whitespace.replace(/[^\n]/gu, '')
}

/** Join tokens so the newline run beside each quote is one blank line plus the line breaks typed there. */
function joinQuoteBoundaries(tokens: readonly DraftToken[]): string {
  return tokens.map((token, index) => {
    const afterQuote = tokens[index - 1]?.kind === 'quote'
    if (token.kind === 'quote') {
      // Annotated quotes keep their numbered prefix, so the marker survives the join.
      const text = token.annotation === undefined
        ? formatQuoteText(token.text)
        : formatAnnotatedQuoteText(token.text, token.annotation)
      return (afterQuote ? QUOTE_SEPARATOR : '') + text
    }
    const beforeQuote = tokens[index + 1]?.kind === 'quote'
    const start = afterQuote ? token.text.length - token.text.trimStart().length : 0
    const end = beforeQuote ? token.text.trimEnd().length : token.text.length
    if (start >= end) return afterQuote && beforeQuote ? QUOTE_SEPARATOR + lineBreaks(token.text) : ''
    return (afterQuote ? QUOTE_SEPARATOR + lineBreaks(token.text.slice(0, start)) : '')
      + token.text.slice(start, end)
      + (beforeQuote ? lineBreaks(token.text.slice(end)) + QUOTE_SEPARATOR : '')
  }).join('')
}

export function serializeDraftPrompt(
  draft: DraftSnapshot,
  serializeReference: (source: string, ref: string) => Promise<string>,
): string | Promise<string> {
  const build = (references: readonly DraftSpan[]): string => {
    const spans = [
      ...references,
      ...(draft.quotes ?? []).map(quote => ({ offset: quote.offset, length: quote.length,
        token: { kind: 'quote' as const, text: quote.text,
          ...(quote.annotation === undefined ? {} : { annotation: quote.annotation }) } })),
    ].sort((a, b) => a.offset - b.offset)
    const tokens: DraftToken[] = []
    let cursor = 0
    for (const span of spans) {
      pushText(tokens, draft.text.slice(cursor, span.offset))
      if (span.token.kind === 'text') pushText(tokens, span.token.text)
      else tokens.push(span.token)
      cursor = span.offset + span.length
    }
    pushText(tokens, draft.text.slice(cursor))
    const first = tokens[0]
    if (first?.kind === 'text') first.text = first.text.trimStart()
    const last = tokens.at(-1)
    if (last?.kind === 'text') last.text = last.text.trimEnd()
    return joinQuoteBoundaries(tokens)
  }
  if (draft.references.length === 0) return build([])
  return Promise.all(draft.references.map(async reference => ({
    offset: reference.offset, length: reference.length,
    token: { kind: 'text' as const, text: await serializeReference(reference.source, reference.ref) },
  }))).then(build)
}
