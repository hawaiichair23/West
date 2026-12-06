import { state } from '../game/state'
import { interiorLayout } from '../game/interiors'
import { TOOL_RANGE } from '../game/ItemActionController'

import { spawnDrop, IDENTITY_SPACE, type SpaceMap } from './droppedItems'
import type { DroppedItem } from '../game/sharedState'
import type { PlayerState } from '../game/playerState'

export type DecorType = 'bush' | 'rock_small'

export const DECOR_SPRITES: Record<DecorType, string> = {
  bush: 'bush',
  rock_small: 'rock_small',
}

export interface PlacedDecor {
  type: DecorType
  x: number
  y: number
}

export function isDecorType(t: string): t is DecorType {
  return t in DECOR_SPRITES
}

export const DECOR_HIT_RADIUS = 20
export const OVERWORLD_DECOR_SCALE_MULT = 1

export function findDecorIndex(items: PlacedDecor[], x: number, y: number, radius: number, toWorld: SpaceMap): number {
  let best = -1
  let bestSq = radius * radius
  for (let i = 0; i < items.length; i++) {
    const p = toWorld(items[i].x, items[i].y)
    const dSq = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y)
    if (dSq <= bestSq) {
      best = i
      bestSq = dSq
    }
  }
  return best
}

interface DecorSpace {
  items: PlacedDecor[]
  drops: DroppedItem[]
  toWorld: SpaceMap
  toStored: SpaceMap
  scaleMult: number
  blocked: (x: number, y: number) => boolean
}

export function decorSpace(interior: string | undefined): DecorSpace | null {
  if (interior === undefined) {
    return { items: state.placedDecor, drops: state.droppedItems, toWorld: IDENTITY_SPACE, toStored: IDENTITY_SPACE, scaleMult: OVERWORLD_DECOR_SCALE_MULT, blocked: () => false }
  }
  const space = interiorLayout(interior)
  const items = state.interiorDecor[interior]
  const drops = state.walkableInteriors[interior]
  if (!space || !items || !drops) return null
  return { items, drops, toWorld: space.toWorld, toStored: space.toStored, scaleMult: space.decorScaleMult, blocked: space.collidesAt }
}

export function placeDecor(player: PlayerState, x: number, y: number): boolean {
  const slot = player.selectedInventorySlot
  const held = player.inventory[slot]
  if (!held || !isDecorType(held.type)) return false
  const interior = player.interior?.key
  if (!player.canReach(x, y, TOOL_RANGE, interior)) return false
  const space = decorSpace(interior)
  if (!space || space.blocked(x, y)) return false
  const stored = space.toStored(x, y)
  space.items.push({ type: held.type, x: stored.x, y: stored.y })
  held.count -= 1
  if (held.count <= 0) player.inventory[slot] = null
  return true
}

export function destroyDecor(player: PlayerState, x: number, y: number, now: number): boolean {
  const interior = player.interior?.key
  if (!player.canReach(x, y, TOOL_RANGE, interior)) return false
  const space = decorSpace(interior)
  if (!space) return false
  const i = findDecorIndex(space.items, x, y, DECOR_HIT_RADIUS * space.scaleMult, space.toWorld)
  if (i < 0) return false
  const [item] = space.items.splice(i, 1)
  const at = space.toWorld(item.x, item.y)
  spawnDrop(space.drops, space.toStored, at.x, at.y, { type: item.type, count: 1 }, undefined, 0)
  player.lastSwingAt = now
  return true
}
