/** A blocked preference store must not interrupt live navigation data. */
export function navigationSeenStorage(storage: () => Pick<Storage, "getItem" | "setItem">) {
  const local = new Map<string, string>()
  return {
    read(key: string) {
      // The session has a newer value if persisting it failed.
      const current = local.get(key)
      if (current !== undefined) return current
      try { return storage().getItem(key) }
      catch { return null }
    },
    write(key: string, value: string) {
      try {
        storage().setItem(key, value)
        local.delete(key)
      } catch {
        local.set(key, value)
      }
    },
  }
}
