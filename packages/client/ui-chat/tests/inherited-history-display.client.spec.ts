/** Inherited-turn display filtering for seeded Sessions. */
import { describe, expect, it } from 'vitest'
import type { ChatConversationViewNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { TurnLocation } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { displayedChatNodes } from '../src/client/conversation-nodes/chat-snapshot-builder.ts'

function turn(index: number): TurnLocation {
  return {
    turn: index, start: undefined, end: undefined, status: 'closed', steps: [],
    data: { get: () => undefined, source: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }) },
  }
}

function turnNode(seq: number, turnIndex: number): ChatConversationViewNode {
  return {
    key: `user:${String(seq)}`,
    id: String(seq),
    target: 'chat',
    kind: 'user',
    anchorSeq: seq,
    location: { kind: 'turn', turn: turn(turnIndex) },
    visibility: 'visible',
    data: {
      kind: 'user',
      messageId: `message-${String(seq)}`,
      seq,
      time: seq,
      content: [{ type: 'text', text: `message ${String(seq)}` }],
      source: null,
    },
  }
}

function dividerNode(seq: number): ChatConversationViewNode {
  return {
    key: 'inherited-history',
    id: 'inherited-history',
    target: 'chat',
    kind: 'inherited-history',
    anchorSeq: seq,
    location: { kind: 'session' },
    visibility: 'visible',
    data: { kind: 'inherited-history' },
  }
}

const inherited = [turnNode(1, 1), turnNode(2, 1), turnNode(3, 2)]
const divider = dividerNode(4)
const own = [turnNode(5, 3), turnNode(6, 3)]
const nodes = [...inherited, divider, ...own]
const keys = (list: readonly ChatConversationViewNode[]): readonly string[] => list.map(node => node.key)

describe('inherited turn display', () => {
  it('keeps every row in the show mode', () => {
    expect(keys(displayedChatNodes(nodes, { mode: 'show', expanded: false }))).toEqual(keys(nodes))
  })

  it('folds the inherited turns behind the divider in the collapse mode', () => {
    expect(keys(displayedChatNodes(nodes, { mode: 'collapse', expanded: false })))
      .toEqual([divider.key, ...keys(own)])
  })

  it('drops the divider too in the hide mode', () => {
    expect(keys(displayedChatNodes(nodes, { mode: 'hide', expanded: false }))).toEqual(keys(own))
  })

  it('shows the inherited turns again while the row is expanded', () => {
    expect(keys(displayedChatNodes(nodes, { mode: 'collapse', expanded: true }))).toEqual(keys(nodes))
    expect(keys(displayedChatNodes(nodes, { mode: 'hide', expanded: true }))).toEqual(keys(nodes))
  })

  it('leaves a Session without an inherited marker untouched', () => {
    const plain = [...inherited, ...own]
    expect(keys(displayedChatNodes(plain, { mode: 'collapse', expanded: false }))).toEqual(keys(plain))
    expect(keys(displayedChatNodes(plain, { mode: 'hide', expanded: false }))).toEqual(keys(plain))
  })

  it('keeps a node anchored exactly at the marker', () => {
    const atMarker = turnNode(4, 2)
    const sample = [...inherited, divider, atMarker, ...own]
    expect(keys(displayedChatNodes(sample, { mode: 'collapse', expanded: false })))
      .toEqual([divider.key, atMarker.key, ...keys(own)])
  })
})
