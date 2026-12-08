import Phaser from 'phaser'
import { state } from '../game/state'
import { localRoll } from '../game/rng'
import { ITEMS, type ItemStack, type ItemType } from '../items/types'
import { outlineIcon } from '../ui/iconOutline'
import { getPlayer, type PeerId } from '../game/playerState'
import { sharedState, type DroppedItem, type EntityId } from '../game/sharedState'

const DROP_JUMP_HEIGHT = 14
const DROP_JUMP_MS = 360
const DROP_BOB_AMP = 3
const DROP_BOB_SPEED = 0.004
const DROP_DEPTH_DY = 12
const PICKUP_DELAY_MS = 500
const PICKUP_ATTRACT_EASE = 0.25
export const DROP_STAGGER_MS = 50

export type SpaceMap = (x: number, y: number) => { x: number; y: number }
export const IDENTITY_SPACE: SpaceMap = (x, y) => ({ x, y })

export interface DropCollector {
  peerId: PeerId
  x: number
  y: number
}

export interface DropPickup {
  peerId: PeerId
  type: ItemType
  count: number
}

export interface DropSpace {
  toWorld: SpaceMap
  toStored: SpaceMap
  pickupRadius: number
  attractRadius: number
}

let dropHook: ((x: number, y: number, stack: ItemStack) => void) | null = null
export function setDropHook(fn: typeof dropHook) { dropHook = fn }

export function spawnDrop(items: DroppedItem[], toStored: SpaceMap, x: number, y: number, stack: ItemStack, flyFromX: number | undefined, delayMs: number) {
  const s = toStored(x, y)
  const now = state.gameTime
  items.push({
    id: sharedState.allocateId(),
    x: s.x,
    y: s.y,
    stack,
    droppedAt: now,
    delayMs,
    fromX: flyFromX === undefined ? undefined : toStored(flyFromX, y).x,
    pickupAt: now + delayMs + PICKUP_DELAY_MS,
  })
  dropHook?.(x, y, stack)
}

export function stepDrops(items: DroppedItem[], collectors: DropCollector[], now: number, space: DropSpace): DropPickup[] {
  const pickups: DropPickup[] = []
  const pickSq = space.pickupRadius * space.pickupRadius
  const attractSq = space.attractRadius * space.attractRadius
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    if (now < item.pickupAt) continue
    const p = space.toWorld(item.x, item.y)
    let target: DropCollector | null = null
    let bestSq = attractSq
    for (const c of collectors) {
      const dx = c.x - p.x
      const dy = c.y - p.y
      const dSq = dx * dx + dy * dy
      if (dSq > bestSq) continue
      const player = getPlayer(c.peerId)
      if (!player || player.roomFor(item.stack) <= 0) continue
      target = c
      bestSq = dSq
    }
    if (!target) continue
    if (bestSq > pickSq) {
      const s = space.toStored(p.x + (target.x - p.x) * PICKUP_ATTRACT_EASE, p.y + (target.y - p.y) * PICKUP_ATTRACT_EASE)
      item.x = s.x
      item.y = s.y
      continue
    }
    const added = getPlayer(target.peerId)!.inventoryAddAnywhere(item.stack)
    if (added > 0) pickups.push({ peerId: target.peerId, type: item.stack.type, count: added })
    if (item.stack.count <= 0) items.splice(i, 1)
  }
  return pickups
}

export function takeDropNear(items: DroppedItem[], toWorld: SpaceMap, x: number, y: number, radius: number): ItemStack | null {
  const rSq = radius * radius
  for (let i = items.length - 1; i >= 0; i--) {
    const p = toWorld(items[i].x, items[i].y)
    const dx = p.x - x
    const dy = p.y - y
    if (dx * dx + dy * dy >= rSq) continue
    const stack = items[i].stack
    items.splice(i, 1)
    return stack
  }
  return null
}

export interface DroppedItemDeps {
  scene: Phaser.Scene
  toWorld: SpaceMap
  toStored: SpaceMap
  items: DroppedItem[]
  scaleMult: number
  outlineColor: number | null
}

export class DroppedItemController {
  private readonly deps: DroppedItemDeps
  private readonly sprites: Map<EntityId, Phaser.GameObjects.Sprite> = new Map()

  constructor(deps: DroppedItemDeps) {
    this.deps = deps
    this.sync()
  }

  drop(x: number, y: number, stack: ItemStack, flyFromX?: number, delayMs = 0) {
    spawnDrop(this.deps.items, this.deps.toStored, x, y, stack, flyFromX, delayMs)
  }

  destroy() {
    for (const s of this.sprites.values()) s.destroy()
    this.sprites.clear()
  }

  sync() {
    const now = state.gameTime
    const live = new Set<EntityId>()
    for (const item of this.deps.items) {
      live.add(item.id)
      const p = this.deps.toWorld(item.x, item.y)
      let sprite = this.sprites.get(item.id)
      if (!sprite) {
        sprite = this.spawnSprite(item, p.x, p.y, now)
        this.sprites.set(item.id, sprite)
        continue
      }
      if (!sprite.getData('settled')) continue
      if (p.x !== sprite.getData('lastX') || p.y !== sprite.getData('lastY')) {
        sprite.setData('lastX', p.x).setData('lastY', p.y)
        sprite.setPosition(p.x, p.y).setDepth(p.y - DROP_DEPTH_DY)
        this.settleAt(sprite, p.y, now)
        continue
      }
      sprite.y = (sprite.getData('baseY') as number) + Math.sin(now * DROP_BOB_SPEED + (sprite.getData('bobPhase') as number)) * DROP_BOB_AMP
    }
    for (const [id, sprite] of this.sprites) {
      if (live.has(id)) continue
      sprite.destroy()
      this.sprites.delete(id)
    }
  }

  private settleAt(sprite: Phaser.GameObjects.Sprite, y: number, now: number) {
    sprite.setData('baseY', y + DROP_BOB_AMP)
    sprite.setData('bobPhase', -now * DROP_BOB_SPEED - Math.PI / 2)
    sprite.setData('settled', true)
  }

  private spawnSprite(item: DroppedItem, x: number, y: number, now: number): Phaser.GameObjects.Sprite {
    const def = ITEMS[item.stack.type]
    const sprite = this.deps.scene.add.sprite(x, y, def.sprite)
      .setScale(def.scale * this.deps.scaleMult)
      .setDepth(y - DROP_DEPTH_DY)
    if (this.deps.outlineColor !== null) outlineIcon(sprite, this.deps.outlineColor)
    sprite.setData('lastX', x).setData('lastY', y)
    const remainingDelay = item.droppedAt + item.delayMs - now
    if (remainingDelay + DROP_JUMP_MS <= 0) {
      sprite.setData('baseY', y)
      sprite.setData('bobPhase', localRoll() * Math.PI * 2)
      sprite.setData('settled', true)
      return sprite
    }
    const delay = Math.max(0, remainingDelay)
    sprite.setData('settled', false)
    sprite.y = y - DROP_JUMP_HEIGHT
    sprite.setVisible(delay === 0)
    if (item.fromX !== undefined) {
      sprite.x = this.deps.toWorld(item.fromX, item.y).x
      this.deps.scene.tweens.add({ targets: sprite, x, delay, duration: DROP_JUMP_MS, ease: 'Quad.easeOut' })
    }
    this.deps.scene.tweens.add({
      targets: sprite,
      y,
      delay,
      duration: DROP_JUMP_MS,
      ease: 'Bounce.easeOut',
      onStart: () => sprite.setVisible(true),
      onComplete: () => this.settleAt(sprite, y, state.gameTime),
    })
    return sprite
  }
}
