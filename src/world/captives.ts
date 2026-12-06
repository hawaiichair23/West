import { state } from '../game/state'
import { sharedState, type EntityId } from '../game/sharedState'
import { TOOL_RANGE } from '../game/ItemActionController'
import { worldRoll } from '../game/rng'
import { createBandit, generateBanditLoot, getBanditBodyAABB, MANACLED_INTERACT_RANGE, type Bandit } from './bandit'
import type { CarriedBandit, PlayerState } from '../game/playerState'

export const BANDIT_HIT_MARGIN = 14
const CARRY_DROP_DY = 16

export function banditHitAt(ba: Bandit, x: number, y: number): boolean {
  const b = getBanditBodyAABB(ba)
  return x >= b.x - BANDIT_HIT_MARGIN && x <= b.x + b.w + BANDIT_HIT_MARGIN
    && y >= b.y - BANDIT_HIT_MARGIN && y <= b.y + b.h + BANDIT_HIT_MARGIN
}

export function banditAt(x: number, y: number, interiorKey: string | undefined, eligible: (ba: Bandit) => boolean): Bandit | null {
  for (const ba of state.bandits.values()) {
    if (ba.interiorKey === interiorKey && eligible(ba) && banditHitAt(ba, x, y)) return ba
  }
  return null
}

export function placeCaptive(cb: CarriedBandit, x: number, y: number, interiorKey: string | undefined): Bandit {
  const ba = createBandit(sharedState.allocateId(), x, y, cb.name, cb.bounty, interiorKey)
  ba.manacled = true
  ba.contents = cb.contents
  ba.active = false
  state.bandits.set(ba.id, ba)
  return ba
}

export function captiveInReach(player: PlayerState, id: EntityId): Bandit | null {
  const ba = state.bandits.get(id)
  if (!ba || !ba.manacled || ba.dying) return null
  return player.canReach(ba.x, ba.y, MANACLED_INTERACT_RANGE, ba.interiorKey) ? ba : null
}

export function manacleBandit(player: PlayerState, x: number, y: number): boolean {
  const slot = player.selectedInventorySlot
  const held = player.inventory[slot]
  if (!held || held.type !== 'manacles') return false
  const interiorKey = player.interior?.key
  if (!player.canReach(x, y, TOOL_RANGE, interiorKey)) return false
  const ba = banditAt(x, y, interiorKey, b => !b.dying && !b.manacled)
  if (!ba) return false
  ba.manacled = true
  if (!ba.contents) ba.contents = generateBanditLoot(worldRoll)
  held.count -= 1
  if (held.count <= 0) player.inventory[slot] = null
  return true
}

export function unmanacleBandit(player: PlayerState, id: EntityId): boolean {
  const ba = captiveInReach(player, id)
  if (!ba) return false
  ba.manacled = false
  player.inventoryAddAnywhere({ type: 'manacles', count: 1 })
  return true
}

export function pickUpBandit(player: PlayerState, id: EntityId): boolean {
  if (player.carriedBandit) return false
  const ba = captiveInReach(player, id)
  if (!ba) return false
  player.carriedBandit = { name: ba.name, bounty: ba.bounty, contents: ba.contents ?? [] }
  state.bandits.delete(id)
  return true
}

export function putDownBandit(player: PlayerState): boolean {
  const carried = player.carriedBandit
  if (!carried) return false
  const here = player.interior
  if (!here && !player.playerInWorld) return false
  const x = here ? here.x : player.playerX
  const y = (here ? here.y : player.playerY) + CARRY_DROP_DY
  placeCaptive(carried, x, y, here?.key)
  player.carriedBandit = null
  return true
}
