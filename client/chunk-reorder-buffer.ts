// Pure in-order drain helper — no browser APIs, fully testable in Node.js.
//
// Manages sequence-numbered slot filling and in-order drain for TTS chunk
// scheduling.  StreamingPlayer assigns each arriving chunk a sequence
// number before the concurrent decodeAudioData call, then deposits the
// decoded result here.  deposit() returns everything that can now be
// drained in arrival order, so _scheduleBuffer is always called in the
// original order regardless of which decode resolved first.

export interface DrainedItem<T> {
  seq: number
  item: T
}

export class ChunkReorderBuffer<T> {
  private nextSlot = 0
  private nextDrain = 0
  private slots: Map<number, T> = new Map()

  /** Allocate the next sequence number. Call on chunk arrival BEFORE decode. */
  alloc(): number {
    return this.nextSlot++
  }

  /**
   * Deposit a decoded result for `seq`.
   * Returns all items that can now be drained in arrival order.
   * May return 0 items (earlier seqs still pending) or many (they were
   * already waiting).
   */
  deposit(seq: number, item: T): DrainedItem<T>[] {
    this.slots.set(seq, item)
    const out: DrainedItem<T>[] = []
    while (this.slots.has(this.nextDrain)) {
      out.push({ seq: this.nextDrain, item: this.slots.get(this.nextDrain)! })
      this.slots.delete(this.nextDrain)
      this.nextDrain++
    }
    return out
  }

  /** Reset to initial state. Call from StreamingPlayer.resetForNextTurn(). */
  reset(): void {
    this.nextSlot = 0
    this.nextDrain = 0
    this.slots.clear()
  }

  /** Number of slots allocated but not yet drained (for diagnostics). */
  get pendingCount(): number {
    return this.slots.size
  }
}
