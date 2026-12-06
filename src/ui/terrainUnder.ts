import Phaser from 'phaser'
import { state, Terrain } from '../game/state'

export function isGrassAtScreen(manager: Phaser.Scenes.SceneManager, sx: number, sy: number): boolean {
  if (manager.isActive('Interior') || manager.isPaused('Interior')) return false
  const overworld = manager.getScene('Overworld') as Phaser.Scene | null
  const cam = overworld?.cameras?.main
  if (!cam) return false
  const w = cam.getWorldPoint(sx, sy)
  return state.terrainAt(w.x, w.y) === Terrain.Grass
}
