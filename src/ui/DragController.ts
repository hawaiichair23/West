import Phaser from 'phaser'
import { ITEMS } from '../items/types'
import { COLORS } from '../colors'
import { getLocalPlayer } from '../game/playerState'
import { stackStamp } from './slotFactory'

const HELD_DEPTH = 10000

export class DragController {
  private scene: Phaser.Scene
  private shown = ''
  private heldContainer: Phaser.GameObjects.Container | null = null
  private heldSprite: Phaser.GameObjects.Sprite | null = null
  private heldCount: Phaser.GameObjects.BitmapText | null = null
  private heldCountShadow: Phaser.GameObjects.BitmapText | null = null

  constructor(scene: Phaser.Scene) {
    this.scene = scene
    scene.input.on('pointermove', (p: Phaser.Input.Pointer) => this.heldContainer?.setPosition(p.x, p.y))
  }

  isHolding(): boolean { return getLocalPlayer().cursor !== null }

  sync() {
    const held = getLocalPlayer().cursor
    const stamp = stackStamp(held)
    if (stamp === this.shown) return
    this.shown = stamp
    if (!held) {
      this.heldContainer?.setVisible(false)
      return
    }
    const def = ITEMS[held.type]
    const p = this.scene.input.activePointer
    if (!this.heldContainer) {
      this.heldSprite = this.scene.add.sprite(0, 0, def.sprite).setScale(def.scale)
      this.heldCountShadow = this.scene.add.bitmapText(25, 25, 'main', '', 20)
        .setOrigin(1, 1)
        .setTint(COLORS.countShadow)
        .setBlendMode(Phaser.BlendModes.MULTIPLY)
      this.heldCount = this.scene.add.bitmapText(23, 23, 'main', '', 20)
        .setOrigin(1, 1)
        .setTint(COLORS.uiText)
      this.heldContainer = this.scene.add.container(p.x, p.y, [this.heldSprite, this.heldCountShadow, this.heldCount])
        .setDepth(HELD_DEPTH)
    } else {
      this.heldSprite!.setTexture(def.sprite).setScale(def.scale)
      this.heldContainer.setPosition(p.x, p.y).setVisible(true)
    }
    const txt = held.count > 1 ? String(held.count) : ''
    this.heldCount!.setText(txt).setVisible(held.count > 1)
    this.heldCountShadow!.setText(txt).setVisible(held.count > 1)
  }
}
