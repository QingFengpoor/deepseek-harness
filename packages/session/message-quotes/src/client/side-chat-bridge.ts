/**
 * Optional side-chat integration shared across plugin boundaries without an
 * import dependency: the side-chat plugin sets the availability flag and
 * listens for the open request; this package only reads the flag and emits.
 */

/** Detail of one side-chat open request. */
export interface SideChatRequestDetail {
  /** Session the selection was made in; the side chat forks from it. */
  readonly sessionId: string
  /** Selected transcript text staged into the side chat draft. */
  readonly text: string
}

/** Window event carrying a {@link SideChatRequestDetail}. */
export const SIDE_CHAT_OPEN_EVENT = 'dsh-side-chat:open'

/** Window flag the side-chat plugin sets while it can serve open requests. */
export const SIDE_CHAT_AVAILABLE_FLAG = '__dshSideChatAvailable'

interface SideChatWindow extends Window {
  __dshSideChatAvailable?: boolean
}

/**
 * @returns whether a side-chat plugin currently serves open requests.
 */
export function sideChatAvailable(): boolean {
  return (window as SideChatWindow).__dshSideChatAvailable === true
}

/**
 * Ask the side-chat plugin to open a side chat with the selection staged.
 * @param detail - source session and selected text.
 */
export function requestSideChat(detail: SideChatRequestDetail): void {
  window.dispatchEvent(new CustomEvent<SideChatRequestDetail>(SIDE_CHAT_OPEN_EVENT, { detail }))
}
