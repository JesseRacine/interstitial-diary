/**
 * For tests only. Web Locks belong to one browser on one device, but in Node every "device" and every "closed tab" of a test
 * shares the same ones. This gives each its own: the real locks, under names nobody else has.
 */
let devices = 0
export function locksOfOneDevice(): LockManager {
  const real = navigatorLocks
  const mine = `device ${++devices} `
  return {
    request: (name: string, ...rest: unknown[]) => (real.request as (...a: unknown[]) => Promise<unknown>)(mine + name, ...rest),
    async query() {
      const own = (list: LockInfo[] = []) =>
        list.filter((l) => l.name?.startsWith(mine)).map((l) => ({ ...l, name: l.name!.slice(mine.length) }))
      const { held, pending } = await real.query()
      return { held: own(held), pending: own(pending) }
    },
  } as LockManager
}

const navigatorLocks = navigator.locks // taken before a test puts its own `navigator` in place
