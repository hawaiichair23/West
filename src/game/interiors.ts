import { state } from './state'
import { crateFootprint } from '../world/crateController'
import type { WorldStructureType } from '../world/structures'

export const BASE_VIEW_W = 1920
export const BASE_VIEW_H = 1080
export const BASE_ROOM_W = 1320
export const BASE_ROOM_H = 720
export const INTERIOR_SCALE = 2
export const INTERIOR_SPEED_BONUS = 100

export const INTERIOR_DECOR_SCALE_MULT = INTERIOR_SCALE
export const INTERIOR_CONTAINER_SCALE_MULT = 2
export const INTERIOR_PICKUP_RADIUS = 18
export const INTERIOR_PICKUP_ATTRACT_RADIUS = 40
export const INTERIOR_PLAYER_SCALE = 2 * INTERIOR_SCALE
export const INTERIOR_MANACLE_ICON_DY = -32
export const INTERIOR_MANACLE_ICON_SCALE = 2

const ROOM_MARGIN = 100
const PEW_SCALE = 3
const PEW_W = 64 * PEW_SCALE
const PEW_H = 22 * PEW_SCALE
const PEW_ROWS = 8
const PEW_FIRST_ROW = 2
const PEW_AISLE_FRAC = 0.35
const PEW_EDGE_PAD = 60

interface InteriorGeometry {
  roomWidth: number
  roomHeight: number
  wallThickness: number
  pews: boolean
}

const DEFAULT_GEOMETRY: InteriorGeometry = { roomWidth: 0.65, roomHeight: 0.7, wallThickness: 60, pews: false }

const INTERIOR_GEOMETRY: Partial<Record<WorldStructureType, Partial<InteriorGeometry>>> = {
  church: { roomWidth: 0.45, roomHeight: 1.6, pews: true },
  church_bell: { roomWidth: 0.6, roomHeight: 1.4 },
  church_bell_back: { roomWidth: 0.6, roomHeight: 1.4 },
  sheriff_office: { roomWidth: 0.55, roomHeight: 0.9 },
}

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
  w: number
  h: number
  cx: number
  cy: number
}

export interface Box {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface InteriorLayout {
  key: string
  worldW: number
  worldH: number
  wallThickness: number
  room: Rect
  floor: Rect
  pews: { x: number; y: number }[]
  pewScale: number
  solids: Box[]
  decorScaleMult: number
  toWorld(x: number, y: number): { x: number; y: number }
  toStored(x: number, y: number): { x: number; y: number }
  collidesAt(x: number, y: number): boolean
}

export function interiorKey(type: WorldStructureType, structureIndex: number): string {
  return `${type}:${structureIndex}`
}

export function interiorStructureIndex(key: string): number {
  return Number(key.slice(key.lastIndexOf(':') + 1))
}

function rect(left: number, top: number, w: number, h: number): Rect {
  return { left, top, right: left + w, bottom: top + h, w, h, cx: left + w / 2, cy: top + h / 2 }
}

function buildLayout(key: string, type: WorldStructureType): InteriorLayout {
  const geom = { ...DEFAULT_GEOMETRY, ...INTERIOR_GEOMETRY[type] }
  const roomW = Math.round(BASE_ROOM_W * geom.roomWidth)
  const roomH = Math.round(BASE_ROOM_H * geom.roomHeight)
  const room = rect(ROOM_MARGIN, ROOM_MARGIN, roomW, roomH)
  const wallT = geom.wallThickness
  const floor = rect(room.left + wallT, room.top + wallT, roomW - wallT * 2, roomH - wallT * 2)

  const pews: { x: number; y: number }[] = []
  if (geom.pews) {
    const aisleGap = PEW_W * PEW_AISLE_FRAC
    const spacingY = (floor.h - PEW_EDGE_PAD * 2) / PEW_ROWS
    const startY = floor.top + PEW_EDGE_PAD + spacingY / 2
    for (let i = PEW_FIRST_ROW; i < PEW_ROWS; i++) {
      const y = startY + i * spacingY
      pews.push({ x: floor.cx - aisleGap / 2 - PEW_W / 2, y }, { x: floor.cx + aisleGap / 2 + PEW_W / 2, y })
    }
  }
  const solids = pews.map(p => ({ minX: p.x - PEW_W / 2, maxX: p.x + PEW_W / 2, minY: p.y - PEW_H / 2, maxY: p.y + PEW_H / 2 }))

  return {
    key,
    worldW: roomW + ROOM_MARGIN * 2,
    worldH: roomH + ROOM_MARGIN * 2,
    wallThickness: wallT,
    room,
    floor,
    pews,
    pewScale: PEW_SCALE,
    solids,
    decorScaleMult: INTERIOR_DECOR_SCALE_MULT,
    toWorld: (x, y) => ({ x: floor.left + floor.w * x, y: floor.top + floor.h * y }),
    toStored: (x, y) => ({ x: (x - floor.left) / floor.w, y: (y - floor.top) / floor.h }),
    collidesAt: (x, y) => {
      if (x < floor.left || x > floor.right || y < floor.top || y > floor.bottom) return true
      for (const o of solids) if (x >= o.minX && x <= o.maxX && y >= o.minY && y <= o.maxY) return true
      for (const c of state.placedCrates.values()) {
        if (c.interior !== key) continue
        const { w, h } = crateFootprint(c.item, INTERIOR_CONTAINER_SCALE_MULT)
        if (x > c.x - w / 2 && x < c.x + w / 2 && y > c.y - h / 2 && y < c.y + h / 2) return true
      }
      return false
    },
  }
}

const layouts = new Map<string, InteriorLayout>()

export function interiorLayout(key: string): InteriorLayout | null {
  const index = Number(key.slice(key.lastIndexOf(':') + 1))
  const s = state.worldStructures[index]
  if (!s) return null
  const type = s.interior ?? s.type
  if (interiorKey(type, index) !== key) return null
  let layout = layouts.get(key)
  if (!layout) {
    layout = buildLayout(key, type)
    layouts.set(key, layout)
  }
  return layout
}
