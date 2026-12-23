/** Stable error the learning Remote encodes onto the wire unchanged. */
export class LearningError extends Error {
  /** @param code - stable refusal code, `learning/<reason>`. */
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'LearningError'
  }
}
