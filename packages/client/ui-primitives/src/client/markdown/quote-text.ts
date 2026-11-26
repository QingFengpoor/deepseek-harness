/** Shared Markdown blockquote formatting for browser text. */

/**
 * Project selected visible text as an ordinary Markdown blockquote.
 * @param text - selected visible text without quote markers.
 * @returns one `> `-prefixed line per normalized input line.
 */
export function formatQuoteText(text: string): string {
  return text.replace(/\r\n?/gu, '\n').split('\n').map(line => `> ${line}`).join('\n')
}

/** Numbered annotation carried by one quoted excerpt; the comment stays optional. */
export interface QuoteAnnotation {
  /** 1-based ordinal assigned when the quote was added to the draft. */
  readonly seq: number
  /** Optional reviewer comment kept on one line. */
  readonly comment?: string
}

/** Annotation marker line inside a decoded excerpt: `【批注 3】 optional comment`. */
const ANNOTATION_LINE = /^【批注 ([1-9]\d*)】[ \t]?(.*)$/u

/**
 * Project selected text as a Markdown blockquote followed by its annotation
 * marker. The marker rides inside the same blockquote after one empty quoted
 * line, so the model reads the ordinal and comment together with the excerpt
 * and older renderers degrade to plain quote text.
 * @param text - selected visible text without quote markers.
 * @param annotation - ordinal and optional comment to append.
 * @returns the annotated blockquote text.
 */
export function formatAnnotatedQuoteText(text: string, annotation: QuoteAnnotation): string {
  const comment = annotation.comment?.trim() ?? ''
  const marker = `【批注 ${annotation.seq}】${comment === '' ? '' : ` ${comment}`}`
  return `${formatQuoteText(text)}\n>\n> ${marker}`
}

/**
 * Split a decoded excerpt into its original text and trailing annotation.
 * The marker is recognized only as the final line preceded by an empty line,
 * which is exactly the shape `formatAnnotatedQuoteText` appends; excerpts
 * without that shape are returned as null so plain quotes keep their text.
 * @param excerpt - quote text with blockquote markers already removed.
 * @returns the excerpt text and annotation, or null when no marker is present.
 */
export function parseQuoteAnnotation(excerpt: string): { text: string; annotation: QuoteAnnotation } | null {
  const lines = excerpt.replace(/\r\n?/gu, '\n').split('\n')
  const match = ANNOTATION_LINE.exec(lines.at(-1) ?? '')
  if (match === null || lines.length < 2 || lines.at(-2) !== '') return null
  const text = lines.slice(0, -2).join('\n')
  if (text.trim() === '') return null
  const comment = (match[2] ?? '').trim()
  return { text, annotation: { seq: Number(match[1]), ...(comment === '' ? {} : { comment }) } }
}
