import Phaser from 'phaser'
import { COLORS } from '../colors'
import type { ItemStack } from '../items/types'
import { attachSlotHover, attachSlotTooltip, rejectHover } from './hover'
import { getLocalPlayer } from '../game/playerState'
import { resolveSlot, type SlotRef } from '../game/slots'
import type { UI } from '../scenes/UI'

export function stackStamp(s: Readonly<ItemStack> | null): string {
  return s ? `${s.type}:${s.count}:${s.rarity ?? ''}` : ''
}

export interface SlotImageOptions {
  x: number
  y: number
  tint?: number
  peek?: () => ItemStack | null
  tooltipOffsetY?: number
}

export function makeSlotImage(scene: Phaser.Scene, opts: SlotImageOptions): Phaser.GameObjects.Image {
  const slotImg = scene.add.image(opts.x, opts.y, 'menu-slot')
    .setTint(opts.tint ?? COLORS.slotBg)
    .setInteractive()
  attachSlotHover(scene, slotImg, opts.x, opts.y)
  if (opts.peek) attachSlotTooltip(slotImg, opts.peek)
  return slotImg
}

export function bindSlot(scene: Phaser.Scene, img: Phaser.GameObjects.GameObject, ref: SlotRef) {
  img.on('pointerdown', (p: Phaser.Input.Pointer) => (scene.scene.get('UI') as UI).clickSlotRef(ref, p))
  const updateReject = () => {
    const player = getLocalPlayer()
    const held = player.cursor
    rejectHover.active = held !== null && resolveSlot(player, ref)?.accepts(held.type) === false
  }
  img.on('pointerover', updateReject)
  img.on('pointermove', updateReject)
  img.on('pointerout', () => { rejectHover.active = false })
}

export const COUNT_SIZE = 20
export function makeCountLabel(
  scene: Phaser.Scene,
  x: number,
  y: number,
  count: number,
  depth?: number,
): Phaser.GameObjects.Container {
  const shadow = scene.add.bitmapText(x + 25, y + 25, 'main', String(count), COUNT_SIZE)
    .setOrigin(1, 1)
    .setTint(COLORS.countShadow)
    .setBlendMode(Phaser.BlendModes.MULTIPLY)
  const main = scene.add.bitmapText(x + 23, y + 23, 'main', String(count), COUNT_SIZE)
    .setOrigin(1, 1)
    .setTint(0xFFFFFF)
  const group = scene.add.container(0, 0, [shadow, main])
  if (depth !== undefined) group.setDepth(depth)
  return group
}
