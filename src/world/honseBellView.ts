import Phaser from 'phaser'
import type { EntityId } from '../game/sharedState'
import { getHonseNeckAnchor, type Honse } from './honse'

const BELL_ICON_TEXTURE = 'item_bell'
const BELL_ICON_SCALE = 1
const BELL_ICON_DY = 6
const BELL_ICON_DEPTH_DY = -7

export class HonseBellView {
  private sprites: Map<EntityId, Phaser.GameObjects.Sprite> = new Map()
  private scene: Phaser.Scene

  constructor(scene: Phaser.Scene) {
    this.scene = scene
  }

  sync(honses: Map<EntityId, Honse>) {
    for (const [id, sprite] of this.sprites) {
      if (honses.get(id)?.belled) continue
      sprite.destroy()
      this.sprites.delete(id)
    }
    for (const h of honses.values()) {
      if (!h.belled) continue
      let sprite = this.sprites.get(h.id)
      if (!sprite) {
        sprite = this.scene.add.sprite(h.x, h.y, BELL_ICON_TEXTURE).setScale(BELL_ICON_SCALE)
        this.sprites.set(h.id, sprite)
      }
      const neck = getHonseNeckAnchor(h)
      sprite
        .setPosition(neck.x, neck.y + BELL_ICON_DY)
        .setFlipX(h.facingRight)
        .setDepth(h.y + BELL_ICON_DEPTH_DY)
    }
  }
}
