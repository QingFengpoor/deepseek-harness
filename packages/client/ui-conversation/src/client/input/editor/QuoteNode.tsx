/** Atomic composer quote node and whole-node removal command. */

import { useState } from 'react'
import type { JSX } from 'react'
import { createPortal } from 'react-dom'
import { QuotePreview } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { formatAnnotatedQuoteText, formatQuoteText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { QuoteSummary } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread,
} from 'lexical'
import { $getNodeByKey, createCommand, DecoratorNode } from 'lexical'
import type { DraftQuoteAnnotation } from '../../contract/draft-editor.ts'
import css from './QuoteNode.module.css'

/** Localized non-persisted labels applied by the owning input shell. */
export interface QuoteNodeLabels {
  readonly remove: string
  /** Accessible name of the annotation editor trigger. */
  readonly annotate?: string
  /** Placeholder of the comment input. */
  readonly commentPlaceholder?: string
  readonly save?: string
  readonly cancel?: string
  /** Accessible name of the reveal-source action. */
  readonly locate?: string
}

const EMPTY_LABELS: QuoteNodeLabels = { remove: '' }

/** JSON form used only by Lexical's editor-state APIs, not browser persistence. */
export type SerializedQuoteNode = Spread<{
  text: string
  summary?: QuoteSummary
  annotation?: DraftQuoteAnnotation
}, SerializedLexicalNode>

/** Remove one quote occurrence by its Lexical identity. */
export const REMOVE_QUOTE_COMMAND = createCommand<NodeKey>('REMOVE_QUOTE_COMMAND')

/** Scroll the quoted message's chat anchor into view when it is still rendered. */
function revealSource(host: HTMLElement | null, source: string): void {
  const root = host?.closest('[data-conversation-scroll]') ?? host?.ownerDocument ?? null
  const target = root?.querySelector(`[data-chat-anchor-key="${CSS.escape(source)}"]`)
  target?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

/** Pure React face of one quote node. */
export function QuoteNodeView({ editor, nodeKey, text, summary, annotation, labels }: {
  readonly editor: LexicalEditor
  readonly nodeKey: NodeKey
  readonly text: string
  readonly summary?: QuoteSummary | undefined
  readonly annotation?: DraftQuoteAnnotation | undefined
  readonly labels: QuoteNodeLabels
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(null)
  const host = (): HTMLElement | null => editor.getElementByKey(nodeKey)
  const openEditor = (): void => {
    if (annotation === undefined) return
    const rect = host()?.getBoundingClientRect()
    setDraft(annotation.comment ?? '')
    setAnchor(rect === undefined ? null : { left: rect.left, top: rect.bottom + 6 })
    setEditing(true)
  }
  const save = (): void => {
    const comment = draft.trim()
    editor.update(() => {
      const node = $getNodeByKey(nodeKey)
      if (!$isQuoteNode(node)) return
      const latest = node.getQuoteAnnotation()
      if (latest === undefined) return
      const next: DraftQuoteAnnotation = comment === ''
        ? { seq: latest.seq, ...(latest.source === undefined ? {} : { source: latest.source }) }
        : { ...latest, comment }
      node.setAnnotation(next)
    })
    setEditing(false)
  }
  const chip = (
    <span className={css.annotation} data-quote-seq={annotation?.seq}>
      {annotation !== undefined && <span className={css.seq} aria-hidden>{annotation.seq}</span>}
      <QuotePreview
        text={text}
        summary={summary}
        removal={{
          label: labels.remove,
          onRemove: () => { editor.dispatchCommand(REMOVE_QUOTE_COMMAND, nodeKey) },
        }}
      />
      {annotation?.comment !== undefined && annotation.comment !== ''
        && <span className={css.comment}>{annotation.comment}</span>}
    </span>
  )
  if (annotation === undefined) return chip
  return (
    <>
      <span
        role="button"
        tabIndex={-1}
        aria-label={labels.annotate}
        onClick={openEditor}
        onKeyDown={(event) => { if (event.key === 'Enter') openEditor() }}
      >{chip}</span>
      {editing && anchor !== null && createPortal(
        <div
          className={css.editor}
          style={{ position: 'fixed', left: anchor.left, top: anchor.top, zIndex: 1000 }}
          onPointerDown={(event) => { event.stopPropagation() }}
        >
          <input
            autoFocus
            value={draft}
            placeholder={labels.commentPlaceholder}
            onChange={(event) => { setDraft(event.target.value) }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') save()
              if (event.key === 'Escape') setEditing(false)
            }}
          />
          <button type="button" onClick={save}>{labels.save}</button>
          <button type="button" onClick={() => { setEditing(false) }}>{labels.cancel}</button>
          {annotation.source !== undefined && annotation.source !== ''
            && <button type="button" onClick={() => { revealSource(host(), annotation.source ?? ''); setEditing(false) }}>
              {labels.locate}
            </button>}
        </div>,
        document.body,
      )}
    </>
  )
}

/** One selected transcript range represented as an atomic inline decorator. */
export class QuoteNode extends DecoratorNode<JSX.Element> {
  __text: string
  __summary: QuoteSummary | undefined
  __annotation: DraftQuoteAnnotation | undefined
  __labels: QuoteNodeLabels

  /** Lexical node registry type tag. */
  static override getType(): string {
    return 'quote'
  }

  /** @param node - node to clone. @returns a copy carrying the same NodeKey. */
  static override clone(node: QuoteNode): QuoteNode {
    return new QuoteNode(
      node.__text,
      node.__labels,
      node.__summary,
      node.__annotation,
      node.__key,
    )
  }

  /** @param json - serialized editor node. @returns a fresh node with default runtime labels. */
  static override importJSON(json: SerializedQuoteNode): QuoteNode {
    return new QuoteNode(json.text, EMPTY_LABELS, json.summary, json.annotation)
  }

  /**
   * @param text - selected text.
   * @param labels - runtime-only localized labels.
   * @param summary - readable display shown instead of the text.
   * @param annotation - numbered annotation with optional comment and source.
   * @param key - Lexical clone-path key; absent for fresh nodes.
   */
  constructor(
    text: string,
    labels: QuoteNodeLabels = EMPTY_LABELS,
    summary?: QuoteSummary,
    annotation?: DraftQuoteAnnotation,
    key?: NodeKey,
  ) {
    super(key)
    this.__text = text
    this.__summary = summary
    this.__annotation = annotation
    this.__labels = labels
  }

  /** Serialize the quote data without its runtime presentation state. */
  override exportJSON(): SerializedQuoteNode {
    return {
      ...super.exportJSON(),
      type: 'quote',
      version: 1,
      text: this.__text,
      ...(this.__summary === undefined ? {} : { summary: this.__summary }),
      ...(this.__annotation === undefined ? {} : { annotation: this.__annotation }),
    }
  }

  /** Mount one non-editable inline host. */
  override createDOM(_config: EditorConfig): HTMLElement {
    const element = document.createElement('span')
    element.setAttribute('data-composer-quote', '')
    element.setAttribute('contenteditable', 'false')
    return element
  }

  /** Updates reuse the existing host element. */
  override updateDOM(): boolean {
    return false
  }

  /** Quotes flow with draft text and wrap at their own text boundary. */
  override isInline(): boolean {
    return true
  }

  /** Arrow movement crosses the quote without entering a NodeSelection. */
  override isKeyboardSelectable(): boolean {
    return false
  }

  /** Clipboard text is the exact model-visible Markdown blockquote. */
  override getTextContent(): string {
    const annotation = this.__annotation
    return annotation === undefined
      ? formatQuoteText(this.__text)
      : formatAnnotatedQuoteText(this.__text, annotation)
  }

  /** Selected visible quote text. */
  getQuoteText(): string {
    return this.getLatest().__text
  }

  /** Readable display the inserting owner supplied, if any. */
  getQuoteSummary(): QuoteSummary | undefined {
    return this.getLatest().__summary
  }

  /** Numbered annotation of this quote, if it was inserted as one. */
  getQuoteAnnotation(): DraftQuoteAnnotation | undefined {
    return this.getLatest().__annotation
  }

  /** Replace the annotation after comment editing. */
  setAnnotation(annotation: DraftQuoteAnnotation | undefined): void {
    this.getWritable().__annotation = annotation
  }

  /** Update the localized remove label without changing persisted quote data. */
  setLabels(labels: QuoteNodeLabels): void {
    if (this.getLatest().__labels.remove !== labels.remove) this.getWritable().__labels = labels
  }

  /** Render the quote body and its independent close control. */
  override decorate(editor: LexicalEditor): JSX.Element {
    return (
      <QuoteNodeView
        editor={editor}
        nodeKey={this.__key}
        text={this.__text}
        summary={this.__summary}
        annotation={this.__annotation}
        labels={this.__labels}
      />
    )
  }
}

/**
 * @param text - selected quote text.
 * @param labels - runtime labels.
 * @param summary - readable display shown instead of the text.
 * @param annotation - numbered annotation with optional comment and source.
 * @returns a fresh node.
 */
export function $createQuoteNode(
  text: string,
  labels: QuoteNodeLabels,
  summary?: QuoteSummary,
  annotation?: DraftQuoteAnnotation,
): QuoteNode {
  return new QuoteNode(text, labels, summary, annotation)
}

/** @param node - possible Lexical node. @returns whether it is a QuoteNode. */
export function $isQuoteNode(node: LexicalNode | null | undefined): node is QuoteNode {
  return node instanceof QuoteNode
}
