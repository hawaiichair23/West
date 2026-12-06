import { cloneStack, getStackValue } from '../items/types'
import { consumeCraft, previewCraft } from '../items/recipes'
import { state } from './state'
import type { EntityId } from './sharedState'
import { openPlot } from './slots'
import { interiorKey } from './interiors'
import type { OpenBuilding, PlayerState } from './playerState'

export function enterBuilding(player: PlayerState, building: OpenBuilding): boolean {
  if (building.kind === 'plot' && !state.plots.has(building.plotId)) return false
  if (building.kind === 'well' && !state.worldWells[building.index]) return false
  if (building.kind === 'store' && state.worldStructures[building.index]?.type !== 'general_store') return false
  player.openBuilding = building
  return true
}

export function leaveBuilding(player: PlayerState): boolean {
  const open = player.openBuilding
  if (!open) return false
  player.openBuilding = null
  if (open.kind !== 'store') return true
  const slots = player.getGeneralStoreSlots(open.index)
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]
    if (!s) continue
    player.inventoryAddAnywhere(s)
    if (s.count <= 0) slots[i] = null
  }
  return true
}

export function craftAll(player: PlayerState, plotId: EntityId): boolean {
  const plot = openPlot(player, plotId)
  if (!plot || plot.built !== 'workshop') return false
  let made = false
  if (plot.craftOutput) {
    const out = cloneStack(plot.craftOutput)
    const added = player.inventoryAddAnywhere(out)
    if (added > 0) {
      plot.craftOutput.count -= added
      if (plot.craftOutput.count <= 0) plot.craftOutput = null
      made = true
    }
  }
  for (let preview = previewCraft(plot); preview && player.roomFor(preview) >= preview.count; preview = previewCraft(plot)) {
    const crafted = consumeCraft(plot, player)
    if (!crafted) break
    player.inventoryAddAnywhere(crafted)
    made = true
  }
  return made
}

export function toggleAutoCraft(player: PlayerState, plotId: EntityId, now: number): boolean {
  const plot = openPlot(player, plotId)
  if (!plot || plot.built !== 'workshop') return false
  plot.autoCraft = !plot.autoCraft
  if (plot.autoCraft) plot.lastItemTickAt = now
  return true
}

export function sellAll(player: PlayerState, storeIndex: number): boolean {
  const open = player.openBuilding
  if (open?.kind !== 'store' || open.index !== storeIndex) return false
  const slots = player.getGeneralStoreSlots(storeIndex)
  let total = 0
  for (const s of slots) if (s) total += getStackValue(s)
  if (total <= 0) return false
  player.addGold(total)
  slots.fill(null)
  return true
}

export function workFieldCell(player: PlayerState, plotId: EntityId, index: number, now: number): boolean {
  const plot = openPlot(player, plotId)
  if (!plot || plot.built !== 'field') return false
  const cell = plot.fieldCells?.[index]
  const slot = player.selectedInventorySlot
  const stack = player.inventory[slot]
  if (!cell || !stack) return false
  if (player.isShovelSelected()) {
    if (cell.state === 'empty') return false
    const mature = cell.state === 'mature'
    if (player.inventoryAddAnywhere({ type: mature ? 'hemp' : 'hemp_seed', count: 1 }) <= 0) return false
    if (mature) player.hasHarvestedHemp = true
    cell.state = 'empty'
    cell.plantedAt = 0
    return true
  }
  if (stack.type !== 'hemp_seed' || cell.state !== 'empty') return false
  stack.count -= 1
  if (stack.count <= 0) player.inventory[slot] = null
  cell.state = 'planted'
  cell.plantedAt = now
  return true
}

export function acceptDeputy(player: PlayerState, structureIndex: number): boolean {
  if (player.deputized || state.worldStructures[structureIndex]?.type !== 'sheriff_office') return false
  if (player.interior?.key !== interiorKey('sheriff_office', structureIndex)) return false
  player.deputized = true
  player.inventoryAddAnywhere({ type: 'manacles', count: 1 })
  return true
}
