import Phaser from 'phaser'
import { COLORS } from '../colors'
import { state, BUILDINGS, getEffectiveTickMs, type PlotState } from '../game/state'
import type { ItemStack } from '../items/types'
import { previewCraft } from '../items/recipes'
import { submitIntent } from '../game/intents'
import { bindSlot, makeSlotImage } from '../ui/slotFactory'
import type { SlotVisual } from './InteriorTypes'

export interface WorkshopInteriorHandle {
  slotVisuals: SlotVisual[]
  update: () => void
}

export function buildWorkshopInterior(
  scene: Phaser.Scene,
  plot: PlotState,
  centerX: number,
  centerY: number,
  container?: Phaser.GameObjects.Container,
): WorkshopInteriorHandle {
  const slotVisuals: SlotVisual[] = []

  const isL2 = plot.level >= 2

  const SLOT = 48
  const GAP = 16
  const SYMBOL = 16

  let inputPositions: { x: number; y: number }[]
  let arrowX: number
  let outputX: number

  if (isL2) {
    const GRID_GAP = 4
    const gridW = SLOT * 2 + GRID_GAP
    const layoutW = gridW + GAP + SYMBOL + GAP + SLOT
    const startX = centerX - layoutW / 2
    const colL = startX + SLOT / 2
    const colR = colL + SLOT + GRID_GAP
    const rowT = centerY - (SLOT + GRID_GAP) / 2
    const rowB = centerY + (SLOT + GRID_GAP) / 2
    inputPositions = [
      { x: colL, y: rowT }, { x: colR, y: rowT },
      { x: colL, y: rowB }, { x: colR, y: rowB },
    ]
    arrowX = colR + SLOT / 2 + GAP + SYMBOL / 2
    outputX = arrowX + SYMBOL / 2 + GAP + SLOT / 2
  } else {
    const layoutW = SLOT * 3 + (GAP + SYMBOL + GAP) * 2
    const startX = centerX - layoutW / 2
    const slot1X = startX + SLOT / 2
    const plusX = slot1X + SLOT / 2 + GAP + SYMBOL / 2
    const slot2X = plusX + SYMBOL / 2 + GAP + SLOT / 2
    arrowX = slot2X + SLOT / 2 + GAP + SYMBOL / 2
    outputX = arrowX + SYMBOL / 2 + GAP + SLOT / 2
    inputPositions = [{ x: slot1X, y: centerY }, { x: slot2X, y: centerY }]
    const plusText = scene.add.bitmapText(plusX, centerY + 4, 'main', '+', 24).setOrigin(0.5, 0.5).setTint(COLORS.craftSymbol)
    container?.add(plusText)
  }

  const arrowSprite = scene.add.sprite(arrowX, centerY, 'arrow_right').setScale(2).setTint(COLORS.craftSymbol)
  container?.add(arrowSprite)

  for (let i = 0; i < inputPositions.length; i++) {
    const { x, y } = inputPositions[i]
    const getStack = () => plot.craftInputs?.[i] ?? null
    const slotImg = makeSlotImage(scene, { x, y, peek: getStack, tooltipOffsetY: -38 })
    container?.add(slotImg)
    slotVisuals.push({ x, y, getStack, icon: null, count: null, lastType: null, lastCount: 0, container })
    bindSlot(scene, slotImg, { container: { kind: 'craft-input', plotId: plot.id }, index: i })
  }

  {
    const getStack = (): ItemStack | null => plot.autoCraft ? plot.craftOutput ?? null : plot.craftOutput ?? previewCraft(plot)
    const slotImg = makeSlotImage(scene, { x: outputX, y: centerY, peek: getStack, tooltipOffsetY: -38 })
    container?.add(slotImg)
    slotVisuals.push({ x: outputX, y: centerY, getStack, icon: null, count: null, lastType: null, lastCount: 0, container })
    bindSlot(scene, slotImg, { container: { kind: 'craft-output', plotId: plot.id }, index: 0 })
  }

  const toggleX = outputX
  const toggleY = centerY + SLOT / 2 + GAP + SLOT / 2
  const autoBtn = scene.add.image(toggleX, toggleY, 'menu-slot').setInteractive()
  container?.add(autoBtn)
  const autoLabel = scene.add.bitmapText(toggleX, toggleY, 'mainSmall', 'AUTO', 14)
    .setOrigin(0.5, 0.5)
  container?.add(autoLabel)
  autoBtn.on('pointerdown', (p: Phaser.Input.Pointer, _lx: number, _ly: number, ev: Phaser.Types.Input.EventData) => {
    if (!p.leftButtonDown()) return
    ev.stopPropagation()
    submitIntent({ kind: 'toggle-autocraft', plotId: plot.id })
  })

  const update = () => {
    const autoTint = plot.autoCraft ? COLORS.white : COLORS.menuDisabled
    autoBtn.setTint(autoTint)
    autoLabel.setTint(autoTint)
    if (!plot.autoCraft) { arrowSprite.setTint(COLORS.craftSymbol); return }

    const preview = previewCraft(plot)
    let active = preview !== null
    if (active && preview) {
      const out = plot.craftOutput
      if (out && out.type !== preview.type) active = false
    }
    if (!active) { arrowSprite.setTint(COLORS.craftSymbol); return }

    const craftMs = getEffectiveTickMs(BUILDINGS.workshop.tickMs, plot.level)
    const frac = ((state.gameTime - plot.lastItemTickAt) % craftMs) / craftMs
    const r = Math.floor(Phaser.Math.Linear(0x55, 0xFF, frac))
    const g = Math.floor(Phaser.Math.Linear(0x4a, 0xD7, frac))
    const b = Math.floor(Phaser.Math.Linear(0x3e, 0x00, frac))
    arrowSprite.setTint((r << 16) | (g << 8) | b)
  }

  return { slotVisuals, update }
}
