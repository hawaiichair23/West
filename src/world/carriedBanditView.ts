import Phaser from 'phaser'
import { getLocalPlayer } from '../game/state'
import { outlineIcon } from '../ui/iconOutline'

const CARRIED_BANDIT_SPRITE = 'player'
const CARRIED_MANACLE_SPRITE = 'item_manacles'
const CARRY_LIFT = 16

export interface CarriedBanditStyle {
  banditScale: number
  banditOutlineColor?: number
  manacleScale: number
  manacleDY: number
  manacleOutlineColor: number
}

export class CarriedBanditView {
  private scene: Phaser.Scene
  private style: CarriedBanditStyle
  private sprites: { bandit: Phaser.GameObjects.Sprite; manacles: Phaser.GameObjects.Sprite } | null = null

  constructor(scene: Phaser.Scene, style: CarriedBanditStyle) {
    this.scene = scene
    this.style = style
  }

  sync(x: number, y: number, depth: number): void {
    if (!getLocalPlayer().carriedBandit) {
      this.destroy()
      return
    }
    if (!this.sprites) {
      const bandit = this.scene.add.sprite(x, y, CARRIED_BANDIT_SPRITE).setScale(this.style.banditScale)
      if (this.style.banditOutlineColor != null) outlineIcon(bandit, this.style.banditOutlineColor)
      const manacles = outlineIcon(this.scene.add.sprite(x, y, CARRIED_MANACLE_SPRITE).setScale(this.style.manacleScale), this.style.manacleOutlineColor)
      this.sprites = { bandit, manacles }
    }
    this.sprites.bandit.setPosition(x, y - CARRY_LIFT).setDepth(depth + 1)
    this.sprites.manacles.setPosition(x, y - CARRY_LIFT + this.style.manacleDY).setDepth(depth + 2)
  }

  destroy(): void {
    if (!this.sprites) return
    this.sprites.bandit.destroy()
    this.sprites.manacles.destroy()
    this.sprites = null
  }
}
