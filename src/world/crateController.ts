import Phaser from 'phaser'
import { state, createContainerContents, isContainer } from '../game/state'
import { isLockbox, rollLockboxLoot } from '../items/lootTables'
import { sharedState, type EntityId, type PlacedCrate } from '../game/sharedState'
import { ITEMS, CONTAINER_PHYSICS, DEFAULT_CONTAINER_PHYSICS, type ItemStack, type ItemType } from '../items/types'
import { spawnParticles, GRAVE_SPRITE, GRAVE_SCALE } from '../game/combat'
import { spriteColors, ALL_SPRITES } from '../sprites/data'
import { worldRoll } from '../game/rng'

import { CAT_CRATE, CAT_WORLD } from './ropeController'
import { outlineIcon } from '../ui/iconOutline'
import { CRATE_RANGE, TOOL_RANGE } from '../game/ItemActionController'

import { worldObstacles, boxesOverlap } from '../game/worldQuery'
import { interiorLayout } from '../game/interiors'
import { getHonseBodyAABB } from './honse'
import { spawnDrop, IDENTITY_SPACE } from './droppedItems'
import { PLOT_SIZE } from './plotConstants'
import type { PlayerState } from '../game/playerState'
import { isSimulating } from '../game/net/session'
import { chaseVelocity } from './physicsChase'

const CRATE_SPILL_RADIUS = 48
export const CRATE_HIT_RADIUS = 26
export const OVERWORLD_CONTAINER_SCALE_MULT = 1
const CRATE_GRID = 10
const CRATE_STRUCTURE_KEEPOUT = 32
const DEFAULT_SPRITE_PX = 8

export type CrateDrop = (x: number, y: number, stack: ItemStack, flyFromX?: number) => void

interface CrateObstacle {
  x: number
  y: number
  w: number
  h: number
  kind: 'crate'
  originX: number
  originY: number
}

export function placeCrate(x: number, y: number, item: ItemType, contents: (ItemStack | null)[], unlocked: boolean, interior: string | undefined): PlacedCrate {
  const crate: PlacedCrate = { id: sharedState.allocateId(), x, y, item, contents, unlocked, interior }
  state.placedCrates.set(crate.id, crate)
  return crate
}

const DEATH_CHEST_ITEM: ItemType = 'chest'
const DEATH_CHEST_GAP = 20

export function placeDeathChest(items: ItemStack[], graveX: number, graveY: number) {
  if (items.length === 0) return
  const contents = createContainerContents(DEATH_CHEST_ITEM)
  items.forEach((stack, i) => { contents[i] = stack })
  const graveH = ALL_SPRITES[GRAVE_SPRITE].length * GRAVE_SCALE
  const chestH = crateFootprint(DEATH_CHEST_ITEM, OVERWORLD_CONTAINER_SCALE_MULT).h
  placeCrate(graveX, graveY + graveH / 2 + DEATH_CHEST_GAP + chestH / 2, DEATH_CHEST_ITEM, contents, true, undefined)
}

export function crateFootprint(item: ItemType, scaleMult: number): { w: number; h: number } {
  const def = ITEMS[item]
  const art = ALL_SPRITES[def.sprite]
  const scale = def.scale * scaleMult
  return { w: (art?.[0]?.length ?? DEFAULT_SPRITE_PX) * scale, h: (art?.length ?? DEFAULT_SPRITE_PX) * scale }
}

export function crateFromStack(stack: ItemStack): { contents: (ItemStack | null)[]; unlocked: boolean } {
  if (isLockbox(stack.type)) return { contents: stack.contents ?? rollLockboxLoot(stack.type, worldRoll), unlocked: stack.unlocked ?? false }
  return { contents: createContainerContents(stack.type), unlocked: true }
}

export function snapCrate(x: number, y: number): { x: number; y: number } {
  return { x: Math.round(x / CRATE_GRID) * CRATE_GRID, y: Math.round(y / CRATE_GRID) * CRATE_GRID }
}

export function crateOccupied(x: number, y: number, interior: string | undefined): boolean {
  for (const c of state.placedCrates.values()) {
    if (c.interior === interior && c.x === x && c.y === y) return true
  }
  return false
}

export function findCrateAt(x: number, y: number, radius: number, interior: string | undefined): EntityId | null {
  let best: EntityId | null = null
  let bestSq = radius * radius
  for (const c of state.placedCrates.values()) {
    if (c.interior !== interior) continue
    const dx = x - c.x
    const dy = y - c.y
    const dSq = dx * dx + dy * dy
    if (dSq <= bestSq) {
      best = c.id
      bestSq = dSq
    }
  }
  return best
}

export function removeCrate(id: EntityId, drop: CrateDrop): boolean {
  const crate = state.placedCrates.get(id)
  if (!crate) return false
  state.placedCrates.delete(id)
  const { x, y } = crate
  if (isLockbox(crate.item)) {
    drop(x, y, { type: crate.item, count: 1, unlocked: crate.unlocked, contents: crate.contents })
    return true
  }
  drop(x, y, { type: crate.item, count: 1 })
  for (const stack of crate.contents) {
    if (!stack) continue
    drop(x + (worldRoll() - 0.5) * CRATE_SPILL_RADIUS, y + (worldRoll() - 0.5) * CRATE_SPILL_RADIUS, stack, x)
  }
  return true
}

export function dropInto(interior: string | undefined): CrateDrop | null {
  if (interior === undefined) return (x, y, stack, flyFromX) => spawnDrop(state.droppedItems, IDENTITY_SPACE, x, y, stack, flyFromX, 0)
  const space = interiorLayout(interior)
  const items = state.walkableInteriors[interior]
  if (!space || !items) return null
  return (x, y, stack, flyFromX) => spawnDrop(items, space.toStored, x, y, stack, flyFromX, 0)
}

function overworldCrateBlocked(x: number, y: number, item: ItemType): boolean {
  for (const plot of state.plots.values()) {
    if (Math.abs(x - plot.x) < PLOT_SIZE / 2 && Math.abs(y - plot.y) < PLOT_SIZE / 2) return true
  }
  for (const s of state.worldStructures) {
    if (Math.abs(x - s.x) < CRATE_STRUCTURE_KEEPOUT && Math.abs(y - s.y) < CRATE_STRUCTURE_KEEPOUT) return true
  }
  const obstacles = worldObstacles()
  if (!obstacles) return true
  const fp = crateFootprint(item, OVERWORLD_CONTAINER_SCALE_MULT)
  const box = { x: x - fp.w / 2, y: y - fp.h / 2, w: fp.w, h: fp.h }
  for (const o of obstacles) {
    if (boxesOverlap(box, o)) return true
  }
  for (const h of state.honses.values()) {
    if (boxesOverlap(box, getHonseBodyAABB(h))) return true
  }
  return false
}

export function placeCrateFromHand(player: PlayerState, clickX: number, clickY: number): boolean {
  const slot = player.selectedInventorySlot
  const held = player.inventory[slot]
  if (!held || !isContainer(held.type)) return false
  const interior = player.interior?.key
  if (!player.canReach(clickX, clickY, interior === undefined ? CRATE_RANGE : TOOL_RANGE, interior)) return false
  const { x, y } = snapCrate(clickX, clickY)
  if (crateOccupied(x, y, interior)) return false
  if (interior === undefined ? overworldCrateBlocked(x, y, held.type) : !interiorLayout(interior)) return false
  const { contents, unlocked } = crateFromStack(held)
  placeCrate(x, y, held.type, contents, unlocked, interior)
  held.count -= 1
  if (held.count <= 0) player.inventory[slot] = null
  return true
}

export function destroyCrate(player: PlayerState, clickX: number, clickY: number, now: number): boolean {
  const interior = player.interior?.key
  if (!player.canReach(clickX, clickY, TOOL_RANGE, interior)) return false
  const drop = dropInto(interior)
  const id = findCrateAt(clickX, clickY, CRATE_HIT_RADIUS, interior)
  if (drop === null || id === null) return false
  if (!removeCrate(id, drop)) return false
  player.lastSwingAt = now
  return true
}

export interface CrateView {
  crate: PlacedCrate
  sprite: Phaser.GameObjects.Sprite
  body: MatterJS.BodyType
  w: number
  h: number
}

export interface CrateControllerDeps {
  scene: Phaser.Scene
  interiorKey: string | undefined
  scaleMult: number
  massMult: number
  depthOffset: number
  outlineColor?: number
  obstacles?: { x: number; y: number; w: number; h: number; kind: string; originX?: number; originY?: number }[]
  onPointerDown: (crate: PlacedCrate, pointer: Phaser.Input.Pointer) => void
  onPointerOver?: () => void
  onPointerOut?: () => void
  dropStack: (x: number, y: number, stack: ItemStack, flyFromX?: number) => void
}

export class CrateController {
  private views = new Map<EntityId, CrateView>()
  private obstacleById = new Map<EntityId, CrateObstacle>()

  private deps: CrateControllerDeps

  constructor(deps: CrateControllerDeps) {
    this.deps = deps
    for (const crate of state.placedCrates.values()) {
      if (crate.interior === deps.interiorKey) this.spawnView(crate)
    }
  }

  footprint(item: ItemType): { w: number; h: number } {
    return crateFootprint(item, this.deps.scaleMult)
  }

  place(x: number, y: number, item: ItemType, contents: (ItemStack | null)[], unlocked: boolean): PlacedCrate {
    const crate = placeCrate(x, y, item, contents, unlocked, this.deps.interiorKey)
    this.spawnView(crate)
    return crate
  }

  placeFromStack(x: number, y: number, stack: ItemStack): PlacedCrate {
    const { contents, unlocked } = crateFromStack(stack)
    return this.place(x, y, stack.type, contents, unlocked)
  }

  destroy(id: EntityId): boolean {
    return removeCrate(id, this.deps.dropStack)
  }

  get(id: EntityId): PlacedCrate | undefined {
    return this.views.get(id)?.crate
  }

  body(id: EntityId): MatterJS.BodyType | null {
    return this.views.get(id)?.body ?? null
  }

  all(): IterableIterator<CrateView> {
    return this.views.values()
  }

  isOccupied(x: number, y: number): boolean {
    return crateOccupied(x, y, this.deps.interiorKey)
  }

  nearest(x: number, y: number, radius: number): EntityId | null {
    let best: EntityId | null = null
    let bestSq = radius * radius
    for (const view of this.views.values()) {
      const dx = x - view.body.position.x
      const dy = y - view.body.position.y
      const dSq = dx * dx + dy * dy
      if (dSq <= bestSq) {
        best = view.crate.id
        bestSq = dSq
      }
    }
    return best
  }

  underPointer(x: number, y: number): EntityId | null {
    for (const view of this.views.values()) {
      const b = view.sprite.getBounds()
      if (x >= b.x && y >= b.y && x <= b.x + b.width && y <= b.y + b.height) return view.crate.id
    }
    return null
  }

  blocks(px: number, py: number, half: number): boolean {
    for (const view of this.views.values()) {
      if (this.overlaps(view, px, py, half)) return true
    }
    return false
  }

  push(px: number, py: number, half: number, dx: number, dy: number) {
    for (const view of this.views.values()) {
      if (!this.overlaps(view, px, py, half)) continue
      const { body } = view
      if (body.isSleeping) { body.isSleeping = false; (body as any).sleepCounter = 0 }
      const phys = CONTAINER_PHYSICS[view.crate.item] ?? DEFAULT_CONTAINER_PHYSICS
      const f = phys.pushForce * body.mass
      this.deps.scene.matter.body.applyForce(body, body.position, { x: dx * f, y: dy * f })
    }
  }

  update(dt: number) {
    for (const crate of state.placedCrates.values()) {
      if (crate.interior === this.deps.interiorKey && !this.views.has(crate.id)) this.spawnView(crate)
    }
    for (const [id, view] of this.views) {
      if (state.placedCrates.has(id)) continue
      spawnParticles(this.deps.scene, view.body.position.x, view.body.position.y, spriteColors(ITEMS[view.crate.item].sprite))
      this.removeView(id)
    }
    const simulating = isSimulating()
    for (const view of this.views.values()) {
      const { body } = view
      if (simulating) {
        view.crate.x = body.position.x
        view.crate.y = body.position.y
      } else {
        if (body.isSleeping) { body.isSleeping = false; (body as any).sleepCounter = 0 }
        chaseVelocity(this.deps.scene, body, view.crate.x, view.crate.y, dt)
      }
      const { x, y } = body.position
      view.sprite.setPosition(x, y).setDepth(y + this.deps.depthOffset)
      const obstacle = this.obstacleById.get(view.crate.id)
      if (obstacle) {
        obstacle.x = x - view.w / 2
        obstacle.y = y - view.h / 2
        obstacle.originX = x
        obstacle.originY = y
      }
    }
  }

  destroyAll() {
    for (const id of [...this.views.keys()]) this.removeView(id)
  }

  private overlaps(view: CrateView, px: number, py: number, half: number): boolean {
    const bx = view.body.position.x
    const by = view.body.position.y
    return px + half > bx - view.w / 2 && px - half < bx + view.w / 2
      && py + half > by - view.h / 2 && py - half < by + view.h / 2
  }

  private spawnView(crate: PlacedCrate) {
    const { scene } = this.deps
    const def = ITEMS[crate.item]
    const { w, h } = this.footprint(crate.item)
    const sprite = scene.add.sprite(crate.x, crate.y, def.sprite)
      .setScale(def.scale * this.deps.scaleMult)
      .setDepth(crate.y + this.deps.depthOffset)
      .setInteractive()
    if (this.deps.outlineColor !== undefined) outlineIcon(sprite, this.deps.outlineColor)
    sprite.on('pointerdown', (p: Phaser.Input.Pointer) => this.deps.onPointerDown(crate, p))
    if (this.deps.onPointerOver) sprite.on('pointerover', this.deps.onPointerOver)
    if (this.deps.onPointerOut) sprite.on('pointerout', this.deps.onPointerOut)
    const phys = CONTAINER_PHYSICS[crate.item] ?? DEFAULT_CONTAINER_PHYSICS
    const body = scene.matter.add.rectangle(crate.x, crate.y, w, h, { frictionAir: phys.frictionAir, mass: phys.mass * this.deps.massMult, collisionFilter: { category: CAT_CRATE, mask: CAT_WORLD | CAT_CRATE } })
    scene.matter.body.setInertia(body, Infinity)
    this.views.set(crate.id, { crate, sprite, body, w, h })
    if (this.deps.obstacles) {
      const obstacle: CrateObstacle = { x: crate.x - w / 2, y: crate.y - h / 2, w, h, kind: 'crate', originX: crate.x, originY: crate.y }
      this.deps.obstacles.push(obstacle)
      this.obstacleById.set(crate.id, obstacle)
    }
  }

  private removeView(id: EntityId) {
    const view = this.views.get(id)
    if (!view) return
    view.sprite.destroy()
    if (this.deps.scene.matter?.world) this.deps.scene.matter.world.remove(view.body)
    this.views.delete(id)
    const obstacle = this.obstacleById.get(id)
    if (!obstacle) return
    this.obstacleById.delete(id)
    if (!this.deps.obstacles) return
    const i = this.deps.obstacles.indexOf(obstacle)
    if (i >= 0) this.deps.obstacles.splice(i, 1)
  }
}
