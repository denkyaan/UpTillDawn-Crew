/** Dashboard reads settle independently until their shared deadline. An
 * unresponsive transport cannot retain the page or start queued work after
 * abort. Only observations confirmed before the deadline are returned.
 */
export async function boundedQueryObservations<const T extends readonly PromiseLike<unknown>[]>(
  queries: T,
  limit: number,
  signal: AbortSignal,
): Promise<{ [K in keyof T]: Awaited<T[K]> | undefined }> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("Query concurrency limit must be a positive integer")
  }
  const results: unknown[] = Array.from({length: queries.length})
  type Observations = { [K in keyof T]: Awaited<T[K]> | undefined }
  if (signal.aborted || queries.length === 0) return results as Observations
  let next = 0
  let stop!: () => void
  const stopped = new Promise<void>(resolve => { stop = resolve })
  signal.addEventListener("abort", stop, {once:true})
  try {
    const workers = Promise.all(Array.from({length: Math.min(limit, queries.length)}, async () => {
      while (!signal.aborted && next < queries.length) {
        const index = next++
        try {
          const value = await queries[index]
          if (!signal.aborted) results[index] = value
        } catch {
          // A single rejected source remains unknown; its siblings can finish.
        }
      }
    }))
    await Promise.race([workers, stopped])
    return results as Observations
  } finally {
    signal.removeEventListener("abort", stop)
  }
}
