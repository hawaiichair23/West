import Phaser from 'phaser'
import { ITEMS } from '../items/types'
import { spawnParticles } from '../game/combat'
import { spriteColors } from '../sprites/data'
import { outlineIcon } from '../ui/iconOutline'
import { DECOR_HIT_RADIUS, DECOR_SPRITES, findDecorIndex, type DecorType, type PlacedDecor } from './decor'
import type { SpaceMap } from './droppedItems'

export interface PlacedDecorDeps {
  scene: Phaser.Scene
  items: PlacedDecor[]
  toWorld: SpaceMap
  toStored: SpaceMap
  scaleMult: number
  outlineColor: number | null
  onDestroyed: (x: number, y: number, type: DecorType) => void
}

export class PlacedDecorController {
  private readonly deps: PlacedDecorDeps
  private readonly sprites: Map<PlacedDecor, { sprite: Phaser.GameObjects.Sprite; stamp: number }> = new Map()
  private stamp = 0

  constructor(deps: PlacedDecorDeps) {
    this.deps = deps
    this.sync()
  }

  place(x: number, y: number, type: DecorType) {
    const s = this.deps.toStored(x, y)
    this.deps.items.push({ type, x: s.x, y: s.y })
    this.sync()
  }

  nearest(x: number, y: number): number | null {
    const i = findDecorIndex(this.deps.items, x, y, DECOR_HIT_RADIUS * this.deps.scaleMult, this.deps.toWorld)
    return i < 0 ? null : i
  }

  destroy(index: number): boolean {
    const item = this.deps.items[index]
    if (!item) return false
    const p = this.deps.toWorld(item.x, item.y)
    this.deps.items.splice(index, 1)
    this.deps.onDestroyed(p.x, p.y, item.type)
    this.sync()
    return true
  }

  sync() {
    const stamp = ++this.stamp
    for (const item of this.deps.items) {
      const entry = this.sprites.get(item)
      if (entry) entry.stamp = stamp
      else this.sprites.set(item, { sprite: this.spawn(item), stamp })
    }
    for (const [item, entry] of this.sprites) {
      if (entry.stamp === stamp) continue
      const { x, y } = entry.sprite
      spawnParticles(this.deps.scene, x, y, spriteColors(DECOR_SPRITES[item.type]))
      entry.sprite.destroy()
      this.sprites.delete(item)
    }
  }

  private spawn(item: PlacedDecor): Phaser.GameObjects.Sprite {
    const p = this.deps.toWorld(item.x, item.y)
    const sprite = this.deps.scene.add.sprite(p.x, p.y, DECOR_SPRITES[item.type])
      .setScale(ITEMS[item.type].scale * this.deps.scaleMult)
      .setDepth(p.y)
    if (this.deps.outlineColor !== null) outlineIcon(sprite, this.deps.outlineColor)
    return sprite
  }
}
