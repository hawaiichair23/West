import Phaser from 'phaser'
import { COLORS, FONT } from '../colors'
import { deedCells } from './plots'
import { PLOT_SIZE } from './plotConstants'

let ghostRT: Phaser.GameObjects.RenderTexture | null = null
let ghostRect: Phaser.GameObjects.Rectangle | null = null
let ghostTag: Phaser.GameObjects.BitmapText | null = null

export function drawDeedGhost(scene: Phaser.Scene, centerX: number, centerY: number, cols: number, rows: number, placeable: boolean) {
  const cam = scene.cameras.main
  const view = cam.worldView
  if (!ghostRT) {
    ghostRT = scene.add.renderTexture(view.x, view.y, view.width, view.height)
      .setOrigin(0, 0)
      .setAlpha(0.5)
      .setDepth(900000)
  }
  if (!ghostRect) {
    ghostRect = scene.add.rectangle(0, 0, PLOT_SIZE, PLOT_SIZE).setOrigin(0.5, 0.5).setVisible(false)
  }
  if (!ghostTag) {
    ghostTag = scene.add.bitmapText(0, 0, 'main', '$', FONT.cost)
      .setOrigin(0.5, 0.5)
      .setTint(COLORS.plotPriceTag)
      .setVisible(false)
  }
  if (ghostRT.width !== view.width || ghostRT.height !== view.height) ghostRT.setSize(view.width, view.height)
  ghostRT.setPosition(view.x, view.y)
  ghostRT.clear()
  ghostRect.setFillStyle(placeable ? COLORS.plotFill : 0xcc3333)
  ghostRect.setStrokeStyle(2, placeable ? COLORS.plotBorder : 0x882222)
  for (const cell of deedCells(centerX, centerY, cols, rows)) {
    ghostRT.draw(ghostRect, cell.x - view.x, cell.y - view.y)
    ghostRT.draw(ghostTag, cell.x - view.x, cell.y - view.y)
  }
  ghostRT.render()
}

export function clearDeedGhost() {
  if (ghostRT) { ghostRT.destroy(); ghostRT = null }
  if (ghostRect) { ghostRect.destroy(); ghostRect = null }
  if (ghostTag) { ghostTag.destroy(); ghostTag = null }
}
