import Phaser from 'phaser'
import { COLORS, FONT } from '../colors'
import { getLocalPlayer, type PlotState } from '../game/state'
import type { EntityId } from '../game/sharedState'
import { registerGrabbable } from '../ui/hover'
import { PLOT_SIZE } from './plotConstants'
import { ITEMS } from '../items/types'

export interface PlotView {
  x: number
  y: number
  square: Phaser.GameObjects.Rectangle
  priceTag: Phaser.GameObjects.BitmapText
  building: Phaser.GameObjects.Sprite | null
  nameLabel: Phaser.GameObjects.Container | null
  shown: string | null
}

export interface PlotClickDeps {
  onPipeClick: (wx: number, wy: number) => void
  onDestroyPlot: (wx: number, wy: number) => boolean
}

export function attachPlotView(
  scene: Phaser.Scene,
  plot: PlotState,
  plotViews: Map<EntityId, PlotView>,
  deps: PlotClickDeps,
): PlotView {
  const { x, y } = plot
  const preBuilt = plot.built !== 'empty'

  const rect = scene.add.rectangle(x, y, PLOT_SIZE, PLOT_SIZE, COLORS.plotFill)
    .setStrokeStyle(2, COLORS.plotBorder)
    .setInteractive()
  registerGrabbable(rect)

  const priceTag = scene.add.bitmapText(x, y, 'main', '$', FONT.cost)
    .setOrigin(0.5, 0.5)
    .setTint(COLORS.plotPriceTag)
    .setVisible(!preBuilt)

  const view: PlotView = { x, y, square: rect, priceTag, building: null, nameLabel: null, shown: null }
  plotViews.set(plot.id, view)

  rect.on('pointerdown', (p: Phaser.Input.Pointer, _lx: number, _ly: number, ev: Phaser.Types.Input.EventData) => {
    const player = getLocalPlayer()
    const heldType = player.inventory[player.selectedInventorySlot]?.type

    if (heldType === 'pipe' && p.leftButtonDown() && plot.built !== 'empty') {
      ev.stopPropagation()
      deps.onPipeClick(p.worldX, p.worldY)
      return
    }

    const heldDef = heldType ? ITEMS[heldType] : null
    if (heldDef && (heldDef.chopping != null || heldDef.mining != null)) {
      if (deps.onDestroyPlot(p.worldX, p.worldY)) return
    }
    if (!p.leftButtonDown()) return
    ev.stopPropagation()
    if (plot.built === 'empty') {
      scene.registry.events.emit('open-build-menu', plot.id)
    }
  })

  return view
}
