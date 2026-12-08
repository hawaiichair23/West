import { state, Terrain } from '../game/state'
import { sharedState } from '../game/sharedState'
import { ITEMS } from '../items/types'
import { TOOL_RANGE } from '../game/ItemActionController'

import { spawnDrop, DROP_STAGGER_MS, IDENTITY_SPACE } from './droppedItems'
import type { PlayerState } from '../game/playerState'
import type { ItemStack } from '../items/types'
import { findDirtSpot } from './digging'

export type TreeStage = 'sapling' | 'mature' | 'stump' | 'dead'
export type TreeEntry = {
  x: number
  y: number
  kind: 'cottonwood'
  stage: TreeStage
  plantedAt?: number
}

const wildTrees: Map<string, TreeEntry> = new Map()

const keyOf = (x: number, y: number): string => `${x},${y}`

export function clearWildTrees(): void {
  wildTrees.clear()
}

export function addWildTree(x: number, y: number): TreeEntry {
  const tx = Math.floor(x)
  const ty = Math.floor(y)
  const key = keyOf(tx, ty)
  const stage: TreeStage = state.felledWorldTrees.has(key) ? 'stump'
    : state.terrainAt(tx, ty) === Terrain.Grass ? 'mature'
    : 'dead'
  const entry: TreeEntry = { x: tx, y: ty, kind: 'cottonwood', stage }
  wildTrees.set(key, entry)
  return entry
}

export function plantSapling(x: number, y: number, now: number): TreeEntry {
  const entry: TreeEntry = { x, y, kind: 'cottonwood', stage: 'sapling', plantedAt: now }
  state.plantedTrees.push(entry)
  return entry
}

export function removePlantedTree(entry: TreeEntry): void {
  const idx = state.plantedTrees.indexOf(entry)
  if (idx !== -1) state.plantedTrees.splice(idx, 1)
}

export function findSaplingNear(x: number, y: number, maxDistSq: number): TreeEntry | null {
  for (let i = state.plantedTrees.length - 1; i >= 0; i--) {
    const t = state.plantedTrees[i]
    if (t.stage !== 'sapling') continue
    const dx = x - t.x
    const dy = y - t.y
    if (dx * dx + dy * dy < maxDistSq) return t
  }
  return null
}

export function markTreeFelled(entry: TreeEntry): void {
  entry.stage = 'stump'
  const key = keyOf(entry.x, entry.y)
  if (wildTrees.get(key) === entry) state.felledWorldTrees.add(key)
}

export function promoteSaplingToMature(entry: TreeEntry): void {
  entry.stage = 'mature'
  entry.plantedAt = undefined
}

export function syncFelledWildTrees(): void {
  for (const key of state.felledWorldTrees) {
    const t = wildTrees.get(key)
    if (t && t.stage !== 'stump') t.stage = 'stump'
  }
}

export function* allTrees(): Generator<TreeEntry> {
  yield* state.plantedTrees
  yield* wildTrees.values()
}

export function* saplings(): Generator<TreeEntry> {
  for (const t of state.plantedTrees) {
    if (t.stage === 'sapling') yield t
  }
}

const CHOP_HITS_TO_FELL = 12
export const TREE_SLIDE_MS = 200
export const TREE_TIP_MS = 500
export const TREE_REST_MS = 1200
export const TREE_LOG_DX = 16
const TREE_LOG_DY = 13
const TREE_LOG_SPREAD: readonly [number, number][] = [[-27, -2], [-9, 1], [9, -1], [27, 2]]
const CHOP_HIT_DX = -6
const CHOP_HIT_DY = 14
const CHOP_HIT_RX = 18
const CHOP_HIT_RY = 26
const CHOP_LEVEL_SCALE = 0.5
const CHOP_DEFAULT_LEVEL = 1

export function treeFallDir(t: TreeEntry): number {
  return (Math.floor(t.x) + Math.floor(t.y)) & 1 ? 1 : -1
}

function isChoppable(t: TreeEntry): boolean {
  return t.stage === 'mature' || t.stage === 'dead'
}

export function findChoppableTree(x: number, y: number): TreeEntry | null {
  for (const t of allTrees()) {
    if (!isChoppable(t)) continue
    const dx = x - (t.x + CHOP_HIT_DX)
    const dy = y - (t.y + CHOP_HIT_DY)
    if ((dx * dx) / (CHOP_HIT_RX * CHOP_HIT_RX) + (dy * dy) / (CHOP_HIT_RY * CHOP_HIT_RY) <= 1) return t
  }
  return null
}

export function chopTree(player: PlayerState, x: number, y: number, now: number): boolean {
  if (!player.canReach(x, y, TOOL_RANGE)) return false
  const target = findChoppableTree(x, y)
  if (!target) return false
  const held = player.inventory[player.selectedInventorySlot]
  const def = held ? ITEMS[held.type] : undefined
  const level = (def?.chopping ?? CHOP_DEFAULT_LEVEL) * CHOP_LEVEL_SCALE
  hitTree(target, level)
  const cleave = def?.chopCleaveRadius
  if (cleave !== undefined) {
    for (const other of allTrees()) {
      if (other === target || !isChoppable(other)) continue
      const dx = other.x - target.x
      const dy = other.y - target.y
      const dist = Math.sqrt(dx * dx + dy * dy)
      if (dist > cleave) continue
      const amount = level * (1 - dist / cleave)
      if (amount > 0) hitTree(other, amount)
    }
  }
  player.lastSwingAt = now
  return true
}

function hitTree(t: TreeEntry, amount: number) {
  const key = keyOf(t.x, t.y)
  const hits = (sharedState.treeChopHits.get(key) ?? 0) + amount
  if (hits < CHOP_HITS_TO_FELL) {
    sharedState.treeChopHits.set(key, hits)
    return
  }
  sharedState.treeChopHits.delete(key)
  markTreeFelled(t)
  const dir = treeFallDir(t)
  const lx = t.x + dir * TREE_LOG_DX
  const ly = t.y + TREE_LOG_DY
  const fallMs = TREE_SLIDE_MS + TREE_TIP_MS
  TREE_LOG_SPREAD.forEach(([ox, oy], d) => {
    spawnDrop(state.droppedItems, IDENTITY_SPACE, lx + ox, ly + oy, { type: 'wood', count: 1 }, lx, fallMs + d * DROP_STAGGER_MS)
  })
}

const SAPLING_GROW_MS = 60000
const MIN_TIME_MULTIPLIER = 0.01

export function growSaplings(now: number, timeMultiplier: number): void {
  const growMs = SAPLING_GROW_MS / Math.max(MIN_TIME_MULTIPLIER, timeMultiplier)
  for (const t of saplings()) {
    if (t.plantedAt === undefined) continue
    if (state.terrainAt(t.x, t.y) !== Terrain.Grass) continue
    if (now - t.plantedAt >= growMs) promoteSaplingToMature(t)
  }
}

export function plantSaplingFromStack(player: PlayerState, stack: ItemStack, x: number, y: number, now: number): boolean {
  if (stack.type !== 'cottonwood_sapling' || stack.count <= 0) return false
  if (!player.canReach(x, y, TOOL_RANGE)) return false
  const spot = findDirtSpot(x, y)
  if (!spot) return false
  state.dugSpots.splice(spot.index, 1)
  plantSapling(spot.x, spot.y, now)
  stack.count -= 1
  return true
}

export function plantSaplingFromHand(player: PlayerState, x: number, y: number, now: number): boolean {
  const slot = player.selectedInventorySlot
  const held = player.inventory[slot]
  if (!held || !plantSaplingFromStack(player, held, x, y, now)) return false
  if (held.count <= 0) player.inventory[slot] = null
  return true
}
