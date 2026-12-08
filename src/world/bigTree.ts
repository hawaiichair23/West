import Phaser from 'phaser'
import { state } from '../game/state'
import { sharedState, type EntityId } from '../game/sharedState'
import { SEED_SALT } from '../game/rng'
import { rngAt } from './gen'

export interface BigTree {
  id: EntityId
  x: number
  y: number
  seed: number
  space: string | null
}

export const BIG_TREE_PARAMS = {
  trunkLevels: 50,
  sliceRise: 1.6,
  baseHalfW: 18,
  baseHalfH: 14,
  trunkTaperW: 0.996,
  trunkTaperH: 0.996,
  branchTaperW: 0.968,
  branchTaperH: 0.968,
  minHalfSize: 1.2,
  rightSquishMin: 0.1,
  rightSquishMax: 0.35,
  cornerRadiusMin: 0.55,
  cornerRadiusMax: 0.95,
  driftMax: 0.6,
  splitMaxDepth: 3,
  splitMainAngleMinDeg: 6,
  splitMainAngleMaxDeg: 22,
  splitSideAngleMinDeg: 30,
  splitSideAngleMaxDeg: 58,
  splitMainWFactor: 1.0,
  splitMainLevelsFactor: 0.82,
  splitSideWFactor: 0.52,
  splitSideLevelsFactor: 0.48,
  splitRiseFactor: 0.9,
  midBranchPerLevelProb: 0.09,
  midBranchBandStart: 0.08,
  midBranchBandEnd: 0.92,
  midBranchWFactorMin: 0.3,
  midBranchWFactorMax: 0.8,
  midBranchLevelsFactorMin: 0.55,
  midBranchLevelsFactorMax: 0.95,
  midBranchAngleMinDeg: 35,
  midBranchAngleMaxDeg: 65,
  trunkBendMin: 0.04,
  trunkBendMax: 0.12,
  branchBendMin: 0.05,
  branchBendMax: 0.18,
  colorBase: 0x4a3a28,
  colorTip: 0x8a7656,
  outline: 0x1d1308,
  texturePad: 12,
  trunkFootprintW: 22,
  trunkFootprintH: 6,
} as const

interface SlicePlan {
  cx: number
  cy: number
  w: number
  h: number
  rTL: number
  rTR: number
  rBR: number
  rBL: number
  squish: number
  rot: number
  heightT: number
}

interface SweepReq {
  originX: number
  originY: number
  dirX: number
  dirY: number
  startW: number
  startH: number
  levels: number
  depth: number
  rise: number
  taperW: number
  taperH: number
  bendMag: number
  bendSign: number
  rngOffset: number
}

function makeRng(seed: number) {
  let n = seed >>> 0
  return () => {
    n = (n + 1) >>> 0
    return rngAt(seed, n)
  }
}

function lerp(a: number, b: number, t: number) { return a + (b - a) * t }

function mixColor(c0: number, c1: number, t: number): number {
  const r0 = (c0 >> 16) & 0xff, g0 = (c0 >> 8) & 0xff, b0 = c0 & 0xff
  const r1 = (c1 >> 16) & 0xff, g1 = (c1 >> 8) & 0xff, b1 = c1 & 0xff
  const r = Math.round(lerp(r0, r1, t)) & 0xff
  const g = Math.round(lerp(g0, g1, t)) & 0xff
  const b = Math.round(lerp(b0, b1, t)) & 0xff
  return (r << 16) | (g << 8) | b
}

function generateSlices(seed: number): { slices: SlicePlan[]; minX: number; maxX: number; minY: number; maxY: number } {
  const p = BIG_TREE_PARAMS
  const rng = makeRng((seed ^ SEED_SALT.bigTree) >>> 0)
  const baseRot = rng() * Math.PI * 2
  const trunk: SweepReq = {
    originX: 0,
    originY: 0,
    dirX: 0,
    dirY: -1,
    startW: p.baseHalfW,
    startH: p.baseHalfH,
    levels: p.trunkLevels,
    depth: 0,
    rise: p.sliceRise,
    taperW: p.trunkTaperW,
    taperH: p.trunkTaperH,
    bendMag: lerp(p.trunkBendMin, p.trunkBendMax, rng()),
    bendSign: rng() < 0.5 ? -1 : 1,
    rngOffset: 0,
  }
  const queue: SweepReq[] = [trunk]
  const slices: SlicePlan[] = []
  let minX = 0, maxX = 0, minY = 0, maxY = 0
  while (queue.length > 0) {
    const req = queue.shift()!
    let w = req.startW
    let h = req.startH
    const sideDirX = -req.dirY
    const sideDirY = req.dirX
    let tipX = req.originX
    let tipY = req.originY
    let tipW = w
    let tipH = h
    const midBranchEnabled = req.depth < p.splitMaxDepth
    for (let i = 0; i < req.levels; i++) {
      if (w < p.minHalfSize || h < p.minHalfSize) break
      const step = i + 1
      const bendT = step / req.levels
      const bendAmount = req.bendMag * bendT * bendT * step * req.rise
      const bendX = req.depth === 0 ? sideDirX * bendAmount * req.bendSign : 0
      const bendY = req.depth === 0 ? sideDirY * bendAmount * req.bendSign : -bendAmount
      const cx = req.originX + req.dirX * step * req.rise + bendX
      const cy = req.originY + req.dirY * step * req.rise + bendY
      const driftA = rng() * 2 - 1
      const driftB = rng() * 2 - 1
      const dx = driftA * p.driftMax * (1 - req.depth * 0.35)
      const dy = driftB * p.driftMax * (1 - req.depth * 0.35)
      const squish = lerp(p.rightSquishMin, p.rightSquishMax, rng())
      const rTL = lerp(p.cornerRadiusMin, p.cornerRadiusMax, rng())
      const rTR = lerp(p.cornerRadiusMin, p.cornerRadiusMax, rng())
      const rBR = lerp(p.cornerRadiusMin, p.cornerRadiusMax, rng())
      const rBL = lerp(p.cornerRadiusMin, p.cornerRadiusMax, rng())
      const rot = Math.atan2(req.dirY, req.dirX) + Math.PI / 2 + baseRot
      const heightT = Math.max(0, Math.min(1, -cy / (p.trunkLevels * p.sliceRise)))
      slices.push({
        cx: cx + dx,
        cy: cy + dy,
        w,
        h,
        rTL, rTR, rBR, rBL,
        squish,
        rot,
        heightT,
      })
      if (cx - w < minX) minX = cx - w
      if (cx + w > maxX) maxX = cx + w
      if (cy - h < minY) minY = cy - h
      if (cy + h > maxY) maxY = cy + h
      tipX = cx + dx
      tipY = cy + dy
      tipW = w
      tipH = h
      const progress = i / req.levels
      if (midBranchEnabled && progress >= p.midBranchBandStart && progress <= p.midBranchBandEnd && rng() < p.midBranchPerLevelProb) {
        const mbSign = rng() < 0.5 ? -1 : 1
        const mbAngle = lerp(p.midBranchAngleMinDeg, p.midBranchAngleMaxDeg, rng()) * Math.PI / 180 * mbSign
        const cosA = Math.cos(mbAngle)
        const sinA = Math.sin(mbAngle)
        const mDirX = req.dirX * cosA - req.dirY * sinA
        const mDirY = req.dirX * sinA + req.dirY * cosA
        const mLen = Math.hypot(mDirX, mDirY) || 1
        const wFactor = lerp(p.midBranchWFactorMin, p.midBranchWFactorMax, rng())
        const levelsFactor = lerp(p.midBranchLevelsFactorMin, p.midBranchLevelsFactorMax, rng())
        queue.push({
          originX: tipX,
          originY: tipY,
          dirX: mDirX / mLen,
          dirY: mDirY / mLen,
          startW: w * wFactor,
          startH: h * wFactor,
          levels: Math.max(4, Math.floor(req.levels * levelsFactor)),
          depth: req.depth + 1,
          rise: req.rise * p.splitRiseFactor,
          taperW: p.branchTaperW,
          taperH: p.branchTaperH,
          bendMag: lerp(p.branchBendMin, p.branchBendMax, rng()),
          bendSign: mbSign,
          rngOffset: req.rngOffset + i * 211,
        })
      }
      w *= req.taperW
      h *= req.taperH
    }
    if (req.depth < p.splitMaxDepth) {
      const mainSign = rng() < 0.5 ? -1 : 1
      const sideSign = -mainSign
      const mainAngle = lerp(p.splitMainAngleMinDeg, p.splitMainAngleMaxDeg, rng()) * Math.PI / 180 * mainSign
      const sideAngle = lerp(p.splitSideAngleMinDeg, p.splitSideAngleMaxDeg, rng()) * Math.PI / 180 * sideSign
      const sizeJitter = lerp(0.95, 1.05, rng())
      for (let child = 0; child < 2; child++) {
        const isMain = child === 0
        const angleRad = isMain ? mainAngle : sideAngle
        const childSign = isMain ? mainSign : sideSign
        const cosA = Math.cos(angleRad)
        const sinA = Math.sin(angleRad)
        const childDirX = req.dirX * cosA - req.dirY * sinA
        const childDirY = req.dirX * sinA + req.dirY * cosA
        const len = Math.hypot(childDirX, childDirY) || 1
        const wFactor = isMain ? p.splitMainWFactor : p.splitSideWFactor / sizeJitter
        const levelsFactor = isMain ? p.splitMainLevelsFactor : p.splitSideLevelsFactor
        queue.push({
          originX: tipX,
          originY: tipY,
          dirX: childDirX / len,
          dirY: childDirY / len,
          startW: tipW * wFactor,
          startH: tipH * wFactor,
          levels: Math.max(4, Math.floor(req.levels * levelsFactor)),
          depth: req.depth + 1,
          rise: req.rise * p.splitRiseFactor,
          taperW: p.branchTaperW,
          taperH: p.branchTaperH,
          bendMag: lerp(p.branchBendMin, p.branchBendMax, rng()),
          bendSign: childSign,
          rngOffset: req.rngOffset + child * 131,
        })
      }
    }
  }
  slices.sort((a, b) => b.cy - a.cy)
  return { slices, minX, maxX, minY, maxY }
}

const CORNER_SEGMENTS = 6

function pushBezier(points: Phaser.Math.Vector2[], p0x: number, p0y: number, cx: number, cy: number, p2x: number, p2y: number) {
  for (let i = 1; i <= CORNER_SEGMENTS; i++) {
    const t = i / CORNER_SEGMENTS
    const u = 1 - t
    const x = u * u * p0x + 2 * u * t * cx + t * t * p2x
    const y = u * u * p0y + 2 * u * t * cy + t * t * p2y
    points.push(new Phaser.Math.Vector2(x, y))
  }
}

function drawSlice(g: Phaser.GameObjects.Graphics, s: SlicePlan, offsetX: number, offsetY: number, p: typeof BIG_TREE_PARAMS) {
  const fill = mixColor(p.colorBase, p.colorTip, s.heightT)
  const cosR = Math.cos(s.rot)
  const sinR = Math.sin(s.rot)
  const topPinch = s.h * s.squish * 0.55
  const botPinch = s.h * s.squish * 0.45
  const cornerTL = Math.min(s.w, s.h) * s.rTL
  const cornerTR = Math.min(s.w, s.h - topPinch) * s.rTR
  const cornerBR = Math.min(s.w, s.h - botPinch) * s.rBR
  const cornerBL = Math.min(s.w, s.h) * s.rBL
  const toX = (lx: number, ly: number) => offsetX + s.cx + lx * cosR - ly * sinR
  const toY = (lx: number, ly: number) => offsetY + s.cy + lx * sinR + ly * cosR
  const tlEdgeX = toX(-s.w, -s.h + cornerTL), tlEdgeY = toY(-s.w, -s.h + cornerTL)
  const tlCornerX = toX(-s.w, -s.h), tlCornerY = toY(-s.w, -s.h)
  const tlOutX = toX(-s.w + cornerTL, -s.h), tlOutY = toY(-s.w + cornerTL, -s.h)
  const trInX = toX(s.w - cornerTR, -s.h + topPinch), trInY = toY(s.w - cornerTR, -s.h + topPinch)
  const trCornerX = toX(s.w, -s.h + topPinch), trCornerY = toY(s.w, -s.h + topPinch)
  const trOutX = toX(s.w, -s.h + topPinch + cornerTR), trOutY = toY(s.w, -s.h + topPinch + cornerTR)
  const brInX = toX(s.w, s.h - botPinch - cornerBR), brInY = toY(s.w, s.h - botPinch - cornerBR)
  const brCornerX = toX(s.w, s.h - botPinch), brCornerY = toY(s.w, s.h - botPinch)
  const brOutX = toX(s.w - cornerBR, s.h - botPinch), brOutY = toY(s.w - cornerBR, s.h - botPinch)
  const blInX = toX(-s.w + cornerBL, s.h), blInY = toY(-s.w + cornerBL, s.h)
  const blCornerX = toX(-s.w, s.h), blCornerY = toY(-s.w, s.h)
  const blOutX = toX(-s.w, s.h - cornerBL), blOutY = toY(-s.w, s.h - cornerBL)
  const pts: Phaser.Math.Vector2[] = []
  pts.push(new Phaser.Math.Vector2(tlEdgeY === tlEdgeY ? tlEdgeX : 0, tlEdgeY))
  pts[0].x = tlEdgeX; pts[0].y = tlEdgeY
  pushBezier(pts, tlEdgeX, tlEdgeY, tlCornerX, tlCornerY, tlOutX, tlOutY)
  pts.push(new Phaser.Math.Vector2(trInX, trInY))
  pushBezier(pts, trInX, trInY, trCornerX, trCornerY, trOutX, trOutY)
  pts.push(new Phaser.Math.Vector2(brInX, brInY))
  pushBezier(pts, brInX, brInY, brCornerX, brCornerY, brOutX, brOutY)
  pts.push(new Phaser.Math.Vector2(blInX, blInY))
  pushBezier(pts, blInX, blInY, blCornerX, blCornerY, blOutX, blOutY)
  g.fillStyle(fill, 1)
  g.fillPoints(pts, true)
  g.lineStyle(1, p.outline, 1)
  g.strokePoints(pts, true)
}

export function drawBigTreeInto(g: Phaser.GameObjects.Graphics, seed: number) {
  const p = BIG_TREE_PARAMS
  const { slices } = generateSlices(seed)
  for (const s of slices) drawSlice(g, s, 0, 0, p)
}

export function spawnBigTree(x: number, y: number, seed: number, space: string | null = null): BigTree {
  const id = sharedState.allocateId()
  const tree: BigTree = { id, x, y, seed, space }
  state.bigTrees.set(id, tree)
  return tree
}

export function allBigTrees(space: string | null = null): BigTree[] {
  const out: BigTree[] = []
  for (const t of state.bigTrees.values()) if (t.space === space) out.push(t)
  return out
}
