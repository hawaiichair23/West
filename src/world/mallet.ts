import { Terrain } from '../game/state'

export const MALLET_MODES = [
  { terrain: Terrain.PathDirt, terrainKey: 'PathDirt', name: 'Path' },
  { terrain: Terrain.TilledDirt, terrainKey: 'TilledDirt', name: 'Tilled Dirt' },
  { terrain: Terrain.Water, terrainKey: 'Water', name: 'River' },
] as const

export const MALLET_CYCLE_KEY = 'Q'
export const MALLET_WIDTH_KEY = 'F'

export function malletModeName(terrain: number): string {
  return MALLET_MODES.find(m => m.terrain === terrain)?.name ?? ''
}
export const RIVER_WIDTH_MIN = 3
export const RIVER_WIDTH_MAX = 10
export const RIVER_WIDTH_DEFAULT = 5

export function nextRiverWidth(width: number): number {
  return width >= RIVER_WIDTH_MAX ? RIVER_WIDTH_MIN : width + 1
}
