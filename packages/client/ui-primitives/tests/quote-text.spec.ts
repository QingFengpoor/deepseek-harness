/** Shared Markdown blockquote formatting. */
import { describe, expect, it } from 'vitest'
import { formatAnnotatedQuoteText, formatQuoteText, parseQuoteAnnotation } from '../src/client/markdown/quote-text.ts'

describe('blockquote formatting', () => {
  it('normalizes selected text and prefixes every line', () => {
    expect(formatQuoteText('first\r\n> nested\rthird')).toBe('> first\n> > nested\n> third')
  })
})

describe('annotated blockquotes', () => {
  it('appends one numbered marker line inside the blockquote', () => {
    expect(formatAnnotatedQuoteText('first\nsecond', { seq: 2, comment: 'check scope' }))
      .toBe('> first\n> second\n>\n> 【批注 2】 check scope')
    expect(formatAnnotatedQuoteText('only', { seq: 1 })).toBe('> only\n>\n> 【批注 1】')
  })

  it('round-trips text, ordinal and comment', () => {
    const encoded = formatAnnotatedQuoteText('第一行\n第二行', { seq: 7, comment: '说明' })
    const excerpt = encoded.split('\n').map(line => line.replace(/^> ?/u, '')).join('\n')
    expect(parseQuoteAnnotation(excerpt)).toEqual({
      text: '第一行\n第二行',
      annotation: { seq: 7, comment: '说明' },
    })
  })

  it('keeps multi-line excerpts and trailing blank lines intact', () => {
    const encoded = formatAnnotatedQuoteText('a\n\nb\n', { seq: 3 })
    const excerpt = encoded.split('\n').map(line => line.replace(/^> ?/u, '')).join('\n')
    expect(parseQuoteAnnotation(excerpt)).toEqual({ text: 'a\n\nb\n', annotation: { seq: 3 } })
  })

  it('leaves ordinary and coincidental quotes alone', () => {
    expect(parseQuoteAnnotation('plain excerpt')).toBeNull()
    expect(parseQuoteAnnotation('line\n【批注 1】no separator')).toBeNull()
    expect(parseQuoteAnnotation('\n【批注 1】blank excerpt')).toBeNull()
    expect(parseQuoteAnnotation('body\n\n【批注 0】out of range')).toBeNull()
  })
})
