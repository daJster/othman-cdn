/** Counting semaphore for async work. */
export class Semaphore {
  private limit: number
  private active = 0
  private waiting: Array<() => void> = []

  constructor(limit: number) {
    this.limit = Math.max(1, limit)
  }

  async acquire(): Promise<void> {
    if (this.active < this.limit) {
      this.active++
      return
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve))
    this.active++
  }

  release(): void {
    this.active--
    const next = this.waiting.shift()
    if (next) next()
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire()
    try {
      return await fn()
    } finally {
      this.release()
    }
  }
}

/**
 * Pulls items from a queue with `size` workers. `shouldStop` is checked before
 * every task so a stop request ends the run after the in-flight tasks finish.
 */
export async function runPool<T>(
  items: T[],
  size: number,
  run: (item: T, index: number) => Promise<void>,
  shouldStop: () => boolean,
  onTick: (done: number, total: number) => void
): Promise<void> {
  const total = items.length
  let cursor = 0
  let done = 0
  const workers = Array.from({ length: Math.max(1, Math.min(size, total)) }, async () => {
    while (!shouldStop()) {
      const index = cursor++
      if (index >= total) return
      await run(items[index], index)
      done++
      onTick(done, total)
    }
  })
  await Promise.all(workers)
}
