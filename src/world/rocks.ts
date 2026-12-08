import { state } from '../game/state'
import { sharedState } from '../game/sharedState'
import { ITEMS, type ItemType } from '../items/types'
import { TOOL_RANGE } from '../game/ItemActionController'

import { worldRoll } from '../game/rng'
import { pickWeighted } from './gen'
import { spawnDrop, DROP_STAGGER_MS, IDENTITY_SPACE } from './droppedItems'
import type { PlayerState } from '../game/playerState'

export const ROCK_TILE = 24

export type RockPiece = 'left' | 'right' | 'base' | 'top'
export type RockTile = { key: string; x: number; y: number; formKey: string; piece: RockPiece; blockedBy: string | null }
export type RockFormation = { key: string; x: number; y: number; tiles: RockTile[] }

const MINE_HIT_RADIUS = 24
const MINE_HITS_TO_DEPLETE = 12
const MINE_BASE_POWER = 1
const MINE_BASE_SWINGS = 22
const MINE_LEVEL_SCALE = 0.5
const ORE_DROPS_MIN = 2
const ORE_DROPS_RANGE = 3
const ORE_FLY_MIN = 4
const ORE_FLY_RANGE = 26
const ORE_ISOLATED_SPREAD = 60
const ORE_LAND_SPREAD_Y = 16
const ORE_ROLL_TABLE: { type: ItemType; weight: number }[] = [
  { type: 'stone',  weight: 64 },
  { type: 'coal',   weight: 10 },
  { type: 'iron',   weight: 8 },
  { type: 'copper', weight: 4 },
  { type: 'silver', weight: 3 },
  { type: 'gold',   weight: 2 },
]

const formations: Map<string, RockFormation> = new Map()
const tiles: Map<string, RockTile> = new Map()

const keyOf = (x: number, y: number): string => `${x},${y}`

export function* allRockTiles(): Generator<RockTile> {
  yield* tiles.values()
}

export function clearRocks(): void {
  formations.clear()
  tiles.clear()
}

export function addRockFormation(x: number, y: number): RockFormation {
  const formKey = keyOf(x, y)
  const midX = x + ROCK_TILE
  const make = (tx: number, ty: number, piece: RockPiece, blockedBy: string | null = null): RockTile =>
    ({ key: keyOf(tx, ty), x: tx, y: ty, formKey, piece, blockedBy })
  const formation: RockFormation = {
    key: formKey,
    x,
    y,
    tiles: [
      make(x, y, 'left'),
      make(x + ROCK_TILE * 2, y, 'right'),
      make(midX, y, 'base', keyOf(midX, y - ROCK_TILE)),
      make(midX, y - ROCK_TILE, 'top'),
    ],
  }
  formations.set(formKey, formation)
  for (const t of formation.tiles) tiles.set(t.key, t)
  return formation
}

export function rockFormation(formKey: string): RockFormation | undefined {
  return formations.get(formKey)
}

export function rockTile(key: string): RockTile | undefined {
  return tiles.get(key)
}

export function isTileStanding(key: string): boolean {
  return tiles.has(key) && !sharedState.minedRockTiles.has(key)
}

export function nearestStandingRock(fromX: number, fromY: number): RockTile | null {
  let best: RockTile | null = null
  let bestSq = Infinity
  for (const t of tiles.values()) {
    if (!isTileStanding(t.key)) continue
    const dx = t.x - fromX
    const dy = t.y - fromY
    const sq = dx * dx + dy * dy
    if (sq < bestSq) { best = t; bestSq = sq }
  }
  return best
}

export function findMineTarget(x: number, y: number): RockTile | null {
  let best: RockTile | null = null
  let bestSq = MINE_HIT_RADIUS * MINE_HIT_RADIUS
  for (const t of tiles.values()) {
    if (!isTileStanding(t.key)) continue
    const dx = x - t.x
    const dy = y - t.y
    const dSq = dx * dx + dy * dy
    if (dSq <= bestSq) {
      bestSq = dSq
      best = t
    }
  }
  if (best && best.blockedBy !== null && isTileStanding(best.blockedBy)) return tiles.get(best.blockedBy) ?? best
  return best
}

export function mineRock(player: PlayerState, x: number, y: number, now: number): boolean {
  if (!player.canReach(x, y, TOOL_RANGE)) return false
  const target = findMineTarget(x, y)
  if (!target) return false
  const held = player.inventory[player.selectedInventorySlot]
  const def = held ? ITEMS[held.type] : undefined
  const power = def?.mining ?? MINE_BASE_POWER
  const level = power === MINE_BASE_POWER ? MINE_HITS_TO_DEPLETE / MINE_BASE_SWINGS : power * MINE_LEVEL_SCALE
  hitTile(target, level)
  const cleave = def?.mineCleaveRadius
  if (cleave !== undefined) {
    const seen = new Set<string>([target.formKey])
    for (const other of tiles.values()) {
      if (seen.has(other.formKey) || !isTileStanding(other.key)) continue
      const dx = other.x - target.x
      const dy = other.y - target.y
      const dist = Math.sqrt(dx * dx + dy * dy)
      if (dist > cleave) continue
      seen.add(other.formKey)
      const amount = level * (1 - dist / cleave)
      if (amount <= 0) continue
      for (const t of formations.get(other.formKey)?.tiles ?? []) {
        if (isTileStanding(t.key)) hitTile(t, amount)
      }
    }
  }
  player.lastSwingAt = now
  return true
}

function hitTile(t: RockTile, amount: number) {
  const hits = (sharedState.rockMineHits.get(t.key) ?? 0) + amount
  if (hits < MINE_HITS_TO_DEPLETE) {
    sharedState.rockMineHits.set(t.key, hits)
    return
  }
  sharedState.rockMineHits.delete(t.key)
  sharedState.minedRockTiles.add(t.key)
  dropOre(t)
}

function dropOre(t: RockTile) {
  const f = formations.get(t.formKey)
  if (!f) return
  const centerX = f.x + ROCK_TILE
  const dir = t.x < centerX - 1 ? -1 : t.x > centerX + 1 ? 1 : 0
  const leftStands = isTileStanding(keyOf(f.x, f.y))
  const centerStands = isTileStanding(keyOf(centerX, f.y)) || isTileStanding(keyOf(centerX, f.y - ROCK_TILE))
  const rightStands = isTileStanding(keyOf(f.x + ROCK_TILE * 2, f.y))
  let isolated: boolean
  let centerBias = 0
  if (dir !== 0) {
    isolated = !centerStands
  } else {
    isolated = !leftStands && !rightStands
    if (!isolated) {
      if (!leftStands && rightStands) centerBias = -1
      else if (!rightStands && leftStands) centerBias = 1
    }
  }
  const count = ORE_DROPS_MIN + Math.floor(worldRoll() * ORE_DROPS_RANGE)
  for (let d = 0; d < count; d++) {
    const fly = isolated
      ? 0
      : dir !== 0
        ? dir
        : centerBias !== 0
          ? centerBias
          : (worldRoll() < 0.5 ? -1 : 1)
    const dist = ORE_FLY_MIN + worldRoll() * ORE_FLY_RANGE
    const landX = isolated
      ? t.x + (worldRoll() - 0.5) * ORE_ISOLATED_SPREAD
      : t.x + fly * dist
    const landY = f.y + (worldRoll() - 0.5) * ORE_LAND_SPREAD_Y
    const type = pickWeighted(ORE_ROLL_TABLE, worldRoll()).type
    spawnDrop(state.droppedItems, IDENTITY_SPACE, landX, landY, { type, count: 1 }, t.x, d * DROP_STAGGER_MS)
  }
}
