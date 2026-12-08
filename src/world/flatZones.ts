import { worldSpawn } from '../game/sharedState'
import { PLOT_COLS, PLOT_ROWS, PLOT_SIZE, PLOT_SPACING } from './plotConstants'

export interface Rect { minX: number; minY: number; maxX: number; maxY: number }

export const FORT_RECT: Rect = { minX: -52196, minY: 1444, maxX: -51284, maxY: 2060 }
export const FORT_MARGIN = 100

export const FORT_NO_BUILD: Rect = {
  minX: FORT_RECT.minX - FORT_MARGIN, minY: FORT_RECT.minY - FORT_MARGIN,
  maxX: FORT_RECT.maxX + FORT_MARGIN, maxY: FORT_RECT.maxY + FORT_MARGIN,
}

export const STOCKYARDS_RECT: Rect = { minX: -53900, minY: 2720, maxX: -52340, maxY: 4178 }
export const STOCKYARDS_FLAT_MARGIN = 800

const STOCKYARDS_FLAT: Rect = {
  minX: STOCKYARDS_RECT.minX - STOCKYARDS_FLAT_MARGIN, minY: STOCKYARDS_RECT.minY - STOCKYARDS_FLAT_MARGIN,
  maxX: STOCKYARDS_RECT.maxX + STOCKYARDS_FLAT_MARGIN, maxY: STOCKYARDS_RECT.maxY + STOCKYARDS_FLAT_MARGIN,
}

export function spawnGridRect(): Rect {
  const { x: cx, y: cy } = worldSpawn()
  const halfW = (PLOT_COLS - 1) * PLOT_SPACING / 2
  const halfH = (PLOT_ROWS - 1) * PLOT_SPACING / 2
  const halfPlot = PLOT_SIZE / 2
  return {
    minX: cx - halfW - PLOT_SPACING - halfPlot,
    minY: cy - halfH - halfPlot,
    maxX: cx + halfW + halfPlot,
    maxY: cy + halfH + PLOT_SPACING + halfPlot,
  }
}

export function flatZones(): Rect[] {
  return [spawnGridRect(), FORT_NO_BUILD, STOCKYARDS_FLAT]
}

export function distanceOutside(x: number, y: number, r: Rect): number {
  const dx = Math.max(r.minX - x, 0, x - r.maxX)
  const dy = Math.max(r.minY - y, 0, y - r.maxY)
  return Math.hypot(dx, dy)
}
