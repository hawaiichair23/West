import Phaser from 'phaser'
import type { Overworld } from '../scenes/Overworld'
import { MENU_BACKDROP_FILE } from '../scenes/MenuScene'
import { isTransitioning } from './sceneFlow'

const CAPTURE_HIDDEN_SCENES = ['MenuScene', 'UI']

export function captureBackdrop(game: Phaser.Game): string {
  const sm = game.scene
  if (!sm.isActive('MenuScene') || !sm.isPaused('Overworld')) return 'open the menu over a world first (ESC in game)'
  if (isTransitioning(game)) return 'wait for the transition to finish'

  const restoreWorld = (sm.getScene('Overworld') as Overworld).hideForCapture()
  const scenes = CAPTURE_HIDDEN_SCENES
    .map(key => sm.getScene(key))
    .filter((scene): scene is Phaser.Scene => scene !== null)
  const wasVisible = scenes.map(scene => scene.sys.settings.visible)
  for (const scene of scenes) scene.sys.setVisible(false)

  game.renderer.snapshotArea(0, 0, game.canvas.width, game.canvas.height, (snapshot) => {
    restoreWorld()
    scenes.forEach((scene, i) => scene.sys.setVisible(wasVisible[i]))
    if (!(snapshot instanceof HTMLImageElement)) return
    const link = document.createElement('a')
    link.href = snapshot.src
    link.download = MENU_BACKDROP_FILE
    link.click()
  })
  return `capturing ${game.canvas.width}x${game.canvas.height}`
}
