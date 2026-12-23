import { createContext, useContext } from 'react'

/** The ids of the entries that have an old version (lib/versions.ts). App provides it, so each entry need not ask. */
export const OldVersionsContext = createContext<ReadonlySet<string>>(new Set())

export const useHasOldVersion = (id: string): boolean => useContext(OldVersionsContext).has(id)
