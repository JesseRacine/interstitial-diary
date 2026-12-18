/**
 * A guard that runs one async task at a time: a call made while the last task is still running does nothing and gives
 * undefined. Used by the entry box so a double Save (two Enters, a double tap) cannot add the same entry twice.
 */
export function oneAtATime() {
  let running = false
  return async <T>(task: () => Promise<T>): Promise<T | undefined> => {
    if (running) return undefined
    running = true
    try {
      return await task()
    } finally {
      running = false
    }
  }
}
