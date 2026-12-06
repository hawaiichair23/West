import { state, WOOD_TILE } from '../game/state'
import { PLAYER_HALF, sharedState } from '../game/sharedState'
import { getPlayers, type PlayerState } from '../game/playerState'
import { TOOL_RANGE } from '../game/ItemActionController'

import { worldObstacles, boxesOverlap, type WorldBox } from '../game/worldQuery'
import { getHonseBodyAABB } from './honse'
import { spawnDrop, IDENTITY_SPACE } from './droppedItems'
import { TROUGH_FILL_LEVELS, TROUGH_PER_TILE_CAP, computeTroughFillLevel, getTroughGroup, type TroughKind } from './troughs'

export const TROUGH_SOUTH_TRIM = 8
const SEAM_DY = 4
const SIDE_SEAM_H = 8
const END_SEAM_W = 20
const CORNER_SEAM_W = 24
const CORNER_SEAM_H = 16

export interface TroughSeam {
  cx: number
  cy: number
  w: number
  h: number
}

export function isTroughKind(type: string): type is TroughKind {
  return type === 'water' || type === 'hay'
}

export function troughObstacleBox(x: number, y: number): WorldBox & { originX: number; originY: number } {
  const T = WOOD_TILE
  return { x: x - T / 2, y: y - T / 2, w: T, h: T - TROUGH_SOUTH_TRIM, kind: 'trough', originX: x, originY: y }
}

export function troughSeams(x: number, y: number, has: (x: number, y: number) => boolean): TroughSeam[] {
  const T = WOOD_TILE
  const out: TroughSeam[] = []
  if (has(x - T, y)) out.push({ cx: x - T / 2, cy: y - SEAM_DY, w: T, h: SIDE_SEAM_H })
  if (has(x + T, y)) out.push({ cx: x + T / 2, cy: y - SEAM_DY, w: T, h: SIDE_SEAM_H })
  if (has(x, y - T)) out.push({ cx: x, cy: y - T / 2 - SEAM_DY, w: END_SEAM_W, h: T })
  if (has(x, y + T)) out.push({ cx: x, cy: y + T / 2 - SEAM_DY, w: END_SEAM_W, h: T })
  if (has(x, y - T) && has(x - T, y) && has(x - T, y - T)) out.push({ cx: x - T / 2, cy: y - T / 2 - SEAM_DY, w: CORNER_SEAM_W, h: CORNER_SEAM_H })
  if (has(x, y - T) && has(x + T, y) && has(x + T, y - T)) out.push({ cx: x + T / 2, cy: y - T / 2 - SEAM_DY, w: CORNER_SEAM_W, h: CORNER_SEAM_H })
  if (has(x, y + T) && has(x - T, y) && has(x - T, y + T)) out.push({ cx: x - T / 2, cy: y + T / 2 - SEAM_DY, w: CORNER_SEAM_W, h: CORNER_SEAM_H })
  if (has(x, y + T) && has(x + T, y) && has(x + T, y + T)) out.push({ cx: x + T / 2, cy: y + T / 2 - SEAM_DY, w: CORNER_SEAM_W, h: CORNER_SEAM_H })
  return out
}

export function hasTroughAt(x: number, y: number, kind?: TroughKind): boolean {
  return state.placedTroughs.some(t => t.x === x && t.y === y && (kind === undefined || t.kind === kind))
}

export function findTroughIndex(x: number, y: number): number {
  const cell = sharedState.woodCellCenter(x, y)
  return state.placedTroughs.findIndex(t => t.x === cell.x && t.y === cell.y)
}

export function settleTroughLevels(): void {
  const settled = new Set<string>()
  for (const t of state.placedTroughs) {
    const key = `${t.x},${t.y}|${t.kind}`
    if (settled.has(key)) continue
    const group = getTroughGroup(state.placedTroughs, t.x, t.y, t.kind, WOOD_TILE)
    const level = computeTroughFillLevel(group)
    for (const g of group) {
      if (level < g.displayLevel) g.displayLevel = level
      settled.add(`${g.x},${g.y}|${g.kind}`)
    }
  }
}

export function placeTrough(player: PlayerState, clickX: number, clickY: number): boolean {
  const slot = player.selectedInventorySlot
  const held = player.inventory[slot]
  if (!held || !isTroughKind(held.type)) return false
  if (!player.canReach(clickX, clickY, TOOL_RANGE)) return false
  const kind = held.type
  const { x, y } = sharedState.woodCellCenter(clickX, clickY)
  if (hasTroughAt(x, y)) return false
  const obstacles = worldObstacles()
  if (!obstacles) return false
  const box = troughObstacleBox(x, y)
  for (const o of obstacles) {
    if (o.kind === 'trough') continue
    if (boxesOverlap(box, o)) return false
  }
  for (const h of state.honses.values()) {
    if (boxesOverlap(box, getHonseBodyAABB(h))) return false
  }
  for (const p of getPlayers().values()) {
    if (!p.playerInWorld) continue
    if (boxesOverlap(box, { x: p.playerX - PLAYER_HALF, y: p.playerY - PLAYER_HALF, w: PLAYER_HALF * 2, h: PLAYER_HALF * 2 })) return false
  }
  state.placedTroughs.push({ x, y, kind, fill: TROUGH_PER_TILE_CAP[kind], displayLevel: TROUGH_FILL_LEVELS })
  settleTroughLevels()
  held.count -= 1
  if (held.count <= 0) player.inventory[slot] = null
  return true
}

export function destroyTrough(player: PlayerState, clickX: number, clickY: number, now: number): boolean {
  if (!player.canReach(clickX, clickY, TOOL_RANGE)) return false
  const i = findTroughIndex(clickX, clickY)
  if (i < 0) return false
  const tile = state.placedTroughs[i]
  const wasFull = tile.displayLevel >= TROUGH_FILL_LEVELS
  state.placedTroughs.splice(i, 1)
  settleTroughLevels()
  if (wasFull) spawnDrop(state.droppedItems, IDENTITY_SPACE, tile.x, tile.y, { type: tile.kind, count: 1 }, undefined, 0)
  player.lastSwingAt = now
  return true
}

export function nearestFilledTrough(kind: TroughKind, x: number, y: number): { x: number; y: number } | null {
  let nearest: { x: number; y: number } | null = null
  let bestDistSq = Infinity
  for (const t of state.placedTroughs) {
    if (t.kind !== kind || t.fill <= 0) continue
    const dx = t.x - x
    const dy = t.y - y
    const dSq = dx * dx + dy * dy
    if (dSq < bestDistSq) {
      bestDistSq = dSq
      nearest = { x: t.x, y: t.y }
    }
  }
  return nearest
}

export function drainTroughGroup(kind: TroughKind, x: number, y: number, max: number): number {
  const group = getTroughGroup(state.placedTroughs, x, y, kind, WOOD_TILE)
  let drained = 0
  for (const g of group) {
    if (drained >= max) break
    if (g.fill > 0) {
      g.fill = 0
      drained += 1
    }
  }
  if (drained > 0) settleTroughLevels()
  return drained
}

export function cycleTroughFill(x: number, y: number): boolean {
  const i = findTroughIndex(x, y)
  if (i < 0) return false
  const t = state.placedTroughs[i]
  const group = getTroughGroup(state.placedTroughs, t.x, t.y, t.kind, WOOD_TILE)
  const currentLevel = computeTroughFillLevel(group)
  const targetLevel = currentLevel === 0 ? TROUGH_FILL_LEVELS : currentLevel - 1
  const targetFillCount = Math.round((targetLevel * group.length) / TROUGH_FILL_LEVELS)
  for (let g = 0; g < group.length; g++) group[g].fill = g < targetFillCount ? 1 : 0
  settleTroughLevels()
  return true
}
