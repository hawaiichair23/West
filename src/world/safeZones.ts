import { state, WORLD_ORIGIN } from '../game/state'

export type SafeZoneId = 'las_salinas' | 'fort_worth'

export const GRASS_BAND_W = 8000

interface ZoneRect {
  x: number
  y: number
  w: number
  h: number
}

const SAFE_ZONES: Record<SafeZoneId, () => ZoneRect> = {
  las_salinas: () => ({ x: WORLD_ORIGIN.minX, y: WORLD_ORIGIN.minY, w: WORLD_ORIGIN.width, h: WORLD_ORIGIN.height }),
  fort_worth: () => ({ x: state.worldBounds.minX, y: state.worldBounds.minY, w: GRASS_BAND_W, h: state.worldBounds.height }),
}

const SAFE_ZONE_IDS = Object.keys(SAFE_ZONES) as SafeZoneId[]

export function inSafeZoneId(id: SafeZoneId, x: number, y: number): boolean {
  const z = SAFE_ZONES[id]()
  return x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h
}

export function safeZoneAt(x: number, y: number): SafeZoneId | null {
  return SAFE_ZONE_IDS.find(id => inSafeZoneId(id, x, y)) ?? null
}

export function inSafeZone(x: number, y: number): boolean {
  return safeZoneAt(x, y) !== null
}
