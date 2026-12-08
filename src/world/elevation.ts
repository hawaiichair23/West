import Phaser from 'phaser'
import { COLORS, mixColor } from '../colors'
import { SEED_SALT, seedFor } from '../game/rng'
import { layeredNoise, SMOOTH_CURVE } from './gen'
import { distanceOutside, flatZones } from './flatZones'
import { state, Terrain } from '../game/state'
import { HILL_HEIGHT_LEVELS, HILL_SIZE_TILES } from '../game/worldSettings'

const DIAMOND_W = 64
const DIAMOND_H = DIAMOND_W / 2
const GROUND_STEP = 32
const ELEV_LIFT_PX = DIAMOND_H * 3 / 4
const FLAT_BLEND_PX = 256
const CORNER_CACHE_MAX = 200000


const SLOPE_SPEED_PER_LEVEL = 0.175
const SLOPE_SPEED_MIN = 0.3
const SLOPE_SPEED_MAX = 1.8

const SHADOW_STEP = 0.08
const LIGHT_STEP = 0.1
const MAX_TONE = 3
const GRID_LINE_WIDTH = 1
const GRID_STRENGTH = 0.05

type Facing = 'e' | 'se' | 's' | 'sw' | 'w' | 'nw' | 'n' | 'ne'
const FACINGS_BY_OCTANT: readonly Facing[] = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne']
const FACE_TONES: Record<Facing, number> = {
  nw: 2,
  sw: 1,
  ne: -1,
  se: -2,
  n: -0.5,
  w: 1,
  e: -1,
  s: -1,
}

interface Corner {
  u: number
  v: number
  level: number
  sx: number
  sy: number
}

function hillHeight(): number {
  return HILL_HEIGHT_LEVELS[String(state.worldSettings.hillHeight)] ?? 0
}

function hillSize(): number {
  return HILL_SIZE_TILES[String(state.worldSettings.hillSize)] ?? HILL_SIZE_TILES.default
}

export function elevationEnabled(): boolean {
  return hillHeight() > 0
}

function flatMask(x: number, y: number): number {
  const d = Math.min(...flatZones().map(r => distanceOutside(x, y, r)))
  return Math.min(1, d / FLAT_BLEND_PX)
}

const cornerCache = new Map<string, number>()
let cornerCacheSignature = ''

export function cornerLevel(u: number, v: number): number {
  const signature = `${state.worldSeed}|${hillHeight()}|${hillSize()}`
  if (signature !== cornerCacheSignature || cornerCache.size >= CORNER_CACHE_MAX) {
    cornerCache.clear()
    cornerCacheSignature = signature
  }
  const key = `${u},${v}`
  const cached = cornerCache.get(key)
  if (cached !== undefined) return cached
  const mask = flatMask(screenX(u, v), screenY(u, v))
  const level = mask === 0 ? 0 : Math.round(layeredNoise(seedFor(SEED_SALT.elevation), u * GROUND_STEP, v * GROUND_STEP, hillSize() * GROUND_STEP, SMOOTH_CURVE) * hillHeight() * mask)
  cornerCache.set(key, level)
  return level
}

interface Slope { x: number; y: number }

const FLAT: Slope = { x: 0, y: 0 }

function liftedCorner(u: number, v: number): Corner {
  const level = cornerLevel(u, v)
  return { u, v, level, sx: screenX(u, v), sy: screenY(u, v) - level * ELEV_LIFT_PX }
}

function tileTriangles(top: Corner, right: Corner, left: Corner, bottom: Corner): [Corner, Corner, Corner][] {
  if (right.level === left.level && top.level !== bottom.level) return [[top, right, left], [right, bottom, left]]
  return [[top, right, bottom], [top, bottom, left]]
}

function planeSlope([a, b, c]: [Corner, Corner, Corner]): Slope {
  const ax = screenX(a.u, a.v), ay = screenY(a.u, a.v)
  const e1x = screenX(b.u, b.v) - ax, e1y = screenY(b.u, b.v) - ay
  const e2x = screenX(c.u, c.v) - ax, e2y = screenY(c.u, c.v) - ay
  const d1 = b.level - a.level
  const d2 = c.level - a.level
  const det = e1x * e2y - e1y * e2x
  if (det === 0) return FLAT
  return { x: (d1 * e2y - d2 * e1y) / det, y: (e1x * d2 - e2x * d1) / det }
}

interface GroundHit { tri: [Corner, Corner, Corner]; level: number }

function groundAt(x: number, y: number): GroundHit | null {
  if (!elevationEnabled()) return null
  const fu = latticeU(x, y)
  const fv = latticeV(x, y)
  const u = Math.floor(fu)
  const v = Math.floor(fv)
  const top = liftedCorner(u, v)
  const right = liftedCorner(u + 1, v)
  const left = liftedCorner(u, v + 1)
  const bottom = liftedCorner(u + 1, v + 1)
  for (const tri of tileTriangles(top, right, left, bottom)) {
    const [a, b, c] = tri
    const det = (b.v - c.v) * (a.u - c.u) + (c.u - b.u) * (a.v - c.v)
    if (det === 0) continue
    const wa = ((b.v - c.v) * (fu - c.u) + (c.u - b.u) * (fv - c.v)) / det
    const wb = ((c.v - a.v) * (fu - c.u) + (a.u - c.u) * (fv - c.v)) / det
    const wc = 1 - wa - wb
    if (wa < 0 || wb < 0 || wc < 0) continue
    return { tri, level: wa * a.level + wb * b.level + wc * c.level }
  }
  return null
}

export function slopeSpeedMultiplier(x: number, y: number, dirX: number, dirY: number): number {
  const hit = groundAt(x, y)
  const slope = hit ? planeSlope(hit.tri) : FLAT
  const climb = (slope.x * dirX + slope.y * dirY) * DIAMOND_W
  return Math.max(SLOPE_SPEED_MIN, Math.min(SLOPE_SPEED_MAX, 1 - climb * SLOPE_SPEED_PER_LEVEL))
}

export function tileRisesAbove(x: number, y: number, lift: number): boolean {
  if (!elevationEnabled()) return false
  const u = Math.floor(latticeU(x, y))
  const v = Math.floor(latticeV(x, y))
  const top = Math.max(cornerLevel(u, v), cornerLevel(u + 1, v), cornerLevel(u, v + 1), cornerLevel(u + 1, v + 1))
  return top * ELEV_LIFT_PX > lift
}

export function groundLiftAt(x: number, y: number): number {
  const hit = groundAt(x, y)
  return hit ? hit.level * ELEV_LIFT_PX : 0
}

export interface Lifted { x: number; y: number; lift: number }

export function slopeStep(m: Lifted, dx: number, dy: number): Lifted {
  const groundY = m.y + m.lift + dy
  const x = m.x + dx
  const lift = groundLiftAt(x, groundY)
  return { x, y: groundY - lift, lift }
}



function screenX(u: number, v: number): number {
  return (u - v) * DIAMOND_W / 2
}

function screenY(u: number, v: number): number {
  return (u + v) * DIAMOND_H / 2
}

function latticeU(x: number, y: number): number {
  return x / DIAMOND_W + y / DIAMOND_H
}

function latticeV(x: number, y: number): number {
  return y / DIAMOND_H - x / DIAMOND_W
}

function faceTone(a: Corner, b: Corner, c: Corner): number {
  const ux = b.u - a.u, uy = b.v - a.v, uz = b.level - a.level
  const vx = c.u - a.u, vy = c.v - a.v, vz = c.level - a.level
  let nu = uy * vz - uz * vy
  let nv = uz * vx - ux * vz
  const nz = ux * vy - uy * vx
  if (nz < 0) { nu = -nu; nv = -nv }
  if (nu === 0 && nv === 0) return 0
  const dirX = nu - nv
  const dirY = (nu + nv) / 2
  const octant = ((Math.round(Math.atan2(dirY, dirX) / (Math.PI / 4)) % 8) + 8) % 8
  return FACE_TONES[FACINGS_BY_OCTANT[octant]]
}



export interface FacetBrushes {
  shade: Phaser.GameObjects.Graphics
  light: Phaser.GameObjects.Graphics
}

export function paintFacets(
  brushes: FacetBrushes,
  rt: Phaser.GameObjects.RenderTexture,
  ox: number,
  oy: number,
  w: number,
  h: number,
  showGrid: boolean,
) {
  const xs = [ox, ox + w]
  const ys = [oy, oy + h + hillHeight() * ELEV_LIFT_PX]
  const us = xs.flatMap(x => ys.map(y => latticeU(x, y)))
  const vs = xs.flatMap(x => ys.map(y => latticeV(x, y)))
  const u0 = Math.floor(Math.min(...us)) - 1
  const u1 = Math.ceil(Math.max(...us)) + 1
  const v0 = Math.floor(Math.min(...vs)) - 1
  const v1 = Math.ceil(Math.max(...vs)) + 1
  const stride = u1 - u0 + 1
  const corners: Corner[] = []
  for (let v = v0; v <= v1; v++) {
    for (let u = u0; u <= u1; u++) {
      const level = cornerLevel(u, v)
      corners.push({ u, v, level, sx: screenX(u, v) - ox, sy: screenY(u, v) - level * ELEV_LIFT_PX - oy })
    }
  }
  const at = (u: number, v: number) => corners[(v - v0) * stride + (u - u0)]
  const { shade, light } = brushes
  const face = (a: Corner, b: Corner, c: Corner) => {
    const tone = Math.max(-MAX_TONE, Math.min(MAX_TONE, faceTone(a, b, c)))
    if (tone === 0) return
    const cu = (a.u + b.u + c.u) / 3
    const cv = (a.v + b.v + c.v) / 3
    const grass = state.terrainAt(screenX(cu, cv), screenY(cu, cv)) === Terrain.Grass
    if (tone < 0) {
      shade.fillStyle(mixColor(COLORS.white, grass ? COLORS.elevationShadeGrass : COLORS.elevationShadeSalt, -tone * SHADOW_STEP), 1)
      shade.fillTriangle(a.sx, a.sy, b.sx, b.sy, c.sx, c.sy)
    } else {
      light.fillStyle(mixColor(COLORS.black, grass ? COLORS.elevationLightGrass : COLORS.white, tone * LIGHT_STEP), 1)
      light.fillTriangle(a.sx, a.sy, b.sx, b.sy, c.sx, c.sy)
    }
  }
  shade.clear()
  light.clear()
  for (let diag = u0 + v0; diag < u1 + v1; diag++) {
    for (let u = Math.max(u0, diag - v1 + 1); u < u1 && u <= diag - v0; u++) {
      const v = diag - u
      if (v < v0 || v >= v1) continue
      const top = at(u, v)
      const right = at(u + 1, v)
      const left = at(u, v + 1)
      const bottom = at(u + 1, v + 1)
      for (const [a, b, c] of tileTriangles(top, right, left, bottom)) face(a, b, c)
      if (showGrid) {
        shade.lineStyle(GRID_LINE_WIDTH, mixColor(COLORS.white, COLORS.elevationGrid, GRID_STRENGTH), 1)
        shade.beginPath()
        shade.moveTo(top.sx, top.sy)
        shade.lineTo(right.sx, right.sy)
        shade.lineTo(bottom.sx, bottom.sy)
        shade.lineTo(left.sx, left.sy)
        shade.closePath()
        shade.strokePath()
      }
    }
  }
  rt.draw(shade, 0, 0)
  rt.draw(light, 0, 0)
}

export function createFacetBrushes(scene: Phaser.Scene): FacetBrushes {
  return {
    shade: scene.make.graphics({}, false).setBlendMode(Phaser.BlendModes.MULTIPLY),
    light: scene.make.graphics({}, false).setBlendMode(Phaser.BlendModes.SCREEN),
  }
}
