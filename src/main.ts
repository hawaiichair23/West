import Phaser from 'phaser'
import OutlineFilterPlugin from 'phaser4-rex-plugins/plugins/outlinefilter-plugin.js'
import './style.css'
import { MenuScene } from './scenes/MenuScene'
import { Overworld } from './scenes/Overworld'
import { UI } from './scenes/UI'
import { Interior } from './scenes/Interior'
import { DitherTransition, DITHER_CONFIG, DITHER_SCENE_KEY, type DitherConfig } from './scenes/DitherTransition'
import { state } from './game/state'
import { BASE_VIEW_W, BASE_VIEW_H } from './game/interiors'
import { getLocalPlayer, getPlayers, addPeer, removePeer } from './game/playerState'
import { ITEMS, type ItemType } from './items/types'
import { toggleMenu, playTestTransition } from './game/sceneFlow'
import { currentRole } from './game/net/session'
import { shutdownNetworking } from './game/net/play'

import { captureBackdrop } from './game/backdropCapture'
import { devFlags, isDevFlagName, setDevFlag } from './game/devFlags'
import { COLORS, hexColor } from './colors'

import { spawnTumbleweed } from './world/tumbleweed'
import { nearestStandingRock } from './world/rocks'
import { spawnBigTree } from './world/bigTree'
import { submitIntent } from './game/intents'

// Kick off the Polaris web font load up front so it's ready before any
// dialogue text renders (avoids a fallback-font flash on first use).
document.fonts.load('16px Polaris')
// Retrogression is used for the main-menu WEST logo. Preload for the same
// reason — the menu shows on first paint and we don't want a flash.
document.fonts.load('160px Retrogression')


const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: BASE_VIEW_W,
  height: BASE_VIEW_H,
  pixelArt: true,
  backgroundColor: hexColor(COLORS.uiBarBg),
  scale: {
    mode: Phaser.Scale.RESIZE,
  },
  physics: {
    default: 'matter',
    matter: {
      gravity: { x: 0, y: 0 },
      enableSleeping: true,
      constraintIterations: 1,
    },
  },
  scene: [MenuScene, Overworld, UI, Interior, DitherTransition],
  plugins: {
    global: [{
      key: 'rexOutlineFilter',
      plugin: OutlineFilterPlugin,
      start: true,
    }],
  },
})
// right-click is used to pick up half a stack — suppress the browser menu
game.input.mouse?.disableContextMenu()

// Phaser's auto modes can miss bounds changes when the window moves between
// monitors or enters/leaves fullscreen (known scale-manager regression).
// updateBounds() forces a re-measure of the parent so the canvas rescales.
window.addEventListener('resize', () => game.scale.updateBounds())
document.addEventListener('fullscreenchange', () => game.scale.updateBounds())

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (currentRole() === 'offline') game.loop.sleep()
    return
  }
  if (game.loop.running) game.loop.resetDelta()
  else game.loop.wake()
})

window.addEventListener('pagehide', shutdownNetworking)



window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggleMenu(game)
})

declare global {
  interface Window {
    gold: (n: number) => string
    health: (n: number) => string
    speed: (n: number) => string
    playerSpeed: (n?: number) => string
    players: () => string
    getItem: (name: string, count?: number) => string
    spawnItem: (name: string, x?: number, y?: number) => string
    growWorld: (direction: string, amount: number) => string
    fps: () => string
    devFlag: (name: string, value: boolean) => string
    grid: (on?: boolean) => string
    god: (on?: boolean) => string
    bigTree: (x?: number, y?: number, seed?: number) => string

    dither: (key?: string, value?: number) => string
    ditherTest: (peak?: number) => string
    captureBackdrop: () => string
    spawnPeer: (id: string, x: number, y: number) => string
    unspawnPeer: (id: string) => string
    spawnBot: (id: string, x?: number, y?: number) => string
    sendBotToMine: (id: string) => string
    dumpWalls: (minX?: number, minY?: number, maxX?: number, maxY?: number) => string
  }
}

window.dumpWalls = (minX = -Infinity, minY = -Infinity, maxX = Infinity, maxY = Infinity) => {
  const lines: string[] = []
  for (const p of state.placedPosts) {
    if (p.species !== 'wood_wall') continue
    if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue
    const parts = [`x: ${p.x}`, `y: ${p.y}`, `species: 'wood_wall'`, `protected: true`]
    if (p.diagonal) parts.push(`diagonal: true`)
    if (p.tall) parts.push(`tall: true`)
    if (p.rail) parts.push(`rail: { species: '${p.rail.species}', angle: ${p.rail.angle}, length: ${p.rail.length} }`)
    lines.push(`      { ${parts.join(', ')} },`)
  }
  return lines.join('\n')
}

window.captureBackdrop = () => captureBackdrop(game)

window.dither = (key?: string, value?: number) => {
  if (key === undefined) return JSON.stringify(DITHER_CONFIG)
  if (!(key in DITHER_CONFIG)) return `unknown dither setting "${key}". settings: ${Object.keys(DITHER_CONFIG).join(', ')}`
  if (typeof value !== 'number') return `${key}: ${DITHER_CONFIG[key as keyof DitherConfig]}`
  DITHER_CONFIG[key as keyof DitherConfig] = value
  ;(game.scene.getScene(DITHER_SCENE_KEY) as DitherTransition).applyConfig()
  return JSON.stringify(DITHER_CONFIG)
}

window.ditherTest = (peak = 1) => {
  if (!playTestTransition(game, peak)) return 'transition already running'
  return `playing dither to ${peak}`
}


window.devFlag = (name: string, value: boolean) => {
  if (!isDevFlagName(name)) return `unknown dev flag "${name}". flags: ${Object.keys(devFlags).join(', ')}`
  if (!setDevFlag(name, value)) return 'dev flags only apply in dev builds'
  if (game.scene.isActive('Overworld')) (game.scene.getScene('Overworld') as Overworld).rebakeTerrain()
  return `${name}: ${value}`
}

window.grid = (on = !devFlags.elevationGrid) => window.devFlag('elevationGrid', on)

window.god = (on = !devFlags.godMode) => window.devFlag('godMode', on)

window.bigTree = (x?: number, y?: number, seed?: number) => {
  const overworld = game.scene.getScene('Overworld') as Overworld | undefined
  if (!overworld) return 'Overworld scene not active'
  const pos = x !== undefined && y !== undefined ? { x, y } : overworld.getPlayerPos()
  const s = seed !== undefined ? (seed >>> 0) : (((pos.x & 0xffff) << 16) ^ (pos.y & 0xffff) ^ state.worldSeed) >>> 0
  const tree = spawnBigTree(Math.round(pos.x), Math.round(pos.y), s)
  return `bigTree id ${tree.id} at ${tree.x}, ${tree.y} seed ${s}`
}



// Add n gold to the player's wallet (n can be negative to remove).
window.gold = (n: number) => {
  submitIntent({ kind: 'dev-cheat', cheat: { kind: 'gold', amount: n } })
  return `gold: ${getLocalPlayer().gold}`
}

window.health = (n: number) => {
  submitIntent({ kind: 'dev-cheat', cheat: { kind: 'health', amount: n } })
  return `health: ${getLocalPlayer().health}`
}

// Set the production-tick time multiplier. 1 = normal, 2 = twice as fast,
// 0.5 = half speed. Affects every building's effective tick rate.
window.speed = (n: number) => {
  state.timeMultiplier = n
  return `timeMultiplier: ${state.timeMultiplier}`
}

window.spawnPeer = (id: string, x: number, y: number) => {
  const p = addPeer(id)
  p.playerX = x
  p.playerY = y
  p.playerInWorld = true
  p.interior = null
  p.name = id
  return `spawned peer ${id} at (${x}, ${y})`
}

window.unspawnPeer = (id: string) => {
  return removePeer(id) ? `removed peer ${id}` : `peer ${id} not found`
}

window.spawnBot = (id: string, x?: number, y?: number) => {
  const self = getLocalPlayer()
  const px = x ?? self.playerX + 200
  const py = y ?? self.playerY
  const p = addPeer(id)
  p.playerX = px
  p.playerY = py
  p.playerInWorld = true
  p.interior = null
  p.name = id
  p.isBot = true
  p.inventory[0] = { type: 'pickaxe', count: 1 }
  p.selectedInventorySlot = 0
  return `spawned bot ${id} at (${px}, ${py})`
}

window.sendBotToMine = (id: string) => {
  const p = addPeer(id)
  if (!p.isBot) return `peer ${id} is not a bot`
  const rock = nearestStandingRock(p.playerX, p.playerY)
  if (!rock) return 'no standing rocks found'
  p.sustainedAction = { kind: 'mine', x: rock.x, y: rock.y }
  return `bot ${id} heading to rock at (${rock.x}, ${rock.y})`
}

window.playerSpeed = (n?: number) => {
  const value = (n === undefined || n === null) ? null : n
  submitIntent({ kind: 'dev-cheat', cheat: { kind: 'speed', value } })
  return `playerSpeedOverride: ${value}`
}

window.players = () => JSON.stringify([...getPlayers()].map(([id, p]) => ({
  id,
  name: p.name,
  x: Math.round(p.playerX),
  y: Math.round(p.playerY),
  interior: p.interior,
  playerInWorld: p.playerInWorld,
  mounted: p.mounted,
  selectedInventorySlot: p.selectedInventorySlot,
  playerSpeedOverride: p.playerSpeedOverride,
})), null, 2)

window.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  const self = getLocalPlayer()
  const cur = self.playerSpeedOverride ?? 135
  const next = e.key === 'ArrowUp' ? cur + 200 : Math.max(100, cur - 200)
  submitIntent({ kind: 'dev-cheat', cheat: { kind: 'speed', value: next } })
  console.log(`playerSpeed: ${next}`)
})

window.getItem = (name: string, count = 1) => {
  const ALIASES: Record<string, string> = {
    sapling: 'cottonwood_sapling',
  }
  name = ALIASES[name] ?? name
  if (!(name in ITEMS)) {
    return `unknown item "${name}". valid: ${Object.keys(ITEMS).join(', ')}`
  }
  if (!submitIntent({ kind: 'dev-cheat', cheat: { kind: 'item', type: name as ItemType, count } })) return `no room for ${name}`
  return `sent ${count} ${name}`
}

const TUMBLEWEED_PLAYER_OFFSET_X = 200

interface SpawnEntry {
  spawn: (overworld: Overworld, x: number, y: number) => void
  defaultPos?: (overworld: Overworld) => { x: number; y: number }
}

const SPAWNABLE: Record<string, SpawnEntry> = {
  horse: { spawn: (ow, x, y) => ow.spawnHonse(x, y) },
  honse: { spawn: (ow, x, y) => ow.spawnHonse(x, y) },
  rock: { spawn: (ow, x, y) => ow.spawnRockFormation(x, y) },
  crate: { spawn: (ow, x, y) => ow.spawnCrate(x, y) },
  coyote: { spawn: (ow, x, y) => ow.spawnCoyote(x, y) },
  bandit: { spawn: (ow, x, y) => ow.spawnBandit(x, y) },
  tumbleweed: {
    spawn: (ow, x, y) => spawnTumbleweed(ow, x, y, true),
    defaultPos: (ow) => {
      const p = ow.getPlayerPos()
      return { x: p.x - TUMBLEWEED_PLAYER_OFFSET_X, y: p.y }
    },
  },
}

window.spawnItem = (name: string, x?: number, y?: number) => {
  const overworld = game.scene.getScene('Overworld') as Overworld | undefined
  if (!overworld) return 'Overworld scene not active'
  const entry = SPAWNABLE[name]
  if (!entry) return `can't spawn "${name}". spawnable: ${Object.keys(SPAWNABLE).join(', ')}`
  const pos = x !== undefined && y !== undefined ? { x, y } : entry.defaultPos?.(overworld)
  if (!pos) return `${name} needs coords: spawnItem("${name}", x, y)`
  entry.spawn(overworld, pos.x, pos.y)
  return `spawned ${name} at ${Math.round(pos.x)}, ${Math.round(pos.y)}`
}

// Grow the world outward in one direction by `amount` pixels. The new land is
// left bare (no scenery yet). Existing content keeps its world position.
// growWorld("west", 2000)
window.growWorld = (direction: string, amount: number) => {
  const dirs = ['west', 'east', 'north', 'south']
  if (!dirs.includes(direction)) {
    return `unknown direction "${direction}". valid: ${dirs.join(', ')}`
  }
  if (typeof amount !== 'number' || amount <= 0) {
    return 'amount must be a positive number of pixels, e.g. growWorld("west", 2000)'
  }
  const overworld = game.scene.getScene('Overworld') as Overworld | undefined
  if (!overworld) return 'Overworld scene not active'
  const added = overworld.devGrowWorld(direction as 'west' | 'east' | 'north' | 'south', amount)
  const b = state.worldBounds
  return `grew ${direction} by ${added}px — world is now ${b.width}×${b.height} (origin ${b.minX}, ${b.minY})`
}

// Report the game loop's actual framerate plus the number of live display
// objects in the Overworld. If FPS drops as the object count climbs (e.g. after
// growing the world), that points at per-frame work scaling with object count.
window.fps = () => {
  const overworld = game.scene.getScene('Overworld') as Overworld | undefined
  const fps = game.loop.actualFps.toFixed(1)
  if (!overworld) return `${fps} fps (Overworld scene not active)`
  const objects = overworld.children.length
  const counts: Record<string, number> = {}
  overworld.children.each((child: any) => {
    let key = child.texture?.key ?? child.type ?? child.constructor?.name ?? 'unknown'
    if (key === 'Container') {
      const n = child.list?.length ?? 0
      const firstChild = child.list?.[0]
      const childTex = firstChild?.texture?.key ?? firstChild?.type ?? '?'
      key = `Container(${n}x ${childTex})`
    }
    counts[key] = (counts[key] || 0) + 1
  })
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1])
  const top = sorted.slice(0, 20).map(([k, v]) => `  ${v} ${k}`).join('\n')
  const result = `${fps} fps · ${objects} objects\n${top}`
  console.log(result)
  return result
}
