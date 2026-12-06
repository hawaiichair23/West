import Phaser from 'phaser'
import { COLORS } from '../colors'
import { BUILDINGS, state, getEffectiveTickMs, type BuiltType, type PlotState } from '../game/state'
import { bindSlot, makeSlotImage } from '../ui/slotFactory'
import { outlineIcon } from '../ui/iconOutline'
import type { SlotVisual } from './InteriorTypes'

export interface ProducerInteriorHandle {
  slotVisuals: SlotVisual[]
  update: () => void
}

export function buildProducerInterior(
  scene: Phaser.Scene,
  buildingType: BuiltType,
  plot: PlotState,
  centerX: number,
  centerY: number,
  container?: Phaser.GameObjects.Container,
): ProducerInteriorHandle {
  const def = BUILDINGS[buildingType]
  if (!def.producesItem) {
    return { slotVisuals: [], update: () => {} }
  }

  const SLOT = 48
  const GAP = 16
  const SYMBOL = 16
  const layoutW = SLOT * 2 + GAP * 2 + SYMBOL

  const startX = centerX - layoutW / 2
  const buildingX = startX + SLOT / 2
  const arrowX = buildingX + SLOT / 2 + GAP + SYMBOL / 2
  const outputX = arrowX + SYMBOL / 2 + GAP + SLOT / 2

  const buildingSlotBg = scene.add.image(buildingX, centerY, 'menu-slot').setTint(COLORS.slotBg)
  const buildingSprite = outlineIcon(scene.add.sprite(buildingX, centerY, buildingType).setScale(2))
  const producerArrow = scene.add.sprite(arrowX, centerY, 'arrow_right').setScale(2)
  container?.add([buildingSlotBg, buildingSprite, producerArrow])

  const getStack = () => plot.output
  const slotImg = makeSlotImage(scene, { x: outputX, y: centerY, peek: getStack, tooltipOffsetY: -38 })
  container?.add(slotImg)
  const slotVisual: SlotVisual = {
    x: outputX, y: centerY, getStack,
    icon: null, count: null, lastType: null, lastCount: 0,
    container,
  }
  bindSlot(scene, slotImg, { container: { kind: 'plot-output', plotId: plot.id }, index: 0 })

  const update = () => {
    if (!def.itemTickMs) return
    const effectiveMs = getEffectiveTickMs(def.itemTickMs, plot.level)
    const frac = ((state.gameTime - plot.lastItemTickAt) % effectiveMs) / effectiveMs
    const r = Math.floor(Phaser.Math.Linear(0x55, 0xFF, frac))
    const g = Math.floor(Phaser.Math.Linear(0x4a, 0xD7, frac))
    const b = Math.floor(Phaser.Math.Linear(0x3e, 0x00, frac))
    producerArrow.setTint((r << 16) | (g << 8) | b)
  }

  return { slotVisuals: [slotVisual], update }
}
