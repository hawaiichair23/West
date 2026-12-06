import { state, Terrain } from '../game/state'
import { sharedState } from '../game/sharedState'
import { TOOL_RANGE } from '../game/ItemActionController'

import { spawnDrop, IDENTITY_SPACE } from './droppedItems'
import type { PlayerState } from '../game/playerState'

export type FloorItem = 'plank' | 'flagstone' | 'sandstone'

const FLOOR_VALUES: Record<FloorItem, number> = { plank: 1, flagstone: 2, sandstone: 3 }

export function isFloorItem(type: string): type is FloorItem {
  return type in FLOOR_VALUES
}

function floorItemFor(value: number): FloorItem | null {
  for (const item of Object.keys(FLOOR_VALUES) as FloorItem[]) {
    if (FLOOR_VALUES[item] === value) return item
  }
  return null
}

export function hasFloorAt(x: number, y: number): boolean {
  const cell = sharedState.woodCellCenter(x, y)
  return state.woodAt(cell.x, cell.y) > 0
}

export function placeFloor(player: PlayerState, clickX: number, clickY: number): boolean {
  const slot = player.selectedInventorySlot
  const held = player.inventory[slot]
  if (!held || !isFloorItem(held.type)) return false
  if (!player.canReach(clickX, clickY, TOOL_RANGE)) return false
  const { x, y } = sharedState.woodCellCenter(clickX, clickY)
  if (state.terrainAt(x, y) === Terrain.Water) return false
  if (state.woodAt(x, y)) return false
  state.setWoodAt(x, y, FLOOR_VALUES[held.type])
  held.count -= 1
  if (held.count <= 0) player.inventory[slot] = null
  return true
}

export function pickUpFloor(player: PlayerState, clickX: number, clickY: number, now: number): boolean {
  if (!player.canReach(clickX, clickY, TOOL_RANGE)) return false
  const { x, y } = sharedState.woodCellCenter(clickX, clickY)
  const item = floorItemFor(state.woodAt(x, y))
  if (!item) return false
  state.setWoodAt(x, y, 0)
  spawnDrop(state.droppedItems, IDENTITY_SPACE, x, y, { type: item, count: 1 }, undefined, 0)
  player.lastSwingAt = now
  return true
}
