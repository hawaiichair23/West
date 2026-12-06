import { state, DEPOT_SLOT_COUNT, type BuiltType, type PlotState } from '../game/state'
import { sharedState, type EntityId } from '../game/sharedState'
import { ITEMS, type ItemDef } from '../items/types'
import { TOOL_RANGE } from '../game/ItemActionController'

import { worldRoll } from '../game/rng'
import { worldObstacles } from '../game/worldQuery'
import { PLOT_SIZE, PLOT_SPACING } from './plotConstants'
import { inSafeZoneId } from './safeZones'
import { removePipesForPlot } from './pipes'
import { spawnDrop, IDENTITY_SPACE } from './droppedItems'
import type { PlayerState } from '../game/playerState'

const PLOT_SPILL_SPREAD = 48

export function pushPlotState(x: number, y: number, preBuilt?: BuiltType): PlotState {
  const plot: PlotState = {
    id: sharedState.allocateId(),
    x,
    y,
    built: preBuilt ?? 'empty',
    ownerPeerId: null,
    level: 1,
    lastTickAt: 0,
    lastItemTickAt: 0,
    output: null,
    depotContents: preBuilt === 'depot'
      ? Array.from({ length: DEPOT_SLOT_COUNT }, () => null)
      : undefined,
  }
  state.plots.set(plot.id, plot)
  return plot
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m
}

export function deedCells(centerX: number, centerY: number, cols: number, rows: number): { x: number; y: number }[] {
  const first = state.plots.values().next().value
  const px = first ? mod(first.x, PLOT_SPACING) : 0
  const py = first ? mod(first.y, PLOT_SPACING) : 0
  const startX = Math.round((centerX - (cols - 1) * PLOT_SPACING / 2 - px) / PLOT_SPACING) * PLOT_SPACING + px
  const startY = Math.round((centerY - (rows - 1) * PLOT_SPACING / 2 - py) / PLOT_SPACING) * PLOT_SPACING + py
  const cells: { x: number; y: number }[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) cells.push({ x: startX + c * PLOT_SPACING, y: startY + r * PLOT_SPACING })
  }
  return cells
}

function deedCellBlocked(x: number, y: number): boolean {
  for (const p of state.plots.values()) {
    if (Math.abs(x - p.x) < PLOT_SIZE && Math.abs(y - p.y) < PLOT_SIZE) return true
  }
  for (const s of state.worldStructures) {
    if (Math.abs(x - s.x) < PLOT_SIZE && Math.abs(y - s.y) < PLOT_SIZE) return true
  }
  const obstacles = worldObstacles()
  if (!obstacles) return true
  const half = PLOT_SIZE / 2
  for (const o of obstacles) {
    if (x + half > o.x && x - half < o.x + o.w && y + half > o.y && y - half < o.y + o.h) return true
  }
  return false
}

export function deedInRegion(def: ItemDef, x: number, y: number): boolean {
  return !def.regionId || inSafeZoneId(def.regionId, x, y)
}

export function deedPlaceable(def: ItemDef, x: number, y: number): boolean {
  if (def.deedCols == null || def.deedRows == null) return false
  if (!deedInRegion(def, x, y)) return false
  return deedCells(x, y, def.deedCols, def.deedRows).every(c => !deedCellBlocked(c.x, c.y))
}

export function placeDeed(player: PlayerState, x: number, y: number): boolean {
  const slot = player.selectedInventorySlot
  const held = player.inventory[slot]
  if (!held) return false
  const def = ITEMS[held.type]
  if (def.deedCols == null || def.deedRows == null) return false
  if (!player.canReach(x, y, TOOL_RANGE)) return false
  if (!deedPlaceable(def, x, y)) return false
  for (const cell of deedCells(x, y, def.deedCols, def.deedRows)) pushPlotState(cell.x, cell.y)
  held.count -= 1
  if (held.count <= 0) player.inventory[slot] = null
  return true
}

export function findDestroyablePlot(x: number, y: number): EntityId | null {
  for (const plot of state.plots.values()) {
    if (plot.built === 'empty' || plot.built === 'depot') continue
    if (Math.abs(x - plot.x) < PLOT_SIZE / 2 && Math.abs(y - plot.y) < PLOT_SIZE / 2) return plot.id
  }
  return null
}

export function destroyPlot(player: PlayerState, x: number, y: number, now: number): boolean {
  if (!player.canReach(x, y, TOOL_RANGE)) return false
  const plotId = findDestroyablePlot(x, y)
  if (plotId === null) return false
  const plot = state.plots.get(plotId)
  if (!plot) return false
  const spill = state.clearPlot(plotId)
  removePipesForPlot(plotId)
  for (const stack of spill) {
    const landX = plot.x + (worldRoll() - 0.5) * PLOT_SPILL_SPREAD
    const landY = plot.y + (worldRoll() - 0.5) * PLOT_SPILL_SPREAD
    spawnDrop(state.droppedItems, IDENTITY_SPACE, landX, landY, stack, plot.x, 0)
  }
  player.lastSwingAt = now
  return true
}
