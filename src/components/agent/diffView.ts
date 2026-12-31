/** What the diff sidebar shows: everything that changed, or only what the run of a message did. */
export interface DiffView {
  messageId?: string
  /** The file to open. */
  file?: string
}
