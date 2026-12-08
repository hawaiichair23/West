const DEV_FLAGS_STORAGE_KEY = 'west:devFlags'

export interface DevFlags {
  storyEncounters: boolean
  elevationGrid: boolean
  godMode: boolean
}

const DEFAULT_DEV_FLAGS: DevFlags = {
  storyEncounters: true,
  elevationGrid: true,
  godMode: false,
}

function loadDevFlags(): DevFlags {
  if (!import.meta.env.DEV) return { ...DEFAULT_DEV_FLAGS }
  const raw = localStorage.getItem(DEV_FLAGS_STORAGE_KEY)
  if (!raw) return { ...DEFAULT_DEV_FLAGS }
  try {
    return { ...DEFAULT_DEV_FLAGS, ...(JSON.parse(raw) as Partial<DevFlags>) }
  } catch {
    return { ...DEFAULT_DEV_FLAGS }
  }
}

export const devFlags: DevFlags = loadDevFlags()

export function isDevFlagName(name: string): name is keyof DevFlags {
  return name in DEFAULT_DEV_FLAGS
}

export function setDevFlag(name: keyof DevFlags, value: boolean): boolean {
  if (!import.meta.env.DEV) return false
  devFlags[name] = value
  localStorage.setItem(DEV_FLAGS_STORAGE_KEY, JSON.stringify(devFlags))
  return true
}
