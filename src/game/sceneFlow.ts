import Phaser from 'phaser'
import { state } from './state'
import { localState } from './localState'
import { sharedState } from './sharedState'
import { listWorlds, loadWorld, saveWorld } from './save'
import { localRoomScene, pauseRooms, removeAllRooms, resumeRooms } from './rooms'
import { currentRole, isSimulating } from './net/session'

import { populateInitialState } from '../world/gen'
import { Overworld } from '../scenes/Overworld'
import { UI } from '../scenes/UI'
import { Interior } from '../scenes/Interior'
import { DitherTransition, DITHER_SCENE_KEY } from '../scenes/DitherTransition'
import type { MenuScene } from '../scenes/MenuScene'

function transition(game: Phaser.Game): DitherTransition {
  return game.scene.getScene(DITHER_SCENE_KEY) as DitherTransition
}

function menuCamera(game: Phaser.Game): Phaser.Cameras.Scene2D.Camera {
  return (game.scene.getScene('MenuScene') as MenuScene).uiCamera
}

export function switchMenuScreen(game: Phaser.Game, swap: () => void) {
  const fx = transition(game)
  fx.maskOut(menuCamera(game), () => {
    swap()
    fx.maskIn(menuCamera(game))
  })
}

export function dismissMenuOverlay(game: Phaser.Game, camera: Phaser.Cameras.Scene2D.Camera, onHidden: () => void) {
  transition(game).maskOut(camera, onHidden)
}

export function ditherSwap(game: Phaser.Game, swap: () => void) {
  const fx = transition(game)
  fx.cover(() => {
    swap()
    fx.reveal()
  })
}

function setSceneInput(game: Phaser.Game, key: string, enabled: boolean) {
  const scene = game.scene.getScene(key)
  if (scene?.input) scene.input.enabled = enabled
  if (scene?.input?.keyboard) scene.input.keyboard.enabled = enabled
}

function activeUiCamera(game: Phaser.Game): Phaser.Cameras.Scene2D.Camera | undefined {
  return game.scene.isActive('UI') ? game.scene.getScene('UI').cameras.main : undefined
}

function revealUiForResume(game: Phaser.Game): Phaser.Cameras.Scene2D.Camera | undefined {
  const sm = game.scene
  if (!sm.isSleeping('UI')) return undefined
  sm.wake('UI')
  setSceneInput(game, 'UI', false)
  return sm.getScene('UI').cameras.main
}

function restoreSlot(slotId: string): boolean {
  const loaded = loadWorld(slotId)
  if (!loaded) return false
  if (loaded.hadSnapshot) {
    state.worldSeed = loaded.slot.worldSeed
    state.worldSettings = loaded.slot.settings
    if (!sharedState.enemiesEnabled()) sharedState.clearHostiles()
  } else {
    populateInitialState(loaded.slot.worldSeed, loaded.slot.settings)
  }
  sharedState.worldName = loaded.slot.name
  return true
}

function pauseToMenu(game: Phaser.Game) {
  const sm = game.scene
  const slotId = localState.currentSlotId
  if (slotId && isSimulating()) saveWorld(slotId)
  localState.menuPreview = true
  localState.pausedSlotId = slotId
  setSceneInput(game, 'Overworld', false)
  setSceneInput(game, 'UI', false)
  setSceneInput(game, 'Interior', false)
  setRoomInput(game, false)
  if (currentRole() === 'offline') pauseWorldBehindMenu(game)
  sm.start('MenuScene', { justSaved: slotId !== null })
}

function setRoomInput(game: Phaser.Game, enabled: boolean) {
  const room = localRoomScene(game)
  if (room) setSceneInput(game, room.scene.key, enabled)
}

export function pauseWorldBehindMenu(game: Phaser.Game) {
  const sm = game.scene
  if (!sm.isActive('Overworld')) return
  if (sm.isActive('Interior')) sm.pause('Interior')
  pauseRooms(game)
  sm.pause('Overworld')
}

function worldBehindMenu(game: Phaser.Game): boolean {
  const sm = game.scene
  if (currentRole() !== 'offline') return sm.isActive('Overworld')
  return sm.isPaused('Overworld') && localState.currentSlotId !== null
}

function resumeFromMenu(game: Phaser.Game) {
  const sm = game.scene
  localState.menuPreview = false
  localState.pausedSlotId = null
  setSceneInput(game, 'Overworld', true)
  sm.resume('Overworld')
  if (sm.isSleeping('UI')) sm.wake('UI')
  else if (!sm.isActive('UI')) sm.start('UI')
  setSceneInput(game, 'UI', true)
  if (sm.isPaused('Interior')) sm.resume('Interior')
  setSceneInput(game, 'Interior', true)
  resumeRooms(game)
  setRoomInput(game, true)
  sm.stop('MenuScene')
}

export function presentMenuBackground(game: Phaser.Game, addBackdrop: () => void) {
  const sm = game.scene
  const fx = transition(game)
  if (sm.isActive('Overworld') || sm.isPaused('Overworld')) {
    sm.sendToBack('Overworld')
    sm.bringToTop('MenuScene')
    sm.bringToTop(DITHER_SCENE_KEY)
    return
  }
  const last = listWorlds()[0]
  if (!last || !restoreSlot(last.id)) {
    addBackdrop()
    sm.bringToTop(DITHER_SCENE_KEY)
    fx.reveal()
    return
  }
  localState.menuPreview = true
  localState.pausedSlotId = last.id
  sm.start('Overworld')
  sm.sendToBack('Overworld')
  sm.bringToTop('MenuScene')
  sm.bringToTop(DITHER_SCENE_KEY)
  setSceneInput(game, 'Overworld', false)
  whenOverworldViewReady(game, () => {
    sm.pause('Overworld')
    fx.reveal()
  })
}

function whenOverworldViewReady(game: Phaser.Game, onReady: () => void) {
  const ow = game.scene.getScene('Overworld') as Overworld
  const check = () => {
    if (!ow.isViewReady()) return
    ow.events.off(Phaser.Scenes.Events.POST_UPDATE, check)
    onReady()
  }
  const watch = () => ow.events.on(Phaser.Scenes.Events.POST_UPDATE, check)
  if (ow.sys.settings.status === Phaser.Scenes.RUNNING) watch()
  else ow.events.once(Phaser.Scenes.Events.CREATE, watch)
}

export function isTransitioning(game: Phaser.Game): boolean {
  return transition(game).isBusy()
}

export function toggleMenu(game: Phaser.Game) {
  const fx = transition(game)
  if (fx.isBusy()) return
  const sm = game.scene
  if (sm.isActive('MenuScene')) {
    if (!worldBehindMenu(game)) return
    fx.maskOut(menuCamera(game), () => resumeFromMenu(game), revealUiForResume(game))
    return
  }
  if (!sm.isActive('Overworld')) return
  const hudCamera = activeUiCamera(game)
  pauseToMenu(game)
  fx.maskIn(menuCamera(game), () => { if (sm.isActive('UI')) sm.sleep('UI') }, hudCamera)
}

export function playWorld(game: Phaser.Game, slotId: string, onReady: () => void) {
  if (slotId === localState.pausedSlotId && worldBehindMenu(game)) {
    transition(game).maskOut(menuCamera(game), () => {
      localState.currentSlotId = slotId
      resumeFromMenu(game)
      onReady()
    }, revealUiForResume(game))
    return
  }
  loadIntoOverworld(game, () => {
    if (!restoreSlot(slotId)) return false
    localState.currentSlotId = slotId
    return true
  }, onReady)
}

export function enterJoinedWorld(game: Phaser.Game) {
  loadIntoOverworld(game, () => {
    localState.currentSlotId = null
    return true
  }, () => {})
}

export function exitToMenu(game: Phaser.Game, notice: string | null) {
  const fx = transition(game)
  fx.cover(() => {
    const sm = game.scene
    removeAllRooms(game)
    sm.remove('UI')
    sm.remove('Interior')
    sm.remove('Overworld')
    sm.add('Interior', Interior, false)
    sm.add('Overworld', Overworld, false)
    sm.add('UI', UI, false)
    state.resetAll()
    localState.menuPreview = false
    localState.pausedSlotId = null
    localState.currentSlotId = null
    sm.start('MenuScene', { notice })
    sm.bringToTop(DITHER_SCENE_KEY)
  })
}

export function loadIntoOverworld(game: Phaser.Game, prepare: () => boolean, onReady: () => void) {
  const fx = transition(game)
  fx.cover(() => {
    if (!prepare()) {
      fx.reveal()
      return
    }
    onReady()

    localState.menuPreview = false
    localState.pausedSlotId = null
    const sm = game.scene
    removeAllRooms(game)
    sm.remove('UI')
    sm.remove('Interior')
    sm.remove('Overworld')
    sm.add('Interior', Interior, false)
    sm.add('Overworld', Overworld, true)
    sm.add('UI', UI, false)
    sm.stop('MenuScene')
    sm.bringToTop(DITHER_SCENE_KEY)
    whenOverworldViewReady(game, () => fx.reveal())
  })
}

export function playTestTransition(game: Phaser.Game, peak: number) {
  const fx = transition(game)
  if (fx.isBusy()) return false
  fx.pulse(peak, () => {})
  return true
}
