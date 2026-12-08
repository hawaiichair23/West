import { state } from '../game/state'
import { Terrain } from '../game/sharedState'
import { PEBBLES } from '../sprites/data'

const PATH_SPEED_MULT = 1.3
const PATH_CELL = 32

interface PathPebble { x: number; y: number; halfW: number; halfH: number }

const pathCells = new Map<string, PathPebble[]>()

const cellKey = (cx: number, cy: number): string => `${cx},${cy}`

export function clearPaths(): void {
  pathCells.clear()
}

export function registerPathPoints(points: readonly { x: number; y: number; scale: number }[]): void {
  for (const p of points) {
    const pebble: PathPebble = { x: p.x, y: p.y, halfW: PEBBLES[0].length * p.scale / 2, halfH: PEBBLES.length * p.scale / 2 }
    const key = cellKey(Math.floor(p.x / PATH_CELL), Math.floor(p.y / PATH_CELL))
    const list = pathCells.get(key)
    if (list) list.push(pebble)
    else pathCells.set(key, [pebble])
  }
}

function onPebble(x: number, y: number): boolean {
  const cx = Math.floor(x / PATH_CELL)
  const cy = Math.floor(y / PATH_CELL)
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const list = pathCells.get(cellKey(cx + dx, cy + dy))
      if (!list) continue
      for (const p of list) {
        if (Math.abs(p.x - x) <= p.halfW && Math.abs(p.y - y) <= p.halfH) return true
      }
    }
  }
  return false
}

export function onPath(x: number, y: number): boolean {
  return state.terrainAt(x, y) === Terrain.PathDirt || onPebble(x, y)
}

export function pathSpeedMultiplier(x: number, y: number): number {
  return onPath(x, y) ? PATH_SPEED_MULT : 1
}
