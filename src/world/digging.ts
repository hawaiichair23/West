import { state } from '../game/state'
import { sharedState, type PendingDig } from '../game/sharedState'
import { ITEMS, type ItemType } from '../items/types'
import { TOOL_RANGE } from '../game/ItemActionController'
import { SEED_SALT, positionSeed } from '../game/rng'
import { makeRng, type BuriedGem, type BuriedItem, type BuriedKey, type BuriedLockbox } from './gen'
import { fillLockbox } from '../items/lootTables'
import { PLOT_SIZE } from './plotConstants'
import { findSaplingNear, removePlantedTree } from './trees'
import { spawnDrop, takeDropNear, IDENTITY_SPACE } from './droppedItems'
import { placeCrate } from './crateController'
import { getPlayer, type PeerId, type PlayerState } from '../game/playerState'

export const DIG_OFFSET_X = 0
export const DIG_OFFSET_Y = 18
export const DEFAULT_DIG_SPRITE = 'shovel_dig'
const DIG_MIN_SPACING = 12
const DIG_REVEAL_RADIUS = 36
const DIG_DURATION_MS = 3000
const DIG_BASE_POWER = 1
const DIRT_HIT_RADIUS = 28
const STRUCTURE_DIG_CLEARANCE = 32

export type { PendingDig }

type BuriedSet = { buried: BuriedItem[]; buriedGems: BuriedGem[]; buriedLockboxes: BuriedLockbox[]; buriedKeys: BuriedKey[] }

const coins: BuriedItem[] = []
const gems: BuriedGem[] = []
const lockboxes: BuriedLockbox[] = []
const keys: BuriedKey[] = []

const unearthedKey = (kind: string, x: number, y: number): string => `${kind}:${x},${y}`
const notUnearthed = (kind: string) => (p: { x: number; y: number }) => !sharedState.unearthed.has(unearthedKey(kind, p.x, p.y))

export function clearBuried(): void {
  coins.length = 0
  gems.length = 0
  lockboxes.length = 0
  keys.length = 0
}

export function addBuried(set: BuriedSet): void {
  coins.push(...set.buried.filter(notUnearthed('coin')))
  gems.push(...set.buriedGems.filter(notUnearthed('gem')))
  lockboxes.push(...set.buriedLockboxes.filter(notUnearthed('lockbox')))
  keys.push(...set.buriedKeys.filter(notUnearthed('key')))
}

export function findDirtSpot(clickX: number, clickY: number): { index: number; x: number; y: number } | null {
  const x = clickX + DIG_OFFSET_X
  const y = clickY + DIG_OFFSET_Y
  const radiusSq = DIRT_HIT_RADIUS * DIRT_HIT_RADIUS
  for (let i = state.dugSpots.length - 1; i >= 0; i--) {
    const d = state.dugSpots[i]
    const dx = x - d.x
    const dy = y - d.y
    if (dx * dx + dy * dy < radiusSq) return { index: i, x: d.x, y: d.y }
  }
  return null
}

export function startDig(peerId: PeerId, player: PlayerState, clickX: number, clickY: number, now: number): boolean {
  if (sharedState.pendingDigs.some(d => d.peerId === peerId)) return false
  if (!player.canReach(clickX, clickY, TOOL_RANGE)) return false
  const held = player.inventory[player.selectedInventorySlot]
  const def = held ? ITEMS[held.type] : undefined
  if (!held || !def?.digging) return false
  const x = clickX + DIG_OFFSET_X
  const y = clickY + DIG_OFFSET_Y
  const spacingSq = DIG_MIN_SPACING * DIG_MIN_SPACING

  const sapling = findSaplingNear(x, y, spacingSq)
  if (sapling) {
    removePlantedTree(sapling)
    state.dugSpots.push({ x: sapling.x, y: sapling.y })
    spawnDrop(state.droppedItems, IDENTITY_SPACE, sapling.x, sapling.y, { type: 'cottonwood_sapling', count: 1 }, undefined, 0)
    return true
  }

  for (let i = state.dugSpots.length - 1; i >= 0; i--) {
    const d = state.dugSpots[i]
    const dx = x - d.x
    const dy = y - d.y
    if (dx * dx + dy * dy >= spacingSq) continue
    state.dugSpots.splice(i, 1)
    const buried = takeDropNear(state.droppedItems, IDENTITY_SPACE, d.x, d.y, DIRT_HIT_RADIUS)
    if (buried) state.buriedStacks.push({ x: d.x, y: d.y, stack: buried })
    return true
  }

  for (const plot of state.plots.values()) {
    if (Math.abs(x - plot.x) < PLOT_SIZE / 2 && Math.abs(y - plot.y) < PLOT_SIZE / 2) return false
  }
  for (const s of state.worldStructures) {
    if (Math.abs(x - s.x) < STRUCTURE_DIG_CLEARANCE && Math.abs(y - s.y) < STRUCTURE_DIG_CLEARANCE) return false
  }

  const power = def.digging ?? DIG_BASE_POWER
  sharedState.pendingDigs.push({ peerId, x, y, tool: held.type, finishAt: now + DIG_DURATION_MS / power })
  return true
}

export function stepDigs(now: number): void {
  for (let i = sharedState.pendingDigs.length - 1; i >= 0; i--) {
    const dig = sharedState.pendingDigs[i]
    if (now < dig.finishAt) continue
    sharedState.pendingDigs.splice(i, 1)
    state.dugSpots.push({ x: dig.x, y: dig.y })
    reveal(dig.x, dig.y)
  }
}

function takeNearest<T extends { x: number; y: number }>(list: T[], x: number, y: number): T | null {
  const revSq = DIG_REVEAL_RADIUS * DIG_REVEAL_RADIUS
  for (let i = list.length - 1; i >= 0; i--) {
    const dx = list[i].x - x
    const dy = list[i].y - y
    if (dx * dx + dy * dy > revSq) continue
    return list.splice(i, 1)[0]
  }
  return null
}

function reveal(x: number, y: number) {
  const coin = takeNearest(coins, x, y)
  if (coin) {
    sharedState.unearthed.add(unearthedKey('coin', coin.x, coin.y))
    state.revealedItems.push({ x, y, reward: coin.reward })
    return
  }
  const stack = takeNearest(state.buriedStacks, x, y)
  if (stack) {
    spawnDrop(state.droppedItems, IDENTITY_SPACE, x, y, stack.stack, undefined, 0)
    return
  }
  const gem = takeNearest(gems, x, y)
  if (gem) {
    sharedState.unearthed.add(unearthedKey('gem', gem.x, gem.y))
    spawnDrop(state.droppedItems, IDENTITY_SPACE, x, y, { type: gem.type as ItemType, count: 1 }, undefined, 0)
    return
  }
  const lockbox = takeNearest(lockboxes, x, y)
  if (lockbox) {
    sharedState.unearthed.add(unearthedKey('lockbox', lockbox.x, lockbox.y))
    const rng = makeRng(positionSeed(SEED_SALT.buriedLockbox, lockbox.x, lockbox.y))
    placeCrate(x, y, lockbox.lockboxType, fillLockbox(lockbox.lockboxType, lockbox.tools, lockbox.side, rng), false, undefined)
    return
  }
  const key = takeNearest(keys, x, y)
  if (key) {
    sharedState.unearthed.add(unearthedKey('key', key.x, key.y))
    spawnDrop(state.droppedItems, IDENTITY_SPACE, x, y, { type: key.keyType as ItemType, count: 1 }, undefined, 0)
  }
}

const COIN_PICKUP_RADIUS = 18

export interface CoinPickup {
  peerId: PeerId
  x: number
  y: number
  reward: number
}

export function collectCoins(collectors: { peerId: PeerId; x: number; y: number }[]): CoinPickup[] {
  const picked: CoinPickup[] = []
  const pickSq = COIN_PICKUP_RADIUS * COIN_PICKUP_RADIUS
  for (let i = state.revealedItems.length - 1; i >= 0; i--) {
    const coin = state.revealedItems[i]
    const collector = collectors.find(c => (coin.x - c.x) ** 2 + (coin.y - c.y) ** 2 <= pickSq)
    if (!collector) continue
    const player = getPlayer(collector.peerId)
    if (!player) continue
    state.revealedItems.splice(i, 1)
    player.addGold(coin.reward)
    picked.push({ peerId: collector.peerId, x: coin.x, y: coin.y, reward: coin.reward })
  }
  return picked
}
