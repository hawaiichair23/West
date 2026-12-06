import Phaser from 'phaser'
import { COLORS, FONT } from '../colors'
import { state, type PlotState } from '../game/state'
import { ensureSmelt, type SmeltingConfig } from '../game/smelting'
import { bindSlot, makeSlotImage } from '../ui/slotFactory'
import type { SlotVisual } from './InteriorTypes'

export interface SmelterInteriorHandle {
  slotVisuals: SlotVisual[]
  update: () => void
}

export function buildSmelterInterior(
  scene: Phaser.Scene,
  plot: PlotState,
  cfg: SmeltingConfig,
  centerX: number,
  centerY: number,
  container?: Phaser.GameObjects.Container,
): SmelterInteriorHandle {
  const smelt = ensureSmelt(plot)

  const SLOT = 48
  const VERT_GAP = 40
  const HORIZ_GAP = 16
  const OUTPUT_SLOT_GAP = SLOT + 8

  const extraOutputWidth = (smelt.outputs.length - 1) * OUTPUT_SLOT_GAP
  const leftShift = extraOutputWidth / 2

  const oreX = centerX - SLOT / 2 - HORIZ_GAP / 2 - leftShift
  const oreY = centerY - SLOT / 2 - VERT_GAP / 2

  const fuelX = oreX
  const fuelY = centerY + SLOT / 2 + VERT_GAP / 2

  const outputX = centerX + SLOT / 2 + HORIZ_GAP / 2 + HORIZ_GAP + SLOT / 2
  const outputY = centerY

  const arrowX = (oreX + (outputX - leftShift)) / 2
  const arrowY = outputY

  const oreLabelY = oreY - SLOT / 2 - 12
  const fuelLabelY = fuelY - SLOT / 2 - 12
  const fuelLabel = scene.add.bitmapText(fuelX, fuelLabelY, 'mainSmall', 'Fuel', FONT.desc)
    .setOrigin(0.5, 0.5).setTint(COLORS.uiText)
  const oreLabel = scene.add.bitmapText(oreX, oreLabelY, 'mainSmall', cfg.inputLabel, FONT.desc)
    .setOrigin(0.5, 0.5).setTint(COLORS.uiText)
  container?.add([fuelLabel, oreLabel])

  const arrow = scene.add.sprite(arrowX, arrowY, 'arrow_right').setScale(2)
  container?.add(arrow)

  const progressBarW = SLOT
  const progressBarH = 6
  const progressBarY = oreY + SLOT / 2 + 8
  const progressBg = scene.add.rectangle(oreX, progressBarY, progressBarW, progressBarH, 0x333333)
  const progressFill = scene.add.rectangle(
    oreX - progressBarW / 2, progressBarY, 0, progressBarH, 0x4488CC,
  ).setOrigin(0, 0.5)
  container?.add([progressBg, progressFill])

  const fuelBarW = 6
  const fuelBarTop = oreY - SLOT / 2
  const fuelBarBottom = fuelY + SLOT / 2
  const fuelBarH = fuelBarBottom - fuelBarTop
  const fuelBarX = oreX - SLOT / 2 - 12
  const fuelBarBg = scene.add.rectangle(fuelBarX, fuelBarTop + fuelBarH / 2, fuelBarW, fuelBarH, 0x333333)
  const FUEL_BAR_COLOR = '#d32038'
  const fuelBarFill = scene.add.rectangle(fuelBarX, fuelBarBottom, fuelBarW, 0, parseInt(FUEL_BAR_COLOR.slice(1), 16))
  container?.add([fuelBarBg, fuelBarFill])

  const slotVisuals: SlotVisual[] = []
  const getFuel = () => smelt.fuel ?? null
  const getOre = () => smelt.input ?? null

  const fuelSlotImg = makeSlotImage(scene, { x: fuelX, y: fuelY, peek: getFuel, tooltipOffsetY: -44 })
  const oreSlotImg = makeSlotImage(scene, { x: oreX, y: oreY, peek: getOre, tooltipOffsetY: -44 })
  container?.add([fuelSlotImg, oreSlotImg])
  bindSlot(scene, fuelSlotImg, { container: { kind: 'smelt-fuel', plotId: plot.id }, index: 0 })
  bindSlot(scene, oreSlotImg, { container: { kind: 'smelt-ore', plotId: plot.id }, index: 0 })

  slotVisuals.push(
    { x: fuelX, y: fuelY, getStack: getFuel, icon: null, count: null, lastType: null, lastCount: 0, container },
    { x: oreX, y: oreY, getStack: getOre, icon: null, count: null, lastType: null, lastCount: 0, container },
  )

  const outputCount = smelt.outputs.length
  const outputLeftX = outputX - ((outputCount - 1) * OUTPUT_SLOT_GAP) / 2
  for (let i = 0; i < outputCount; i++) {
    const sx = outputLeftX + i * OUTPUT_SLOT_GAP
    const getSlot = () => smelt.outputs[i] ?? null
    const slotImg = makeSlotImage(scene, { x: sx, y: outputY, peek: getSlot, tooltipOffsetY: -44 })
    container?.add(slotImg)
    bindSlot(scene, slotImg, { container: { kind: 'smelt-output', plotId: plot.id }, index: i })
    slotVisuals.push({ x: sx, y: outputY, getStack: getSlot, icon: null, count: null, lastType: null, lastCount: 0, container })
  }

  const update = () => {
    const now = state.gameTime

    if (smelt.cycleEndAt > 0 && getOre() && getFuel()) {
      const remaining = smelt.cycleEndAt - now
      const frac = Math.min(1, 1 - Math.max(0, remaining / cfg.cycleDurationMs))
      progressFill.width = progressBarW * frac
      const r = Math.floor(Phaser.Math.Linear(0x55, 0xFF, frac))
      const g = Math.floor(Phaser.Math.Linear(0x4a, 0x6A, frac))
      const b = Math.floor(Phaser.Math.Linear(0x3e, 0x1A, frac))
      arrow.setTint((r << 16) | (g << 8) | b)
    } else {
      progressFill.width = 0
      arrow.clearTint()
    }

    if (smelt.burnEndAt > now && smelt.burnDuration > 0) {
      const remaining = smelt.burnEndAt - now
      const frac = Math.max(0, remaining / smelt.burnDuration)
      const fillH = fuelBarH * frac
      fuelBarFill.setSize(fuelBarW, fillH)
      fuelBarFill.setPosition(fuelBarX, fuelBarBottom - fillH / 2)
    } else {
      fuelBarFill.setSize(fuelBarW, 0)
    }
  }

  return { slotVisuals, update }
}
