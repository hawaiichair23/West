import Phaser from 'phaser'
import { loadSprites, spriteToTexture } from '../sprites/loader'
import { spriteColors, recolorHouseRoof, recolorLonghouseRoof, longhouseWallLayer, HOUSE_ROOF_DOUBLE } from '../sprites/data'
import { TROUGH_PALETTES, TROUGH_FILL_LEVELS, pickTroughVariantKey, troughSpriteKey, type TroughKind } from '../world/troughs'
import { cycleTroughFill, drainTroughGroup, findTroughIndex, hasTroughAt, nearestFilledTrough, troughObstacleBox, troughSeams, TROUGH_SOUTH_TRIM } from '../world/troughRules'
import { DECOR_HIT_RADIUS, findDecorIndex, OVERWORLD_DECOR_SCALE_MULT } from '../world/decor'
import { PlacedDecorController } from '../world/placedDecor'
import { PLACES } from '../world/places'
import { COLORS, FONT, PLAYER_SHIRT_COLORS } from '../colors'
import { UI } from './UI'
import { advanceClock, stepWorld } from '../game/worldSim'
import { stepBots } from '../game/botController'
import { state, localState, BUILDINGS, createContainerContents, Terrain, TERRAIN_TILE, WOOD_TILE, WORLD_ORIGIN, PLAYER_DEPTH_DY, rollDepotOrder, type BuiltType, type PlotState } from '../game/state'
import { distanceOutside, flatZones, FORT_NO_BUILD, FORT_RECT, STOCKYARDS_RECT } from '../world/flatZones'
import { sharedState, worldSpawn, PLAYER_HALF, type EntityId, type PendingDig, type Pipe, type PlacedPost, type PostSpecies } from '../game/sharedState'
import { getLocalPlayer, getPlayer, getPlayers, LOCAL_PEER_ID, playerTexture, type PeerId } from '../game/playerState'
import { devFlags } from '../game/devFlags'
import { consumeHurt, playHurtBlink } from '../world/hurtBlink'
import { groundLiftAt, slopeSpeedMultiplier, slopeStep } from '../world/elevation'
import { chaseVelocity } from '../world/physicsChase'
import { clearPaths, pathSpeedMultiplier, registerPathPoints } from '../world/paths'
import { aiTargets, mountedHonseIds, type AiTarget } from '../game/aiTargets'
import { isSimulating, tickSession } from '../game/net/session'
import { prepareRoom, syncRooms } from '../game/rooms'
import { dismountPlayer } from '../game/intents'
import { putDownBandit } from '../world/captives'
import { WALKABLE_TYPES } from './RoomScene'
import { interiorKey } from '../game/interiors'
import { runDialogue } from '../game/dialogue/runner'
import { NpcController, NPC_TALK_RANGE } from '../world/npcController'
import { buildNpcDefs } from '../world/npcDefs'
import { ITEMS, type ItemDef, type ItemType } from '../items/types'
import { isLockbox } from '../items/lootTables'
import { SEED_SALT, seedFor, positionSeed, worldRoll } from '../game/rng'
import { generateWorld, generateRegionDecor, generateRegionBuried, buildTrail, scatterTrailTrees, scatterTrailRockClusters, pickHerdSite, makeRng, valueNoise, layeredNoise, type GenRect, type DecorItem } from '../world/gen'
import { addPost, boardAngle, canPlaceDiagonal, findDestroyablePost, IRON_POST_DRAW_DY, POST_UPRIGHT_DX, isPostSpecies, postGridFor, postDiagonalSpacing, postKey, postObstacleBox, postOrientation, POST_GRID, WOOD_WALL_TALL_INTERVAL, type PostOrientation } from '../world/fences'
import { postLinePoints } from '../world/postLayout'
import { MALLET_MODES, MALLET_CYCLE_KEY, MALLET_WIDTH_KEY, RIVER_WIDTH_DEFAULT, nextRiverWidth, malletModeName } from '../world/mallet'
import { setWorldQuery } from '../game/worldQuery'
import { hasFloorAt } from '../world/flooring'
import { builtPlotNear, findPipeAt, plotsAdjacent } from '../world/pipes'
import { addBuried, clearBuried, findDirtSpot, DEFAULT_DIG_SPRITE } from '../world/digging'
import { KeyedViews } from '../world/keyedViews'
import { addRockFormation, allRockTiles, clearRocks, findMineTarget, isTileStanding, rockFormation, rockTile, ROCK_TILE, type RockFormation, type RockTile } from '../world/rocks'
import { addWildTree, allTrees, clearWildTrees, syncFelledWildTrees, findChoppableTree, treeFallDir, TREE_LOG_DX, TREE_REST_MS, TREE_SLIDE_MS, TREE_TIP_MS, type TreeEntry } from '../world/trees'
import { ChunkTerrain } from '../world/chunkTerrain'
import { WORLD_STRUCTURES, type WorldStructureType } from '../world/structures'
import { scatterSites, SITE_TEMPLATES, trailYAtX, type PlacedSite } from '../world/sites'
import { attachPlotView, type PlotView } from '../world/plotFactory'
import { deedPlaceable, findDestroyablePlot, pushPlotState } from '../world/plots'
import { createOutlinedLabel } from '../ui/outlinedLabel'
import { outlineIcon } from '../ui/iconOutline'
import { drawDeedGhost, clearDeedGhost } from '../world/PlotPlacer'
import { PLOT_SIZE } from '../world/plotConstants'
import { RopeController, CAT_HONSE, CAT_WATER } from '../world/ropeController'
import { ROPE_LEASH_LENGTH, ROPE_LEASH_SOFT_START, creatureTetherAnchor, dampenLeash, honseLeaderMap, honseTetherAnchors, isNearTiedRope, isRopeAttached, leashAnchor } from '../world/ropes'
import { updateHonses, getHonseBodyAABB, createHonse, spookHonse, findHonseAt, HONSE_TUNING, HONSE_TRAITS, type HonseSpecies, type Honse, MOUNT_RANGE, CALL_KEY, CALL_OVAL_RATIO, CALL_PROMPT_RADIUS, CALL_RADIUS, cattleNear, HONSE_FEET_DY } from '../world/honse'
import { meleeTargetAt, submitIntent } from '../game/intents'
import { HonseBellView } from '../world/honseBellView'
import { CoyoteController } from '../world/coyoteController'
import { BANDIT_MANACLE_ICON_DY, BANDIT_BULLET_DAMAGE, BODY_LOOT_RANGE, MANACLED_INTERACT_RANGE } from '../world/bandit'
import { BanditController } from '../world/banditController'
import { CarriedBanditView } from '../world/carriedBanditView'
import { CrateController, CRATE_HIT_RADIUS, findCrateAt, OVERWORLD_CONTAINER_SCALE_MULT, placeDeathChest } from '../world/crateController'
import { GateController } from '../world/gateController'
import { findGateAt, gateLayout, gateRow, GATE_GRID, GATE_DRAW_SCALE, GATE_POST_TEX, GATE_RAIL_TEX } from '../world/gates'
import { DroppedItemController, IDENTITY_SPACE, setDropHook } from '../world/droppedItems'
import { drawBigTreeInto, allBigTrees, BIG_TREE_PARAMS, spawnBigTree, type BigTree } from '../world/bigTree'
import { GRASS_BAND_W, inSafeZone } from '../world/safeZones'
import { spawnCrumbs, spawnParticles, PLAYER_IFRAME_MS, BULLET_DAMAGE, CHOP_COOLDOWN_MS, ENEMY_KNOCKBACK_MS, placeGrave, GRAVE_SCALE, OVERWORLD_BULLET_W, OVERWORLD_BULLET_H, bulletsIn, createBulletSprite, fireHostile, gunReticle, playerHitBy, stepBullets, advanceBullets, type Bullet } from '../game/combat'
import { updateTumbleweeds } from '../world/tumbleweed'
import { saveWorld } from '../game/save'
import { DEFAULT_PLAYER_NAME, getPlayerName } from '../game/identity'
import { ditherSwap, isTransitioning } from '../game/sceneFlow'
import { pointToPolylineDist, curveBetween } from '../world/geometry'
import { RemotePlayerViews, type RemoteShadowStyle } from '../world/remotePlayerViews'

const MOUNTED_SPEED_MIN = 140  
const MOUNTED_SPEED_MAX = 250   
const MOUNTED_RAMP_MS = 2200   
const HORSE_GEAR_SPEEDS = [130, 200, 320]                        
const PERMANENT_WEST_PX = 56000
const PERMANENT_VERTICAL_PX = 10000
const FORT_EAST_NO_SCATTER = { minX: -51250, maxX: -49780, minY: 1320, maxY: 2100 }
const GRASS_BAND_FADE = 600

interface NoiseScatterShape {
  cell: number
  floor: number
  maxProb: number
  overlap: number
  step: number
}

interface NoiseScatter extends NoiseScatterShape {
  seed: number
  road: { x: number; y: number }[]
  accept?: (x: number, y: number) => boolean
}

const GRASS_TREE_SCATTER: NoiseScatterShape = { cell: 280, floor: 0.38, maxProb: 0.02, overlap: 30, step: 18 }
const GRASS_BUSH_SCATTER: NoiseScatterShape = { cell: 280, floor: 0.42, maxProb: 0.012, overlap: 20, step: 18 }
const GRASS_BUSH_ROCK_CLEARANCE = 80
const SCATTER_BLOCKER_RADIUS = 40
const SCATTER_ROAD_CLEARANCE = 25

function inRect(x: number, y: number, r: { minX: number; maxX: number; minY: number; maxY: number }): boolean {
  return x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY
}

const TRAIL_WAYPOINTS: { x: number; y: number }[] = [
  { x: 200, y: 2300 },

  ...curveBetween({ x: -5400, y: 2300 }, { x: -7300, y: 2300 }, 60, 14),

  ...curveBetween({ x: -13200, y: 2300 }, { x: -15300, y: 2300 }, -70, 14),

  ...curveBetween({ x: -20200, y: 2300 }, { x: -22300, y: 2300 }, 50, 14),

  ...curveBetween({ x: -27000, y: 2300 }, { x: -29200, y: 2300 }, 110, 16),

  ...curveBetween({ x: -34200, y: 2300 }, { x: -36300, y: 2300 }, -60, 14),

  ...curveBetween({ x: -41200, y: 2300 }, { x: -43300, y: 2300 }, 50, 14),

  { x: -49500, y: 2300 },
  { x: -51938, y: 2300 },
]

const PRESTON_JUNCTION_X = -37075
const PRESTON_WAYPOINTS: { x: number; y: number }[] = [
  { x: PRESTON_JUNCTION_X, y: -9000 },
  ...curveBetween({ x: PRESTON_JUNCTION_X, y: -9000 }, { x: PRESTON_JUNCTION_X, y: -3000 }, 80, 14),
  ...curveBetween({ x: PRESTON_JUNCTION_X, y: -3000 }, { x: PRESTON_JUNCTION_X, y: 2300 }, -60, 14),
  { x: PRESTON_JUNCTION_X, y: 2300 },
  ...curveBetween({ x: PRESTON_JUNCTION_X, y: 2300 }, { x: PRESTON_JUNCTION_X, y: 7500 }, 70, 14),
  ...curveBetween({ x: PRESTON_JUNCTION_X, y: 7500 }, { x: PRESTON_JUNCTION_X, y: 13500 }, -80, 14),
]
const DECOR_CULL_MARGIN = 400
const DECOR_DEPTH = 0.6
const CALL_RING_START = 40
const CALL_RING_GROW_MS = 350
const CALL_HOLD_MAX_MS = 1500
const CALL_RING_WIDTH = 3
const CALL_RING_DASHES = 24
const CALL_RING_DASH_FILL = 0.5
const CALL_RING_SPIN = 0.8
const CALL_RING_DASH_POINTS = 6
const CALL_PULSE_MS = 200
const DECOR_CULL_INTERVAL_MS = 200
const LONGHORN_HERD_COUNT = 6
const LONGHORN_HERD_MIN = 5
const LONGHORN_HERD_MAX = 10
const LONGHORN_HERD_SPREAD = 250
const LONGHORN_ZONE_CLEARANCE = 600
const LONGHORN_TRAIL_OFFSET_MIN = 300
const LONGHORN_TRAIL_OFFSET_MAX = 900
const LONGHORN_EDGE_MARGIN = 400
const LONGHORN_PLACE_ATTEMPTS = 40
const HONSE_SPAWN_ROCK_CLEARANCE = 40
const TREE_CULL_MARGIN = 400
const TREE_CULL_DESTROY_MARGIN = 600   
const OVERWORLD_CRATE_DEPTH_OFFSET = -8
const OVERWORLD_GATE_DEPTH_OFFSET = -8
const OVERWORLD_DROP_SCALE_MULT = 1

const OVERWORLD_MANACLE_ICON_SCALE = 1

import { TOOL_RANGE, CRATE_RANGE, ACTION_CURSOR, dispatchClick, resolveAction, type ClickHandlers, type ItemAction, type WorldContext } from '../game/ItemActionController'
export { ACTION_CURSOR }
export type OverworldAction = ItemAction

const SUSTAINABLE_KINDS = new Set<ItemAction['kind']>([
  'mine-rock',
  'chop-tree',
  'destroy-post',
  'destroy-crate',
  'destroy-decor',
  'destroy-gate',
  'destroy-plot',
  'destroy-pipe',
  'destroy-wood',
  'destroy-trough',
])

interface InteractOption {
  label: string
  act: () => void
}

interface Interactable {
  x: number
  y: number
  promptDy: number
  rangeSq: number
  options: InteractOption[]
}

const MOUNT_SADDLE_Y = -10

const SPRITE_SCALE = 3            
const PLAYER_SCALE = 2
const PLAYER_SHADOW: RemoteShadowStyle = { texture: 'tree_shadow', scale: 1.5, dx: 4, dy: 8, depthDY: -9, alpha: 0.25 }
   

type ObstacleKind = 'tree' | 'rock' | 'post' | 'building' | 'solid_building' | 'solid' | 'crate' | 'gate' | 'trough'
type Obstacle = { x: number; y: number; w: number; h: number; kind: ObstacleKind; originX?: number; originY?: number }

const OBSTACLE_GRID_CELL = 64
const BODY_LIFT_EPSILON = 0.0001

const WORLD_GEN_BLOCKER_KINDS: ReadonlySet<ObstacleKind> = new Set<ObstacleKind>(['rock', 'building', 'solid_building', 'solid'])

function obstacleBlocker(o: { x: number; y: number; w: number; h: number }, pad: number): { x: number; y: number; radius: number } {
  return { x: o.x + o.w / 2, y: o.y + o.h / 2, radius: Math.hypot(o.w, o.h) / 2 + pad }
}

function aabbOverlap(px: number, py: number, half: number, x: number, y: number, w: number, h: number): boolean {
  return px + half > x && px - half < x + w && py + half > y && py - half < y + h
}

function boxOverlap(ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): boolean {
  return ax + aw > bx && ax < bx + bw && ay + ah > by && ay < by + bh
}

const DEPOT_PAYOUT_COLORS = [0xFFD700, 0xDAA520, 0xB8860B]

export class Overworld extends Phaser.Scene {
  private player!: Phaser.GameObjects.Sprite
  private npcs!: NpcController
  private playerShadow!: Phaser.GameObjects.Sprite
  private ePrompt!: Phaser.GameObjects.Container
  private inPopup = false
  private wasd!: { W: Phaser.Input.Keyboard.Key; A: Phaser.Input.Keyboard.Key; S: Phaser.Input.Keyboard.Key; D: Phaser.Input.Keyboard.Key }
  private arrows!: Phaser.Types.Input.Keyboard.CursorKeys
  private eKey!: Phaser.Input.Keyboard.Key
  private rKey!: Phaser.Input.Keyboard.Key
  private devToggleTroughFillKey!: Phaser.Input.Keyboard.Key
  private malletFrom: { x: number; y: number } | null = null
  malletMode: Terrain = Terrain.PathDirt
  malletRiverWidth = RIVER_WIDTH_DEFAULT
  private static MALLET_PATH_WIDTH = 2
  private mountedRampTime = 0
  private mountedLastDx = 0
  private mountedLastDy = 0
  private horseGear = 0
  private plotViews: Map<EntityId, PlotView> = new Map()
  private roofedHousePositions: { x: number; y: number }[] = []
  private obstacles: Obstacle[] = []
  private obstacleGrid: Map<string, Obstacle[]> = new Map()
  private obstacleGridFrame = -1
  private bodyLifts: Map<EntityId, { x: number; y: number; groundY: number; groundVy: number; screenVx: number; screenVy: number }> = new Map()
  private worldBg!: Phaser.GameObjects.Rectangle
  private chunkTerrain!: ChunkTerrain
  private decorData: DecorItem[] = []
  private activeDecor: Map<number, Phaser.GameObjects.Sprite> = new Map()
  private decorCullElapsed = 0
  private callRing: Phaser.GameObjects.Graphics | null = null
  private callHeldMs = 0
  private callPulseMs = 0
  private callSpin = 0

  private revealedViews!: KeyedViews<{ x: number; y: number }, Phaser.GameObjects.Sprite>
  private dugViews!: KeyedViews<{ x: number; y: number }, Phaser.GameObjects.Sprite>
  private digViews!: KeyedViews<PendingDig, { sprite: Phaser.GameObjects.Sprite; timer: Phaser.Time.TimerEvent }>
  private plantedKeys: Set<string> = new Set()
  private drops!: DroppedItemController
  private placedDecor!: PlacedDecorController

  private plantedTreeSprites: Map<string, Phaser.GameObjects.Sprite> = new Map()
  private liveTrees: Map<string, { entry: TreeEntry; sprite: Phaser.GameObjects.Sprite; hitsSeen: number }> = new Map()
  private bushSprites: Map<string, Phaser.GameObjects.Sprite> = new Map()
  private worldBushes: Map<string, { x: number; y: number }> = new Map()
  private treeShadowSprites: Map<string, Phaser.GameObjects.Sprite> = new Map()
  private activeTreeBodies: Map<string, { obs: { x: number; y: number; w: number; h: number; kind: ObstacleKind }; body: MatterJS.BodyType }> = new Map()
  private liveBigTrees: Map<EntityId, { gfx: Phaser.GameObjects.Graphics; obs: { x: number; y: number; w: number; h: number; kind: ObstacleKind }; body: MatterJS.BodyType }> = new Map()
  private rockSprites: Map<string, Phaser.GameObjects.Sprite> = new Map()
  private rockContainers: Map<string, Phaser.GameObjects.Container> = new Map()
  private rockCollision: Map<string, { obs: { x: number; y: number; w: number; h: number; kind: ObstacleKind }; body: MatterJS.BodyType }[]> = new Map()
  private rockHitsSeen: Map<string, number> = new Map()
  private placedPostSprites: Map<string, Phaser.GameObjects.Sprite> = new Map()
  private postRailSprites: Map<string, Phaser.GameObjects.Sprite> = new Map()
  private postKeys: Set<string> = new Set()
  private postCollision: Map<string, { x: number; y: number; species: PostSpecies; orientation: PostOrientation; obs: { x: number; y: number; w: number; h: number; kind: ObstacleKind; originX: number; originY: number }; body: MatterJS.BodyType; stamp: number }> = new Map()
  private postStamp = 0
  private gates!: GateController
  private gateDragAnchor: { x: number; y: number } | null = null
  private gateDragRT: Phaser.GameObjects.RenderTexture | null = null
  private gateDragStamps: Map<string, Phaser.GameObjects.Sprite> = new Map()

  private plotBlockers: Map<EntityId, { obs: { x: number; y: number; w: number; h: number; kind: ObstacleKind }; body: MatterJS.BodyType }> = new Map()

  private placedTroughContainers: Map<string, Phaser.GameObjects.Container> = new Map()
  private placedTroughCollision: { obs: { x: number; y: number; w: number; h: number; kind: ObstacleKind }; body: MatterJS.BodyType }[] = []
  private troughShapeSig: string | null = null
  private troughLookSig: string | null = null
  private crates!: CrateController
  private honseSprites: Map<EntityId, Phaser.GameObjects.Sprite> = new Map()
  private honseShadows: Map<EntityId, Phaser.GameObjects.Sprite> = new Map()
  private remotePlayers!: RemotePlayerViews


  private honseBells!: HonseBellView
  private coyotes!: CoyoteController
  private bandits!: BanditController
  private interactMenuTarget: Interactable | null = null
  private carriedView!: CarriedBanditView
  private lastLocalMount: EntityId | null = null
  private honseBanditSprites: Map<EntityId, { bandit: Phaser.GameObjects.Sprite; manacles: Phaser.GameObjects.Sprite }> = new Map()

  private trailSignSprites: Phaser.GameObjects.Sprite[] = []
  private crossroadsSignSprites: Phaser.GameObjects.Sprite[] = []
  private graveSprites: Phaser.GameObjects.Sprite[] = []
  private siteDeadTravelers: { x: number; y: number; header: string; text: string; sprite: string }[] = []
  private wasInSafeZone = false
  private playerLastX = 0
  private playerLastY = 0
  private bulletViews!: KeyedViews<Bullet, Phaser.GameObjects.Sprite>

  private depotBubbles: Map<EntityId, { container: Phaser.GameObjects.Container; order: PlotState['depotOrder'] }> = new Map()

  private worldCtx!: WorldContext
  private clickHandlers!: ClickHandlers

  private honseLastPrint: Map<EntityId, { x: number; y: number }> = new Map()
  private honseBodies: Map<EntityId, MatterJS.BodyType> = new Map()
  private honseRopeContactPoint: { x: number; y: number } | null = null
  private honseRopeContactAt = 0
  private honseRopeLine: { ax: number; ay: number; bx: number; by: number } | null = null
  private rope!: RopeController

  private pendingPipeFrom: EntityId | null = null
  private pipeHoverGhost: Phaser.GameObjects.Sprite | null = null
  private pipeSourceMarker: Phaser.GameObjects.Sprite | null = null
  private pendingPipeSide: 'top' | 'bottom' | 'left' | 'right' | null = null

  private postDragAnchor: { x: number; y: number } | null = null
  postDragDiagonal = false
  private troughDragAnchor: { x: number; y: number } | null = null
  private troughDragKind: TroughKind | null = null

  private postDragSpecies: 'post' | 'cedar_post' | 'iron_post' | 'wood_wall' | null = null
  private postDragRT: Phaser.GameObjects.RenderTexture | null = null
  private troughDragRT: Phaser.GameObjects.RenderTexture | null = null
  private troughDragStamps: Map<string, Phaser.GameObjects.Sprite> = new Map()
  private postDragStamps: Map<string, Phaser.GameObjects.Sprite> = new Map()
  private static PIPE_GHOST_ALPHA = 0.65
  private static PIPE_TILE = 24
  private pipeViews!: KeyedViews<Pipe, { sprites: Phaser.GameObjects.Sprite[]; arrow: Phaser.GameObjects.Sprite; mid: { x: number; y: number } }>

  constructor() {
    super('Overworld')
  }

  private placeBarracks(x: number, y: number, flipX: boolean, midCount: number) {
    const scale = 2.25
    const TOP_H = 32
    const MID_H = 32
    const BOT_H = 77
    const totalH = TOP_H + MID_H * midCount + BOT_H
    const centerY = y
    const topY = centerY - (totalH / 2) * scale
    const depth = topY + (TOP_H + MID_H * midCount + BOT_H / 2) * scale + 29
    let cursor = topY
    const top = this.add.sprite(x, cursor + (TOP_H / 2) * scale, 'barrack_top').setScale(scale).setOrigin(0.5, 0.5).setDepth(depth)
    if (flipX) top.setFlipX(true)
    cursor += TOP_H * scale
    for (let i = 0; i < midCount; i++) {
      const mid = this.add.sprite(x, cursor + (MID_H / 2) * scale, 'barrack_mid').setScale(scale).setOrigin(0.5, 0.5).setDepth(depth)
      if (flipX) mid.setFlipX(true)
      cursor += MID_H * scale
    }
    const bot = this.add.sprite(x, cursor + (BOT_H / 2) * scale, 'barrack_bottom').setScale(scale).setOrigin(0.5, 0.5).setDepth(depth)
    if (flipX) bot.setFlipX(true)
  }

  preload() {
    this.load.bitmapFont('main', 'minecraftbm.png', 'minecraftbm.xml')
    this.load.bitmapFont('mainSmall', 'minecraftbmsmall.png', 'minecraftbmsmall.xml')
    this.load.bitmapFont('everyday', 'everyday.png', 'everyday.fnt')
    this.load.image('item_flour', 'flour.png')
    this.load.image('field_bg', 'field.png')
    this.load.image('field_bg_patched', 'field_patched.png')
    this.load.image('field_sprouts', 'field_sprouts.png')
    this.load.image('field_growing', 'field_growing.png')
    this.load.image('field_mature', 'field_mature.png')
    this.load.image('field_patch', 'patch.png')
    this.load.image('barracks', 'barracks.png')
    this.load.image('barrack_top', 'barrackrooftop.png')
    this.load.image('barrack_mid', 'barrackroofmid.png')
    this.load.image('barrack_bottom', 'barrackbottom.png')
  }

  create() {
    this.decorCullElapsed = 0
    this.lastLocalMount = null
    this.callRing = null
    loadSprites(this)
    clearWildTrees()
    clearPaths()
    clearRocks()
    this.graveSprites = []
    this.siteDeadTravelers = []
    const detachRegistry = () => {
      this.registry.events.off('buy-building')
      this.registry.events.off('interior-entered')
      this.registry.events.off('interact-menu-dismissed')
      this.registry.events.off('interior-exited')
      this.registry.events.off('respawn-requested')
    }
    this.events.once('shutdown', detachRegistry)
    this.events.once('destroy', detachRegistry)
    this.registry.events.on('respawn-requested', () => {
      if (isTransitioning(this.game)) return
      ditherSwap(this.game, () => {
        this.respawnLocal()
        this.registry.events.emit('player-respawned')
      })
    })

    const wb = state.worldBounds
    this.worldBg = this.add.rectangle(wb.minX + wb.width / 2, wb.minY + wb.height / 2, wb.width, wb.height, COLORS.worldBg)
      .setStrokeStyle(2, COLORS.worldBorder)
      .setDepth(-200000)
      .setInteractive()
    this.input.on('pointerup', () => {
      if (this.postDragAnchor) {
        const path = this.computePostDragPath()
        const cells = path.length <= 1 ? [this.postDragAnchor] : path
        const isWall = this.postDragSpecies === 'wood_wall'
        cells.forEach((cell, i) => {
          const next = cells[i + 1]
          const angle = next ? Math.atan2(next.y - cell.y, next.x - cell.x) : 0
          const railLength = isWall || !next ? 0 : Math.hypot(next.x - cell.x, next.y - cell.y)
          const tall = isWall && i % WOOD_WALL_TALL_INTERVAL === WOOD_WALL_TALL_INTERVAL - 1
          submitIntent({ kind: 'place-post', x: cell.x, y: cell.y, diagonal: { angle, railLength }, tall })
        })
        this.clearPostDragGhosts()
      }
      if (this.troughDragAnchor && this.troughDragKind) {
        const path = this.computeTroughDragPath()
        const cells = path.length <= 1 ? [this.troughDragAnchor] : path
        for (const cell of cells) submitIntent({ kind: 'place-trough', x: cell.x, y: cell.y })
        this.troughDragAnchor = null
        this.troughDragKind = null
        this.clearTroughDragGhosts()
      }
      if (this.gateDragAnchor) {
        const target = this.gateDragTarget()
        const { angle, anchors } = gateRow(this.gateDragAnchor.x, this.gateDragAnchor.y, target.x, target.y)
        for (const a of anchors) submitIntent({ kind: 'place-gate', x: a.x, y: a.y, angle })
        this.clearGateDragGhosts()
      }
    })
    this.worldBg.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const ui = this.scene.get('UI') as UI
      if (ui.isDialogueOpen()) return
      const drag = ui.getDragController()
      if (!drag) return
      const isRight = p.rightButtonDown()

      if (drag.isHolding()) {
        if (!isRight && !ui.isPointerOverInventory(p.x, p.y)) submitIntent({ kind: 'cursor-to-world', x: p.worldX, y: p.worldY })
        return
      }

      if (isRight) {
        if (this.eatSelectedFood()) return
        if (getLocalPlayer().mounted !== null) submitIntent({ kind: 'dismount' })
        return
      }

      const self = getLocalPlayer()
      if (self.inventory[self.selectedInventorySlot]?.type === 'pipe' && p.leftButtonDown()) {
        if (this.handlePipeClick(p.worldX, p.worldY)) return
      }
      if (this.pendingPipeFrom !== null) { this.clearPipeGhosts() }
      {
        const slotIdx = self.selectedInventorySlot
        const stack = self.inventory[slotIdx]
        if (stack?.type === 'manacles' && submitIntent({ kind: 'manacle', x: p.worldX, y: p.worldY })) return
        if (stack?.type === 'bell') {
          const target = findHonseAt(state.honses, p.worldX, p.worldY)
          if (target && submitIntent({ kind: 'bell-animal', honseId: target.id, slot: slotIdx })) return
        }
      }
      if (!getLocalPlayer().getSelectedTool()) {
        if (this.bandits.manacledAt(p.worldX, p.worldY)) {
          const target = this.findNearestInteractable(this.player.x, this.player.y)
          if (target && target.options.length > 1) this.openInteractMenu(target)
          return
        }
      }
      if (this.tryTalkToNpc(p.worldX, p.worldY)) return
      dispatchClick(this.clickHandlers, this.resolveOverworldAction(p.worldX, p.worldY), p.worldX, p.worldY)
    })

    const { x: cx, y: cy } = worldSpawn()

    this.plotViews = new Map()
    this.plotBlockers = new Map()
    this.depotBubbles = new Map()
    this.syncPlots()

    this.pipeViews = new KeyedViews(
      pipe => String(pipe.id),
      pipe => this.drawPipe(pipe),
      view => {
        for (const s of view.sprites) s.destroy()
        view.arrow.destroy()
        this.spawnParticles(view.mid.x, view.mid.y, spriteColors('item_pipe'))
      },
    )
    this.pipeViews.sync(state.pipes.values())

    const exclusions = [...this.plotViews.values()].map(v => ({ x: v.x, y: v.y, radius: 100 }))
    exclusions.push({ x: cx, y: cy, radius: 60 })
    for (const s of state.worldStructures) {
      exclusions.push({ x: s.x, y: s.y, radius: 120 })
    }
    for (const h of this.roofedHousePositions) {
      exclusions.push({ x: h.x, y: h.y, radius: 120 })
    }
    for (const [tx, ty] of [[2080,3340],[2120,3290],[3220,160]]) {
      exclusions.push({ x: tx, y: ty, radius: 60 })
    }
    for (const [tx, ty] of [[3780,2240],[3880,2200],[3980,2260],[4060,2320],[3820,2340],[3940,2360],[4040,2400],[3800,2440],[3920,2460],[4000,2500]]) {
      exclusions.push({ x: tx, y: ty, radius: 60 })
    }
    for (const [yx, yy] of [[3120,210],[3136,208],[3128,224],[3144,222]]) {
      exclusions.push({ x: yx, y: yy, radius: 40 })
    }
    for (const [px, py] of [[3720,1460],[3730,1460],[3740,1460],[3750,1460],[3760,1460],[3770,1460],[3780,1460],[3720,1470],[3720,1480],[3720,1490],[3720,1500],[3720,1510],[3730,1510],[3740,1510],[3750,1510],[3760,1510],[3770,1510],[3780,1510]]) {
      exclusions.push({ x: px, y: py, radius: 40 })
    }
    exclusions.push({ x: 3790, y: 1480, radius: 120 })
    for (const [px, py] of [[3280,1070],[3290,1070],[3330,1070],[3380,1070],[3410,1070],[2960,220],[2970,220],[2980,220],[2990,220]]) {
      exclusions.push({ x: px, y: py, radius: 40 })
    }
    const tightExclusions = [...this.plotViews.values()].map(v => ({ x: v.x, y: v.y, radius: 61 }))
    const layout = generateWorld({
      seed: state.worldSeed,
      worldSize: WORLD_ORIGIN.width,
      exclusions,
      tightExclusions,
    })
    this.bulletViews = new KeyedViews<Bullet, Phaser.GameObjects.Sprite>(
      b => String(b.id),
      b => createBulletSprite(this, b, OVERWORLD_BULLET_W, OVERWORLD_BULLET_H, null),
      s => s.destroy(),
      (s, b) => s.setPosition(b.x, b.y),
    )

    this.bandits = new BanditController({
      scene: this,
      interiorKey: undefined,
      collidesAt: (px, py) => this.collidesAt(px, py, undefined, true),
      blocksLineOfSight: (px, py) => this.collidesAt(px, py, undefined, true, true),
      fireHostile: (bx, by, dx, dy) => fireHostile(null, bx, by, dx, dy),
      getPlayerBullets: () => bulletsIn(null).filter(bl => bl.owner !== null),

      getTetherAnchor: (id) => creatureTetherAnchor('bandit', id, null),
      banditSpriteScale: PLAYER_SCALE,
      manacleOutlineColor: COLORS.worldBg,
      onBanditKilled: (body, wasManacled) => {
        if (wasManacled) this.drops.drop(body.x, body.y, { type: 'manacles', count: 1 })
      },
    })
    this.bandits.rehydrateSprites()
    this.coyotes = new CoyoteController({
      scene: this,
      collidesAt: (px, py) => this.collidesAt(px, py, undefined, true),
      getTetherAnchor: (id) => creatureTetherAnchor('coyote', id, null),
      damagePlayer: (peerId, amount) => this.damagePlayer(peerId, amount),

    })
    this.carriedView = new CarriedBanditView(this, {
      banditScale: PLAYER_SCALE,
      manacleScale: OVERWORLD_MANACLE_ICON_SCALE,
      manacleDY: BANDIT_MANACLE_ICON_DY,
      manacleOutlineColor: COLORS.worldBg,
    })
    this.addDecor(layout.decor)
    for (const r of layout.rocks) {
      this.spawnRockFormation(r.x, r.y)
    }
    let minerRock: { x: number; y: number } | null = null
    if (layout.rocks.length > 0) {
      let nearest = layout.rocks[0]
      let bestSq = (nearest.x - cx) * (nearest.x - cx) + (nearest.y - cy) * (nearest.y - cy)
      for (const r of layout.rocks) {
        const dSq = (r.x - cx) * (r.x - cx) + (r.y - cy) * (r.y - cy)
        if (dSq < bestSq) { nearest = r; bestSq = dSq }
      }
      minerRock = nearest
    }
    this.npcs = new NpcController({
      scene: this,
      events: this.registry.events,

      addSolid: (aabb) => this.addSolid(aabb),
      boxBlocked: (x, y, w, h) => this.boxBlocked(x, y, w, h),
      personHalf: PLAYER_HALF,
      spriteScale: PLAYER_SCALE,
    }, buildNpcDefs(minerRock))
    this.spawnRockFormation(cx - 240, cy + 380)
    clearBuried()
    addBuried(layout)
    const pointKey = (p: { x: number; y: number }) => `${p.x},${p.y}`
    this.dugViews = new KeyedViews(pointKey, d => this.add.sprite(d.x, d.y, 'dirt_patch').setScale(2).setDepth(1), v => v.destroy())
    this.revealedViews = new KeyedViews(pointKey, r => this.add.sprite(r.x, r.y, 'gold_coin').setScale(2).setDepth(2), v => v.destroy())
    this.digViews = new KeyedViews(
      d => `${d.peerId},${d.x},${d.y}`,
      d => {
        const sprite = this.add.sprite(d.x, d.y, ITEMS[d.tool].digSprite ?? DEFAULT_DIG_SPRITE)
          .setOrigin(0.5, 1)
          .setScale(2)
          .setDepth(Overworld.DIG_SPRITE_DEPTH)
        let wave = 0
        const timer = this.time.addEvent({
          delay: Overworld.DIG_PARTICLE_INTERVAL_MS,
          loop: true,
          callback: () => this.spawnParticles(d.x, d.y, COLORS.dirtDig, wave++),
        })
        return { sprite, timer }
      },
      v => { v.timer.remove(false); v.sprite.destroy() },
    )
    this.drops = new DroppedItemController({
      scene: this,
      items: state.droppedItems,
      toWorld: IDENTITY_SPACE,
      toStored: IDENTITY_SPACE,
      scaleMult: OVERWORLD_DROP_SCALE_MULT,
      outlineColor: null,
    })
    setDropHook((x, y, stack) => this.logPlacement(stack.type, x, y))
    this.events.once('shutdown', () => setDropHook(null))
    this.syncPosts()

    this.syncTroughs()
    this.crates = new CrateController({
      scene: this,
      interiorKey: undefined,
      scaleMult: OVERWORLD_CONTAINER_SCALE_MULT,
      massMult: OVERWORLD_CONTAINER_SCALE_MULT,
      depthOffset: OVERWORLD_CRATE_DEPTH_OFFSET,
      obstacles: this.obstacles,
      onPointerDown: (_crate, p) => this.onCratePointerDown(p),
      dropStack: (x, y, stack, flyFromX) => this.drops.drop(x, y, stack, flyFromX),
    })
    this.gates = new GateController({
      scene: this,
      obstacles: this.obstacles,
      depthOffset: OVERWORLD_GATE_DEPTH_OFFSET,
    })

    for (const s of state.worldStructures) {
      const effectiveSprite = s.sprite ?? WORLD_STRUCTURES[s.type].sprite
      if ((effectiveSprite !== 'long_house' && effectiveSprite !== 'longhouse') || s.tint !== undefined) continue
      const tintRng = makeRng(positionSeed(SEED_SALT.longhouseTint, s.x, s.y))
      s.tint = Overworld.LONG_HOUSE_TINTS[Math.floor(tintRng() * Overworld.LONG_HOUSE_TINTS.length)]
    }

    for (const s of state.worldStructures) {
      const def = WORLD_STRUCTURES[s.type]
      const bottomY = s.y + 24 - 16
      const effectiveSprite = s.sprite ?? def.sprite
      if (effectiveSprite === 'longhouse') {
        if (!this.textures.exists('longhouse_walls')) spriteToTexture(this, 'longhouse_walls', longhouseWallLayer())
        const { roofMain, roofStripe } = this.rollHouseColors(positionSeed(SEED_SALT.houseColors, s.x, s.y))
        const roofKey = `longhouse_roof_${s.x}_${s.y}`
        spriteToTexture(this, roofKey, recolorLonghouseRoof(roofMain, roofStripe))
        const wallRng = makeRng(positionSeed(SEED_SALT.longhouseWalls, s.x, s.y))
        const wallInt = Overworld.LONG_HOUSE_TINTS[Math.floor(wallRng() * Overworld.LONG_HOUSE_TINTS.length)]
        this.add.sprite(s.x, s.y, 'longhouse_walls').setScale(3).setDepth(s.y + 8).setTint(wallInt)
        this.add.sprite(s.x, s.y, roofKey).setScale(3).setDepth(s.y + 9)
        continue
      }
      if (s.type === 'house_roof' || s.type === 'house_roof_double') {
        this.placeRoofedHouse(s.x, s.y, def.scale, undefined, s.type === 'house_roof_double')
        continue
      }
      if (s.type === 'barracks') {
        const midCount = s.midCount ?? 2
        this.placeBarracks(s.x, s.y, !!s.flipX, midCount)
        const scale = 2.25
        const w = 65 * scale
        const h = (32 + 32 * midCount + 77) * scale
        this.obstacles.push({ x: s.x - w / 2 + 4, y: s.y - h / 2 + 80, w: w - 6, h: h - 93, kind: 'solid_building' as ObstacleKind })
        if (s.door) {
          const dx = s.door.side === 'east' ? s.x + w / 2 - 2 : s.door.side === 'west' ? s.x - w / 2 + 2 : s.x
          const dy = s.door.side === 'north' || s.door.side === 'south' ? s.y : s.y + s.door.offset
          this.add.rectangle(dx + 6, dy, 12, 32, 0x3A1A0E).setDepth(s.y - 500)
        }
        continue
      }
      const spr = this.add.sprite(s.x, s.y, def.sprite).setScale(def.scale).setDepth(bottomY)
      if (s.flipX) spr.setFlipX(true)
      const tint = s.tint ?? def.tint
      if (tint !== undefined) spr.setTint(tint)
      if (s.type === 'shop' || s.type === 'general_store') {
        const mirror = this.add.sprite(s.x + 24, s.y, def.sprite).setScale(def.scale).setFlipX(true).setDepth(bottomY)
        if (tint !== undefined) mirror.setTint(tint)
        this.obstacles.push({ x: s.x - 24, y: s.y - 24, w: 72, h: 48, kind: 'building' as ObstacleKind })
      } else if (def.hitbox) {
        this.obstacles.push({ x: s.x - def.hitbox.w / 2, y: s.y - def.hitbox.h / 2, w: def.hitbox.w, h: def.hitbox.h, kind: 'building' as ObstacleKind })
      } else {
        this.obstacles.push({ x: s.x - 24, y: s.y - 24, w: 48, h: 48, kind: 'building' as ObstacleKind })
      }
    }

    this.placedDecor = new PlacedDecorController({
      scene: this,
      items: state.placedDecor,
      toWorld: (x, y) => ({ x, y }),
      toStored: (x, y) => ({ x, y }),
      scaleMult: OVERWORLD_DECOR_SCALE_MULT,
      outlineColor: null,
      onDestroyed: (x, y, type) => this.drops.drop(x, y, { type, count: 1 }),
    })
    for (const d of state.worldDecor) {
      this.placeVisualDecor(d.sprite, d.x, d.y, d.scale, d.depth)
    }

    {
      const treePositions: [number, number][] = [
        [2080, 3340],
        [2120, 3290],
      ]
      for (const [tx, ty] of treePositions) {
        this.placeTree(tx, ty)
      }
    }

    {
      this.placeTree(3220, 160)
    }

    {
      const gx = 3896
      const gy = 2376
      const TILE = 16
      const halfW = 14
      const halfH = 10
      const groveRng = makeRng(seedFor(SEED_SALT.grove))
      for (let ty = -halfH; ty <= halfH; ty++) {
        for (let tx = -halfW; tx <= halfW; tx++) {
          const ndx = tx / halfW
          const ndy = ty / halfH
          const d2 = ndx * ndx + ndy * ndy
          if (d2 > 1) continue
          const keepProb = d2 < 0.49 ? 1 : 1 - (d2 - 0.49) / 0.51
          if (groveRng() > keepProb) continue
          state.setTerrainAt(gx + tx * TILE, gy + ty * TILE, Terrain.Grass)
        }
      }
      const groveTreeSeed = seedFor(SEED_SALT.groveTrees)
      const noiseRng = makeRng(groveTreeSeed)
      const groveNoiseCell = 64
      const groveTreesMin = 8
      const groveTreesRange = 5
      const placedTrees: [number, number][] = []
      const TREE_SPACING = 70
      const spacingSq2 = TREE_SPACING * TREE_SPACING
      const spanX = halfW * TILE, spanY = halfH * TILE
      const tryPlaceGroveTree = (x: number, y: number) => {
        const ndx = (x - gx) / spanX, ndy = (y - gy) / spanY
        if (ndx * ndx + ndy * ndy > 1) return false
        for (const [px, py] of placedTrees) {
          const dx = x - px, dy = y - py
          if (dx * dx + dy * dy < spacingSq2) return false
        }
        placedTrees.push([x, y])
        this.placeTree(x, y)
        return true
      }
      const candidates: [number, number, number][] = []
      const STEP = 28
      for (let y = gy - spanY; y <= gy + spanY; y += STEP) {
        for (let x = gx - spanX; x <= gx + spanX; x += STEP) {
          const jx = x + (noiseRng() - 0.5) * STEP
          const jy = y + (noiseRng() - 0.5) * STEP
          candidates.push([jx, jy, valueNoise(groveTreeSeed, jx, jy, groveNoiseCell)])
        }
      }
      candidates.sort((a, b) => b[2] - a[2])
      const targetCount = groveTreesMin + Math.floor(noiseRng() * groveTreesRange)
      for (const [x, y] of candidates) {
        if (placedTrees.length >= targetCount) break
        tryPlaceGroveTree(x, y)
      }
    }

    this.syncPosts()

    this.placeRoofedHouse(3790, 1480, 3)
    this.placeRoofedHouse(-52168, 1900, WORLD_STRUCTURES.house_roof.scale, seedFor(SEED_SALT.frontierHouses))
    this.placeRoofedHouse(-52132, 1900, WORLD_STRUCTURES.house_roof.scale, seedFor(SEED_SALT.frontierHouses))

    this.honseSprites = new Map()
    this.honseShadows = new Map()
    this.remotePlayers = new RemotePlayerViews(this, null, { scale: PLAYER_SCALE, depthDY: 0, shadow: PLAYER_SHADOW })
    consumeHurt(LOCAL_PEER_ID, getLocalPlayer().hurtCount)


    this.honseBells = new HonseBellView(this)
    this.honseBodies = new Map()
    this.honseBanditSprites = new Map()
    this.honseLastPrint = new Map()
    for (const h of state.honses.values()) this.createHonseView(h)

    const spawnWildlife = !state.wildlifeSpawned
    state.wildlifeSpawned = true
    if (state.bigTrees.size === 0) {
      const sp = worldSpawn()
      spawnBigTree(sp.x + 60, sp.y - 40, (state.worldSeed ^ 0x9e3779b1) >>> 0)
    }
    this.coyotes.rehydrateSprites()
    if (spawnWildlife && sharedState.enemiesEnabled()) {
      this.coyotes.spawn(-24650, 2300)
      this.coyotes.spawn(PRESTON_JUNCTION_X, 7500)
    }

    if (spawnWildlife) {
      const bisonHerdId = state.nextHerdId++
      const bisonCx = -28000
      const bisonCy = 2300
      const bisonRng = makeRng(seedFor(SEED_SALT.bisonSpawn))
      for (let i = 0; i < 5; i++) {
        const angle = bisonRng() * Math.PI * 2
        const radius = 80 + bisonRng() * 220
        this.spawnHonse(bisonCx + Math.cos(angle) * radius, bisonCy + Math.sin(angle) * radius, false, false, 'bison', bisonHerdId, i === 0)
      }
    }

    const loadedPlayer = getLocalPlayer()
    if (!loadedPlayer.respawnX && !loadedPlayer.respawnY) {
      loadedPlayer.respawnX = cx
      loadedPlayer.respawnY = cy
    }
    loadedPlayer.name = getPlayerName() || DEFAULT_PLAYER_NAME
    if (loadedPlayer.health === 0) {
      loadedPlayer.health = loadedPlayer.maxHealth
      loadedPlayer.playerX = loadedPlayer.respawnX
      loadedPlayer.playerY = loadedPlayer.respawnY
    }
    const px = loadedPlayer.playerX || cx
    const py = loadedPlayer.playerY || cy
    this.player = this.add.sprite(px, py, playerTexture(loadedPlayer)).setScale(PLAYER_SCALE).setDepth(py)
    this.wasInSafeZone = inSafeZone(px, py)

    this.playerShadow = this.add.sprite(cx + PLAYER_SHADOW.dx, cy + PLAYER_SHADOW.dy, PLAYER_SHADOW.texture)
      .setScale(PLAYER_SHADOW.scale)
      .setDepth(cy + PLAYER_SHADOW.depthDY)
      .setAlpha(PLAYER_SHADOW.alpha)
    {
      const E_SIZE = 14
      const shadow = this.add.bitmapText(1.5, 1.5, 'main', 'E', E_SIZE).setOrigin(0.5, 1)
        .setTint(0x303030).setBlendMode(Phaser.BlendModes.MULTIPLY)
      const main = this.add.bitmapText(0, 0, 'main', 'E', E_SIZE).setOrigin(0.5, 1)
        .setTint(COLORS.uiText)
      this.ePrompt = this.add.container(0, 0, [shadow, main]).setDepth(100000).setVisible(false)
    }

    this.rope = new RopeController(this, this.player, undefined, (id) => this.crates.body(id))
    const isRope = (b: MatterJS.BodyType) => b.label === 'rope-segment'
    const isMountedHonse = (b: MatterJS.BodyType) =>
      getLocalPlayer().mounted !== null && this.honseBodies.get(getLocalPlayer().mounted!) === b
    const capture = (pairs: any[]) => {
      for (const p of pairs) {
        const a = p.bodyA as MatterJS.BodyType
        const b = p.bodyB as MatterJS.BodyType
        const aRope = isRope(a), bRope = isRope(b)
        const aHonse = isMountedHonse(a), bHonse = isMountedHonse(b)
        if ((aRope && bHonse) || (bRope && aHonse)) {
          const rope = aRope ? a : b
          this.honseRopeContactPoint = { x: rope.position.x, y: rope.position.y }
          const r = rope as any
          this.honseRopeLine = (r.ropeLineAx !== undefined)
            ? { ax: r.ropeLineAx, ay: r.ropeLineAy, bx: r.ropeLineBx, by: r.ropeLineBy }
            : null
          this.honseRopeContactAt = this.time.now
          return
        }
      }
    }
    this.matter.world.on('collisionstart', (e: any) => capture(e.pairs))
    this.matter.world.on('collisionactive', (e: any) => capture(e.pairs))
    for (const o of this.obstacles) if (o.kind === 'building' || o.kind === 'solid_building') this.addBlocker(o)

    const cam = this.cameras.main
    cam.setViewport(0, 0, cam.width, cam.height)
    cam.startFollow(this.player)
    cam.setBounds(state.worldBounds.minX, state.worldBounds.minY, state.worldBounds.width, state.worldBounds.height)
    cam.setZoom(1.17)

    this.registry.set('inCombat', getLocalPlayer().heartsRevealed)

    this.applyPermanentGrows()

    {
      const T = TERRAIN_TILE
      const wb = state.worldBounds
      const WIDTH = GRASS_BAND_W
      const FADE = GRASS_BAND_FADE
      const eastX = wb.minX + WIDTH
      const grassRng = makeRng(seedFor(SEED_SALT.grassBand))
      for (let y = wb.minY + T / 2; y < wb.minY + wb.height; y += T) {
        for (let x = wb.minX + T / 2; x < eastX; x += T) {
          const distFromEast = eastX - x
          const keepProb = distFromEast > FADE ? 1 : distFromEast / FADE
          if (grassRng() > keepProb) continue
          state.setTerrainAt(x, y, Terrain.Grass)
        }
      }
    }

    const { decor: trailDecor, centerline: trailCenterline } = buildTrail(TRAIL_WAYPOINTS, seedFor(SEED_SALT.trail))
    this.addDecor(trailDecor)
    this.cullDecor()

    if (state.trailSigns.length === 0) {
      const signPositions = [
        { x: -15000, fwMiles: 100, lsMiles: 30 },
        { x: -30000, fwMiles: 50, lsMiles: 80 },
      ]
      for (const s of signPositions) {
        let bestDx = Infinity
        let bestY = 2300
        for (const c of trailCenterline) {
          const d = Math.abs(c.x - s.x)
          if (d < bestDx) { bestDx = d; bestY = c.y }
        }
        state.trailSigns.push({ x: s.x, y: bestY + 60, fwMiles: s.fwMiles, lsMiles: s.lsMiles })
      }
    }
    for (const sign of state.trailSigns) {
      this.trailSignSprites.push(this.add.sprite(sign.x, sign.y, 'trail_sign').setScale(2).setDepth(sign.y))
    }

    if (state.crossroadsSigns.length === 0) {
      state.crossroadsSigns.push({ x: PRESTON_JUNCTION_X + 60, y: 2360 })
    }
    for (const sign of state.crossroadsSigns) {
      this.crossroadsSignSprites.push(this.add.sprite(sign.x, sign.y, 'crossroads_sign').setScale(2).setDepth(sign.y))
    }

    {
      const southCount = 1
      const northCount = 1
      const loneHouseMin = 2
      const loneHouseRange = 3
      const houseCount = loneHouseMin + Math.floor(makeRng(seedFor(SEED_SALT.houseCount))() * loneHouseRange)
      const siteMinX = state.worldBounds.minX + GRASS_BAND_W + 1000
      const southTowns = scatterSites(
        TRAIL_WAYPOINTS,
        seedFor(SEED_SALT.southTowns),
        southCount,
        ['settlement_small'],
        [],
        true,
        siteMinX,
      )
      const northTowns = scatterSites(
        TRAIL_WAYPOINTS,
        seedFor(SEED_SALT.northTowns),
        northCount,
        ['settlement_small_north'],
        southTowns.map(s => s.x),
        true,
        siteMinX,
      )
      const houses = scatterSites(
        TRAIL_WAYPOINTS,
        seedFor(SEED_SALT.loneHouses),
        houseCount,
        ['lone_house'],
        [...southTowns, ...northTowns].map(s => s.x),
        false,
        siteMinX,
      )
      const caravan = scatterSites(
        TRAIL_WAYPOINTS,
        seedFor(SEED_SALT.caravan),
        1,
        ['downed_caravan'],
        [...southTowns, ...northTowns, ...houses].map(s => s.x),
        true,
        siteMinX,
      )
      for (const site of southTowns) this.instantiateSite(site, spawnWildlife)
      for (const site of northTowns) this.instantiateSite(site, spawnWildlife)
      for (const site of houses) this.instantiateSite(site, spawnWildlife)
      for (const site of caravan) this.instantiateSite(site, spawnWildlife)

      this.instantiateSite({ templateId: 'lone_house', x: 2100, y: 3400, banditFree: true }, spawnWildlife)
    }
    this.syncPosts()

    const { decor: prestonDecor, centerline: prestonCenterline } = buildTrail(PRESTON_WAYPOINTS, seedFor(SEED_SALT.preston))
    this.addDecor(prestonDecor)
    this.cullDecor()
    const roadCenterline = [...trailCenterline, ...prestonCenterline]

    this.stampPathDirt(roadCenterline, 14)

    this.paintDirtRect(FORT_RECT.minX, FORT_RECT.minY, FORT_RECT.maxX, FORT_RECT.maxY)
    this.paintDirtRect(STOCKYARDS_RECT.minX, STOCKYARDS_RECT.minY, STOCKYARDS_RECT.maxX, STOCKYARDS_RECT.maxY)
    for (const place of Object.values(PLACES)) {
      for (const p of place.paths) this.paintDirtLine({ x: p.x1, y: p.y1 }, { x: p.x2, y: p.y2 }, p.width)
      for (const t of place.tilled ?? []) this.paintDirtRect(t.x1, t.y1, t.x2, t.y2, Terrain.TilledDirt)
    }

    for (const wl of state.worldWells) {
      this.add.sprite(wl.x, wl.y, 'well').setScale(3).setDepth(wl.y + 8)
    }
    this.syncGraves()

    {
      const jrand = makeRng(seedFor(SEED_SALT.junction))
      const JUNCTION_R = 20
      const JUNCTION_PEBBLES = 24
      for (let i = 0; i < JUNCTION_PEBBLES; i++) {
        const a = jrand() * Math.PI * 2
        const r = JUNCTION_R * (0.8 + jrand() * 0.2)
        const px = Math.floor(PRESTON_JUNCTION_X + Math.cos(a) * r)
        const py = Math.floor(2301 + Math.sin(a) * r)
        this.addDecor([{ x: px, y: py, type: 'pebbles', scale: 2 }])
      }
      this.cullDecor()
    }

    if (spawnWildlife) {
      const herdSite = pickHerdSite(TRAIL_WAYPOINTS, seedFor(SEED_SALT.herd))
      const herdCx = herdSite.x
      const herdCy = herdSite.y
      const herdSpread = 250
      const herdRng = makeRng(seedFor(SEED_SALT.herdSpawn))
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2
        const r = herdSpread * (0.4 + herdRng() * 0.6)
        this.spawnHonse(herdCx + Math.cos(a) * r, herdCy + Math.sin(a) * r)
      }

      for (let i = 0; i < 5; i++) this.spawnHonse(-53118, 4470, false, false, 'bison')

      const STARTER_HONSE_CLUSTER_R = 40
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2
        this.spawnHonse(3268 + Math.cos(ang) * STARTER_HONSE_CLUSTER_R, 1367 + Math.sin(ang) * STARTER_HONSE_CLUSTER_R)
      }
    }

    for (const place of Object.values(PLACES)) {
      if (spawnWildlife) for (const h of place.honses) this.spawnHonse(h.x, h.y, h.tame, true)
      for (const t of place.trees) this.placeTree(t.x, t.y)
    }

    for (const h of state.honses.values()) {
      h.homeX = h.x
      h.homeY = h.y
      h.modeUntil = state.gameTime + 500 + (h.id * 773) % 3000
      h.vx = 0
      h.vy = 0
    }

    {
      const rwb = state.worldBounds
      const rockBounds: GenRect = { x: rwb.minX, y: rwb.minY, w: rwb.width, h: rwb.height }
      const startAreaCenter = { x: cx, y: cy, radius: 2000 }
      const centers = scatterTrailRockClusters(TRAIL_WAYPOINTS, rockBounds, seedFor(SEED_SALT.rockClusters), [startAreaCenter])
      const rand = makeRng(seedFor(SEED_SALT.rockHeaps))
      const rockBlockers = this.getBlockers(40)
      const trailStartX = TRAIL_WAYPOINTS[0].x
      const trailEndX = TRAIL_WAYPOINTS[TRAIL_WAYPOINTS.length - 1].x
      const trailMidX = (trailStartX + trailEndX) / 2
      const BANDIT_ROCK_TRAIL_DIST = 100
      const BANDIT_HIDE_OFFSET = 20
      const BANDIT_HIDE_DX = 15
      const FORCED_OFFSET = 70
      const forcedAtX = (fx: number, north: boolean) => {
        const ty = trailYAtX(TRAIL_WAYPOINTS, fx)
        return { x: Math.floor(fx), y: Math.floor(ty + (north ? -FORCED_OFFSET : FORCED_OFFSET)) }
      }
      const eastSpan = trailStartX - trailMidX
      const westSpan = trailMidX - trailEndX
      const forcedCenters = [
        forcedAtX(trailMidX + eastSpan * 0.66, true),
        forcedAtX(trailMidX + eastSpan * 0.33, rand() < 0.5),
        forcedAtX(trailEndX + westSpan * 0.5, rand() < 0.5),
      ]
      centers.unshift(...forcedCenters)
      let northRock: { x: number; y: number } | null = null
      let southRock: { x: number; y: number } | null = null
      for (const c of centers) {
        const heaps = 2 + Math.floor(rand() * 6)
        const placed: { x: number; y: number }[] = []
        const MIN_GAP = 72
        const minSq = MIN_GAP * MIN_GAP
        let attempts = 0
        while (placed.length < heaps && attempts < heaps * 30) {
          attempts++
          const a = rand() * Math.PI * 2
          const r = rand() * 220
          const hx = Math.floor(c.x + Math.cos(a) * r)
          const hy = Math.floor(c.y + Math.sin(a) * r)
          let blocked = false
          for (const p of placed) {
            const dx = hx - p.x
            const dy = hy - p.y
            if (dx * dx + dy * dy < minSq) { blocked = true; break }
          }
          if (blocked) continue
          for (const b of rockBlockers) {
            const dx = hx - b.x
            const dy = hy - b.y
            if (dx * dx + dy * dy < b.radius * b.radius) { blocked = true; break }
          }
          if (blocked) continue
          if (this.insidePlotFootprint(hx, hy)) continue
          if (pointToPolylineDist(hx, hy, roadCenterline) < 45) continue
          if (inRect(hx, hy, FORT_EAST_NO_SCATTER) || inRect(hx, hy, FORT_NO_BUILD) || inRect(hx, hy, STOCKYARDS_RECT)) continue
          placed.push({ x: hx, y: hy })
          this.spawnRockFormation(hx, hy)
          if (hx >= trailMidX && pointToPolylineDist(hx, hy, roadCenterline) <= BANDIT_ROCK_TRAIL_DIST) {
            const trailY = trailYAtX(TRAIL_WAYPOINTS, hx)
            if (hy < trailY) {
              if (!northRock || hx > northRock.x) northRock = { x: hx, y: hy }
            } else {
              if (!southRock || hx > southRock.x) southRock = { x: hx, y: hy }
            }
          }
        }
      }
      const bRock = northRock ?? southRock
      if (bRock && !state.storyBanditSpawned && sharedState.enemiesEnabled()) {
        const trailY = trailYAtX(TRAIL_WAYPOINTS, bRock.x)
        const by = bRock.y < trailY ? bRock.y - BANDIT_HIDE_OFFSET : bRock.y + BANDIT_HIDE_OFFSET
        this.bandits.spawnBandit(bRock.x + BANDIT_HIDE_DX, by)
        state.storyBanditSpawned = true
      }
    }

    {
      const wb = state.worldBounds
      const treeBounds: GenRect = { x: wb.minX, y: wb.minY, w: wb.width, h: wb.height }
      const TREE_TRAIL_CLEARANCE = 25
      const TREE_MIN_SPACING = 90
      const candidates = scatterTrailTrees(
        roadCenterline, treeBounds, seedFor(SEED_SALT.trailTrees),
        TREE_TRAIL_CLEARANCE, TREE_MIN_SPACING,
      )
      const blockers = this.getWorldGenBlockers(40)
      for (const c of candidates) {
        let blocked = false
        for (const b of blockers) {
          const dx = c.x - b.x
          const dy = c.y - b.y
          if (dx * dx + dy * dy < b.radius * b.radius) { blocked = true; break }
        }
        if (blocked) continue
        if (this.insidePlotFootprint(c.x, c.y)) continue
        const pdx = c.x - (wb.minX + wb.width / 2)
        const pdy = c.y - (wb.minY + wb.height / 2)
        if (pdx * pdx + pdy * pdy < 40 * 40) continue
        const ground = state.terrainAt(c.x, c.y)
        if (ground === Terrain.PathDirt || ground === Terrain.TilledDirt || ground === Terrain.Water) continue
        if (inRect(c.x, c.y, FORT_NO_BUILD) || inRect(c.x, c.y, STOCKYARDS_RECT)) continue
        this.placeTree(c.x, c.y)
      }
    }

    this.scatterByNoise({
      ...GRASS_TREE_SCATTER,
      seed: seedFor(SEED_SALT.treeField),
      road: roadCenterline,
    }, (x, y) => this.placeTree(x, y))

    {
      const rockClearSq = GRASS_BUSH_ROCK_CLEARANCE * GRASS_BUSH_ROCK_CLEARANCE
      const rockPositions = [...this.rockContainers.keys()].map(k => {
        const [rx, ry] = k.split(',').map(Number)
        return { x: rx, y: ry }
      })
      this.scatterByNoise({
        ...GRASS_BUSH_SCATTER,
        seed: seedFor(SEED_SALT.bushField),
        road: roadCenterline,
        accept: (x, y) => !rockPositions.some(r => (x - r.x) * (x - r.x) + (y - r.y) * (y - r.y) < rockClearSq),
      }, (x, y) => this.placeBush(x, y))
    }

    if (spawnWildlife) this.spawnLonghornHerds()

    const onResize = (gameSize: Phaser.Structs.Size) => {
      cam.setViewport(0, 0, gameSize.width, gameSize.height)
    }
    this.scale.on('resize', onResize)
    const detachResize = () => this.scale.off('resize', onResize)
    this.events.once('shutdown', detachResize)
    this.events.once('destroy', detachResize)

    cam.centerOn(this.player.x, this.player.y)
    cam.preRender()
    this.chunkTerrain = new ChunkTerrain(this)
    sharedState.takeTileChanges()
    this.chunkTerrain.bakeVisible()
    this.cullWorld()

    const ow = this
    setWorldQuery({ obstacles: () => ow.obstacles })
    this.events.once('shutdown', () => setWorldQuery(null))
    this.worldCtx = {
      playerX: () => ow.player.x,
      playerY: () => ow.player.y,
      canDestroyCrate: (wx, wy) => ow.canDestroyCrate(wx, wy),
      canDestroyDecor: (wx, wy) => ow.canDestroyDecor(wx, wy),
      canDestroyPost: (wx, wy) => ow.canDestroyPost(wx, wy),
      canDestroyGate: (wx, wy) => findGateAt(getLocalPlayer(), wx, wy) >= 0,
      canDestroyPlot: (wx, wy) => ow.canDestroyPlot(wx, wy),
      canDestroyPipe: (wx, wy) => ow.canDestroyPipe(wx, wy),
      canDestroyWood: (wx, wy) => ow.canDestroyWood(wx, wy),
      canDestroyTrough: (wx, wy) => {
        const dx = wx - ow.player.x
        const dy = wy - ow.player.y
        return dx * dx + dy * dy <= TOOL_RANGE * TOOL_RANGE && findTroughIndex(wx, wy) >= 0
      },
      canChopTree: (wx, wy) => ow.canChopTree(wx, wy),
      canMineRock: (wx, wy) => ow.canMineRock(wx, wy),
      canMount: () => ow.canMount(),
      canDismount: (wx, wy) => ow.canDismount(wx, wy),
      canOpenCrate: (wx, wy) => ow.canOpenCrate(wx, wy),
      canTalkToNpc: (wx, wy) => ow.npcs.talkableAt(wx, wy),
      canToggleGate: (wx, wy) => findGateAt(getLocalPlayer(), wx, wy) >= 0,
      findPlantableDirtSpot: (wx, wy) => findDirtSpot(wx, wy) !== null,
      isNearTiedRope: (wx, wy) => isNearTiedRope(null, wx, wy, ow.player.x, ow.player.y, TOOL_RANGE),
      isRopeAttached: () => isRopeAttached(LOCAL_PEER_ID, null),
      crateReach: () => CRATE_RANGE,
      placePreviewScale: OVERWORLD_CONTAINER_SCALE_MULT,
      gunReticle: () => gunReticle(getLocalPlayer()),

      get horseGear() { return ow.horseGear },
      set horseGear(v) { ow.horseGear = v },
    }
    this.clickHandlers = {
      untieRope: (wx, wy) => submitIntent({ kind: 'untie-rope', x: wx, y: wy }),

      eatFromSlot: () => ow.eatSelectedFood(),
      fireBullet: (tx, ty) => submitIntent({ kind: 'fire', tx, ty }),
      throwRope: (tx, ty) => submitIntent({ kind: 'throw-rope', tx, ty }),
      tryDestroyCrate: (wx, wy) => submitIntent({ kind: 'destroy-crate', x: wx, y: wy }),
      tryDestroyDecor: (wx, wy) => submitIntent({ kind: 'destroy-decor', x: wx, y: wy }),
      tryDestroyPost: (wx, wy) => submitIntent({ kind: 'destroy-post', x: wx, y: wy }),
      tryDestroyGate: (wx, wy) => submitIntent({ kind: 'destroy-gate', x: wx, y: wy }),
      tryDestroyPlot: (wx, wy) => submitIntent({ kind: 'destroy-plot', x: wx, y: wy }),
      tryDestroyPipe: (wx, wy) => submitIntent({ kind: 'destroy-pipe', x: wx, y: wy }),
      tryDestroyWood: (wx, wy) => submitIntent({ kind: 'pickup-floor', x: wx, y: wy }),
      tryDestroyTrough: (wx, wy) => submitIntent({ kind: 'destroy-trough', x: wx, y: wy }),
      tryChop: (wx, wy) => submitIntent({ kind: 'chop', x: wx, y: wy }),
      tryMine: (wx, wy) => submitIntent({ kind: 'mine', x: wx, y: wy }),
      tryDig: (wx, wy) => submitIntent({ kind: 'dig', x: wx, y: wy }),
      tryAxeEnemy: (wx, wy) => meleeTargetAt(getLocalPlayer(), wx, wy) && submitIntent({ kind: 'melee', x: wx, y: wy }),
      tryPlaceCrate: (wx, wy) => submitIntent({ kind: 'place-crate', x: wx, y: wy }),
      tryPlaceDecor: (wx, wy) => submitIntent({ kind: 'place-decor', x: wx, y: wy }),
      tryOpenCrate: (id) => ow.tryOpenCrate(id),
      tryToggleGate: (wx, wy) => submitIntent({ kind: 'toggle-gate', x: wx, y: wy }),
      tryPlantSapling: (wx, wy) => submitIntent({ kind: 'plant-sapling', x: wx, y: wy }),
      tryPlaceDeed: (wx, wy) => submitIntent({ kind: 'place-deed', x: wx, y: wy }),
      tryToolGeneric: (wx, wy) => ow.tryMalletClick(wx, wy),
      startPostDrag: (wx, wy) => ow.startPostDrag(wx, wy),
      tryPlacePlank: (wx, wy) => submitIntent({ kind: 'place-floor', x: wx, y: wy }),
      startTroughDrag: (wx, wy, kind) => ow.startTroughDrag(wx, wy, kind),
      startGateDrag: (wx, wy) => ow.startGateDrag(wx, wy),
      cycleHorseGear: () => {
        if (getLocalPlayer().mounted === null) return false
        ow.horseGear = (ow.horseGear + 1) % HORSE_GEAR_SPEEDS.length
        return true
      },
      tryMount: (id) => {
        if (!getLocalPlayer().carriedBandit) return submitIntent({ kind: 'mount' })
        ow.openCarryHonseMenu(id)
        return true
      },
      tryDismount: () => submitIntent({ kind: 'dismount' }),
    }

    if (!localState.menuPreview) {
      this.scene.launch('UI')
    }

    const kb = this.input.keyboard!
    this.wasd = kb.addKeys('W,A,S,D') as any
    this.arrows = kb.createCursorKeys()
    this.eKey = kb.addKey(Phaser.Input.Keyboard.KeyCodes.E)
    this.rKey = kb.addKey(Phaser.Input.Keyboard.KeyCodes.R)
    this.devToggleTroughFillKey = kb.addKey(Phaser.Input.Keyboard.KeyCodes.F2)

    kb.on('keydown-SHIFT', () => {
      const self = getLocalPlayer()
      const sel = self.inventory[self.selectedInventorySlot]
      if (!sel || (sel.type !== 'post' && sel.type !== 'cedar_post' && sel.type !== 'iron_post' && sel.type !== 'wood_wall')) return
      this.postDragDiagonal = !this.postDragDiagonal
    })

    kb.on(`keydown-${MALLET_CYCLE_KEY}`, () => {
      const self = getLocalPlayer()
      if (self.inventory[self.selectedInventorySlot]?.type !== 'mallet') return
      this.malletMode = MALLET_MODES[(this.malletModeIndex() + 1) % MALLET_MODES.length].terrain
      console.log(`[mallet] mode -> ${malletModeName(this.malletMode)}`)
    })

    kb.on(`keydown-${CALL_KEY}`, (e: KeyboardEvent) => { if (!e.repeat) this.startCall() })
    kb.on(`keyup-${CALL_KEY}`, () => this.endCall())

    kb.on(`keydown-${MALLET_WIDTH_KEY}`, () => {
      const self = getLocalPlayer()
      if (self.inventory[self.selectedInventorySlot]?.type !== 'mallet') return
      if (this.malletMode !== Terrain.Water) return
      this.malletRiverWidth = nextRiverWidth(this.malletRiverWidth)
      console.log(`[mallet] river width -> ${this.malletRiverWidth}`)
    })

    this.registry.events.on('buy-building', (plotId: EntityId, type: BuiltType) => {
      this.tryBuyAtPlot(plotId, type)
    })

    this.registry.events.on('interior-entered', () => {
      getLocalPlayer().playerInWorld = false
    })

    this.registry.events.on('interact-menu-dismissed', () => {
      this.interactMenuTarget = null
    })

    this.registry.events.on('interior-exited', () => {
      this.cameras.main.setVisible(true)
      this.inPopup = false
      getLocalPlayer().playerInWorld = true
      this.player.setVisible(true)
      this.playerShadow.setVisible(true)
      Phaser.Input.Keyboard.JustDown(this.eKey)
      if (this.preInteriorPos) {
        if (this.exitForceDir && this.preInteriorBuildingPos) {
          const bx = this.preInteriorBuildingPos.x
          const by = this.preInteriorBuildingPos.y
          if (this.preInteriorExitPos) {
            this.player.x = this.preInteriorExitPos.x
            this.player.y = this.preInteriorExitPos.y
          } else if (this.exitForceDir === 'south') {
            this.player.x = bx
            this.player.y = by + 25
          } else if (this.exitForceDir === 'left') {
            this.player.x = bx - 25
            this.player.y = by
          } else {
            this.player.x = bx + 25
            this.player.y = by
          }
        } else {
          const bx = this.preInteriorBuildingPos?.x ?? this.preInteriorPos.x
          const by = this.preInteriorBuildingPos?.y ?? this.preInteriorPos.y
          let dx = this.preInteriorPos.x - bx
          let dy = this.preInteriorPos.y - by
          const len = Math.sqrt(dx * dx + dy * dy)
          if (len > 0) { dx /= len; dy /= len }
          else { dy = 1 }
          this.player.x = this.preInteriorPos.x + dx * 5
          this.player.y = this.preInteriorPos.y + dy * 5
        }
        this.player.setDepth(this.player.y + PLAYER_DEPTH_DY)
        this.preInteriorPos = null
        this.preInteriorBuildingPos = null
        this.preInteriorExitPos = null
        this.exitForceDir = null
      }
      this.doorCheckBlocked = true
    })
  }

  private preInteriorPos: { x: number; y: number } | null = null
  private preInteriorBuildingPos: { x: number; y: number } | null = null
  private preInteriorExitPos: { x: number; y: number } | null = null
  private exitForceDir: 'south' | 'left' | 'right' | null = null

  private doorCheckBlocked = false

  rebakeTerrain() {
    this.chunkTerrain.markAllDirty()
  }

  private plotView(id: EntityId): PlotView {
    const view = this.plotViews.get(id)
    if (!view) throw new Error(`No view for plot ${id}`)
    return view
  }

  private insidePlotFootprint(x: number, y: number): boolean {
    for (const v of this.plotViews.values()) {
      if (Math.abs(x - v.x) < PLOT_SIZE / 2 && Math.abs(y - v.y) < PLOT_SIZE / 2) return true
    }
    return false
  }

  private enterPlotInterior(plotId: EntityId, type: BuiltType) {
    this.preInteriorPos = { x: this.player.x, y: this.player.y }
    const view = this.plotView(plotId)
    this.preInteriorBuildingPos = { x: view.x, y: view.y }
    this.inPopup = true
    this.doorCheckBlocked = true
    this.player.setVisible(false)
    this.playerShadow.setVisible(false)
    this.registry.events.emit('interior-entered')
    this.scene.run('Interior', { source: 'plot', buildingType: type, plotId })
    this.scene.bringToTop('Interior')
    this.scene.bringToTop('UI')
  }

  private enterWorldWell(wellIndex: number) {
    const wl = state.worldWells[wellIndex]
    this.preInteriorPos = { x: this.player.x, y: this.player.y }
    this.preInteriorBuildingPos = { x: wl.x, y: wl.y }
    this.inPopup = true
    this.doorCheckBlocked = true
    this.player.setVisible(false)
    this.playerShadow.setVisible(false)
    this.registry.events.emit('interior-entered')
    this.scene.run('Interior', { source: 'worldWell', wellIndex })
    this.scene.bringToTop('Interior')
    this.scene.bringToTop('UI')
  }

  private enterWorldStructure(structureIndex: number, type: WorldStructureType) {
    this.preInteriorPos = { x: this.player.x, y: this.player.y }
    const s = state.worldStructures[structureIndex]
    this.preInteriorBuildingPos = { x: s.x, y: s.y }
    this.preInteriorExitPos = s.door?.exit ?? null
    this.exitForceDir = type === 'abandoned_house' ? 'south'
      : type === 'long_house' ? (s.flipX ? 'left' : 'right')
      : type === 'barracks' ? 'right'
      : null
    this.cameras.main.setVisible(false)
    this.registry.events.emit('interior-entered')
    if (WALKABLE_TYPES.has(type)) prepareRoom(this.game, interiorKey(type, structureIndex))
    this.scene.run('Interior', { source: 'world', buildingType: type, structureIndex, flipX: s.flipX })
    this.scene.bringToTop('UI')
  }

  private tryBuyAtPlot(plotId: EntityId, type: BuiltType) {
    submitIntent({ kind: 'buy-building', plotId, type })
  }

  private plotTexture(plot: PlotState): string | null {
    if (plot.built === 'empty') return null
    return plot.built === 'workshop' && plot.level >= 2 ? 'workshop_l2' : plot.built
  }

  private syncPlots() {
    for (const plot of state.plots.values()) {
      const view = this.plotViews.get(plot.id) ?? attachPlotView(this, plot, this.plotViews, {
        onPipeClick: (wx, wy) => this.handlePipeClick(wx, wy),
        onDestroyPlot: (wx, wy) => submitIntent({ kind: 'destroy-plot', x: wx, y: wy }),
      })
      const want = this.plotTexture(plot)
      if (want !== view.shown) this.applyPlotLook(plot, view, want)
      const bubble = this.depotBubbles.get(plot.id)
      if (plot.built === 'depot') {
        if (!plot.depotOrder) plot.depotOrder = rollDepotOrder()
        if (bubble?.order !== plot.depotOrder) this.buildDepotBubbles(plot)
      } else if (bubble) {
        bubble.container.destroy()
        this.depotBubbles.delete(plot.id)
      }
    }
  }

  private static PLOT_BUILDING_BLOCK = 48

  private applyPlotLook(plot: PlotState, view: PlotView, want: string | null) {
    const previous = view.shown
    view.shown = want
    view.priceTag.setVisible(want === null)
    if (want === null) {
      if (view.building) { view.building.destroy(); view.building = null }
      if (view.nameLabel) { view.nameLabel.destroy(); view.nameLabel = null }
      const blocker = this.plotBlockers.get(plot.id)
      if (blocker) {
        const i = this.obstacles.indexOf(blocker.obs)
        if (i !== -1) this.obstacles.splice(i, 1)
        this.matter.world.remove(blocker.body)
        this.plotBlockers.delete(plot.id)
      }
      if (previous !== null) this.spawnParticles(view.x, view.y, spriteColors(previous))
      return
    }
    if (view.building) {
      view.building.setTexture(want)
      return
    }
    view.building = this.add.sprite(view.x, view.y, want).setScale(SPRITE_SCALE).setDepth(view.y + 8)
    const B = Overworld.PLOT_BUILDING_BLOCK
    const obs = { x: view.x - B / 2, y: view.y - B / 2, w: B, h: B, kind: 'building' as ObstacleKind }
    this.obstacles.push(obs)
    this.plotBlockers.set(plot.id, { obs, body: this.addBlocker(obs) })
    const def = BUILDINGS[plot.built as BuiltType]
    view.nameLabel = createOutlinedLabel(
      this,
      view.x,
      view.y - PLOT_SIZE / 2 - 4,
      def.name,
      'mainSmall',
      FONT.desc,
      COLORS.white,
      COLORS.black,
      2,
    ).setDepth(100000)
  }

  private static DIG_SPRITE_DEPTH = 100000
  private static DIG_PARTICLE_INTERVAL_MS = 400

  private placeTree(x: number, y: number) {
    const entry = addWildTree(x, y)
    if (this.treeInCullRange(entry.x, entry.y)) this.instantiateTree(entry)
  }

  private instantiateTree(entry: TreeEntry) {
    const { x: tx, y: ty } = entry
    const key = `${tx},${ty}`
    if (this.liveTrees.has(key) || this.plantedTreeSprites.has(key)) return

    if (entry.stage === 'sapling') { this.instantiateSapling(entry); return }

    if (entry.stage !== 'stump') {
      const shadow = this.add.sprite(tx, ty + 26, 'tree_shadow').setScale(3).setDepth(ty + 17).setAlpha(0.3).setOrigin(0.3, 0.5)
      this.treeShadowSprites.set(key, shadow)
    }

    const tex = entry.stage === 'stump' ? 'cottonwood_stump'
      : entry.stage === 'dead' ? 'cottonwood_dead'
      : 'cottonwood'
    const sprite = this.add.sprite(tx, ty, tex).setScale(3).setDepth(ty + 8)
    this.liveTrees.set(key, { entry, sprite, hitsSeen: sharedState.treeChopHits.get(key) ?? 0 })

    const trunk = this.makeTreeTrunkObstacle(tx, ty)
    this.obstacles.push(trunk)
    const body = this.addBlocker(trunk)
    this.activeTreeBodies.set(key, { obs: trunk, body })
  }

  private instantiateSapling(entry: { x: number; y: number }) {
    const key = `${entry.x},${entry.y}`
    if (this.plantedTreeSprites.has(key)) return
    const sprite = this.add.sprite(entry.x, entry.y, 'planted_cottonwood_sapling').setScale(2).setDepth(2)
    this.plantedTreeSprites.set(key, sprite)
  }

  private deinstantiateTree(x: number, y: number) {
    const key = `${x},${y}`
    const live = this.liveTrees.get(key)
    if (live) { live.sprite.destroy(); this.liveTrees.delete(key) }
    const sapling = this.plantedTreeSprites.get(key)
    if (sapling) { sapling.destroy(); this.plantedTreeSprites.delete(key) }
    const shadow = this.treeShadowSprites.get(key)
    if (shadow) { shadow.destroy(); this.treeShadowSprites.delete(key) }
    const bodyEntry = this.activeTreeBodies.get(key)
    if (bodyEntry) {
      const oi = this.obstacles.indexOf(bodyEntry.obs)
      if (oi !== -1) this.obstacles.splice(oi, 1)
      this.matter.world.remove(bodyEntry.body)
      this.activeTreeBodies.delete(key)
    }
  }

  private placeBush(x: number, y: number) {
    const bx = Math.floor(x)
    const by = Math.floor(y)
    this.worldBushes.set(`${bx},${by}`, { x: bx, y: by })
  }

  private instantiateBush(entry: { x: number; y: number }) {
    const key = `${entry.x},${entry.y}`
    if (this.bushSprites.has(key)) return
    const sprite = this.add.sprite(entry.x, entry.y, 'bush').setScale(2).setDepth(entry.y)
    this.bushSprites.set(key, sprite)
  }

  private deinstantiateBush(x: number, y: number) {
    const key = `${x},${y}`
    const sprite = this.bushSprites.get(key)
    if (sprite) { sprite.destroy(); this.bushSprites.delete(key) }
  }

  private cullBushes() {
    const view = this.cameras.main.worldView
    const cm = TREE_CULL_MARGIN
    const dm = TREE_CULL_DESTROY_MARGIN
    for (const entry of this.worldBushes.values()) {
      const key = `${entry.x},${entry.y}`
      const live = this.bushSprites.has(key)
      const inCreate = entry.x >= view.x - cm && entry.x <= view.right + cm && entry.y >= view.y - cm && entry.y <= view.bottom + cm
      if (inCreate && !live) {
        this.instantiateBush(entry)
      } else if (live) {
        const inKeep = entry.x >= view.x - dm && entry.x <= view.right + dm && entry.y >= view.y - dm && entry.y <= view.bottom + dm
        if (!inKeep) this.deinstantiateBush(entry.x, entry.y)
      }
    }
  }

  private tryTalkToNpc(clickX: number, clickY: number): boolean {
    const ui = this.scene.get('UI') as UI
    if (ui.isDialogueOpen() || ui.dialogueInputConsumed()) return false
    const key = this.npcs.talkableAt(clickX, clickY)
    if (key === null) return false
    this.npcs.talk(key)
    return true
  }

  private findNearestInteractable(px: number, py: number): Interactable | null {
    const ui = this.scene.get('UI') as UI
    let best: Interactable | null = null
    let bestSq = Infinity

    if (!ui.isCrateOpen()) {
      const crateSq = CRATE_RANGE * CRATE_RANGE
      for (const { crate: c } of this.crates.all()) {
        const dx = c.x - px
        const dy = c.y - py
        const d = dx * dx + dy * dy
        if (d <= crateSq && d < bestSq) {
          bestSq = d
          best = { x: c.x, y: c.y, promptDy: -16, rangeSq: crateSq, options: [{ label: 'Open', act: () => this.tryOpenCrate(c.id) }] }
        }
      }
    }

    if (getLocalPlayer().mounted === null) {
      const body = this.bandits.nearestLootableBody(px, py)
      if (body) {
        const d = (body.x - px) * (body.x - px) + (body.y - py) * (body.y - py)
        if (d < bestSq) {
          bestSq = d
          const bodyId = body.id
          best = { x: body.x, y: body.y, promptDy: -12, rangeSq: BODY_LOOT_RANGE * BODY_LOOT_RANGE, options: [{ label: 'Loot', act: () => { this.registry.events.emit('open-body', bodyId) } }] }
        }
      }
      const ba = this.bandits.nearestManacled(px, py)
      if (ba) {
        const d = (ba.x - px) * (ba.x - px) + (ba.y - py) * (ba.y - py)
        if (d < bestSq) {
          bestSq = d
          best = { x: ba.x, y: ba.y, promptDy: -24, rangeSq: MANACLED_INTERACT_RANGE * MANACLED_INTERACT_RANGE, options: this.bandits.manacledMenuOptions(ba.id) }
        }
      }
      const npc = this.npcs.nearestTalkable(px, py)
      if (npc && npc.distSq < bestSq) {
        bestSq = npc.distSq
        const npcKey = npc.key
        best = {
          x: npc.x, y: npc.y, promptDy: -24, rangeSq: NPC_TALK_RANGE * NPC_TALK_RANGE,
          options: [{ label: 'Talk', act: () => this.npcs.talk(npcKey) }],
        }
      }
      const signSq = 60 * 60
      for (let i = 0; i < state.trailSigns.length; i++) {
        const s = state.trailSigns[i]
        const dx = s.x - px
        const dy = s.y - py
        const d = dx * dx + dy * dy
        if (d <= signSq && d < bestSq) {
          bestSq = d
          const sign = s
          best = {
            x: sign.x, y: sign.y, promptDy: -20, rangeSq: signSq,
            options: [
              { label: 'Read', act: () => {
                this.registry.events.emit('open-dialogue', [
                  { header: 'MARCY TRAIL', text: `W - FT. WORTH  ${sign.fwMiles} MI` },
                  { header: 'MARCY TRAIL', text: `E - LAS SALINAS  ${sign.lsMiles} MI` },
                ])
              }},
            ],
          }
        }
      }
      const deadTravelerSq = 60 * 60
      for (const dt of [...this.siteDeadTravelers, ...state.graves]) {
        const dx = dt.x - px
        const dy = dt.y - py
        const d = dx * dx + dy * dy
        if (d <= deadTravelerSq && d < bestSq) {
          bestSq = d
          const t = dt
          best = {
            x: t.x, y: t.y, promptDy: -14, rangeSq: deadTravelerSq,
            options: [
              { label: 'Examine', act: () => {
                this.registry.events.emit('open-dialogue', [{ header: t.header, text: t.text }])
              }},
            ],
          }
        }
      }
      const crossroadsSq = 70 * 70
      for (let i = 0; i < state.crossroadsSigns.length; i++) {
        const s = state.crossroadsSigns[i]
        const dx = s.x - px
        const dy = s.y - py
        const d = dx * dx + dy * dy
        if (d <= crossroadsSq && d < bestSq) {
          bestSq = d
          const sign = s
          best = {
            x: sign.x, y: sign.y, promptDy: -30, rangeSq: crossroadsSq,
            options: [
              { label: 'Read', act: () => {
                this.registry.events.emit('open-dialogue', [
                  { header: 'MARCY TRAIL', text: 'W - FT. WORTH  30 MI' },
                  { header: 'MARCY TRAIL', text: 'E - LAS SALINAS  100 MI' },
                  { header: 'PRESTON ROAD', text: 'N - PRESTON  62 MI' },
                  { header: 'PRESTON ROAD', text: 'S - DALLAS  27 MI' },
                ])
              }},
            ],
          }
        }
      }
    }

    return best
  }

  private openInteractMenu(target: Interactable) {
    this.interactMenuTarget = target
    this.ePrompt.setVisible(false)
    const cam = this.cameras.main
    const sx = target.x - cam.scrollX
    const sy = target.y + target.promptDy - cam.scrollY
    this.registry.events.emit('open-interact-menu', target.options, sx, sy)
  }

  private closeInteractMenu() {
    this.interactMenuTarget = null
    this.registry.events.emit('close-interact-menu')
  }

  private openCarryHonseMenu(honseId: EntityId) {
    const h = state.honses.get(honseId)
    if (!h) return
    const target: Interactable = {
      x: h.x, y: h.y, promptDy: -24, rangeSq: MOUNT_RANGE * MOUNT_RANGE,
      options: [
        { label: 'Ride', act: () => {
          submitIntent({ kind: 'put-down-bandit' })
          submitIntent({ kind: 'mount' })
        }},
        { label: 'Place Bandit', act: () => {
          submitIntent({ kind: 'place-bandit-on-honse', honseId: h.id })
        }},
      ],
    }
    this.openInteractMenu(target)
  }

  private shakeFormation(formKey: string) {
    const container = this.rockContainers.get(formKey)
    if (!container) return
    this.tweens.killTweensOf(container)
    container.x = 0
    this.tweens.add({
      targets: container,
      x: 1,
      duration: 30,
      yoyo: true,
      repeat: 2,
      ease: 'Sine.inOut',
      onComplete: () => { container.x = 0 },
    })
  }

  private syncRocks() {
    let changed: Set<string> | null = null
    let shaken: Set<string> | null = null
    for (const [key, sprite] of this.rockSprites) {
      const tile = rockTile(key)
      if (!tile) continue
      if (!isTileStanding(key)) {
        this.spawnParticles(tile.x, tile.y, spriteColors(sprite.texture.key))
        sprite.destroy()
        this.rockSprites.delete(key)
        this.rockHitsSeen.delete(key)
        changed ??= new Set()
        changed.add(tile.formKey)
        continue
      }
      const hits = sharedState.rockMineHits.get(key) ?? 0
      if (hits > (this.rockHitsSeen.get(key) ?? 0)) {
        shaken ??= new Set()
        shaken.add(tile.formKey)
      }
      if (hits > 0) this.rockHitsSeen.set(key, hits)
      else this.rockHitsSeen.delete(key)
    }
    if (changed) for (const formKey of changed) {
      const formation = rockFormation(formKey)
      if (formation) this.rebuildRockCollision(formation)
    }
    if (shaken) for (const formKey of shaken) this.shakeFormation(formKey)
  }

  private rebuildRockCollision(formation: RockFormation) {
    for (const entry of this.rockCollision.get(formation.key) ?? []) {
      const i = this.obstacles.indexOf(entry.obs)
      if (i !== -1) this.obstacles.splice(i, 1)
      this.matter.world.remove(entry.body)
    }
    const standing = formation.tiles.filter(t => isTileStanding(t.key))
    const boxes = standing.length === formation.tiles.length
      ? [{ x: formation.x - ROCK_TILE / 2, y: formation.y - ROCK_TILE / 2, w: ROCK_TILE * 3, h: ROCK_TILE - 6, kind: 'rock' as ObstacleKind }]
      : standing.map(t => ({ x: t.x - ROCK_TILE / 2, y: t.y - ROCK_TILE / 2, w: ROCK_TILE, h: ROCK_TILE, kind: 'rock' as ObstacleKind }))
    const entries = boxes.map(obs => {
      this.obstacles.push(obs)
      return { obs, body: this.addBlocker(obs) }
    })
    this.rockCollision.set(formation.key, entries)
  }

  canDestroyPost(wx: number, wy: number): boolean {
    const dx = wx - this.player.x
    const dy = wy - this.player.y
    if (dx * dx + dy * dy > TOOL_RANGE * TOOL_RANGE) return false
    return findDestroyablePost(wx, wy) >= 0
  }

  canDestroyCrate(wx: number, wy: number): boolean {
    const dx = wx - this.player.x
    const dy = wy - this.player.y
    return dx * dx + dy * dy <= TOOL_RANGE * TOOL_RANGE && findCrateAt(wx, wy, CRATE_HIT_RADIUS, undefined) !== null
  }

  canDestroyDecor(wx: number, wy: number): boolean {
    const dx = wx - this.player.x
    const dy = wy - this.player.y
    return dx * dx + dy * dy <= TOOL_RANGE * TOOL_RANGE && findDecorIndex(state.placedDecor, wx, wy, DECOR_HIT_RADIUS * OVERWORLD_DECOR_SCALE_MULT, IDENTITY_SPACE) >= 0
  }

  canDestroyPipe(wx: number, wy: number): boolean {
    const dx = wx - this.player.x
    const dy = wy - this.player.y
    return dx * dx + dy * dy <= TOOL_RANGE * TOOL_RANGE && findPipeAt(wx, wy) !== null
  }

  canDestroyPlot(wx: number, wy: number): boolean {
    const dx = wx - this.player.x
    const dy = wy - this.player.y
    return dx * dx + dy * dy <= TOOL_RANGE * TOOL_RANGE && findDestroyablePlot(wx, wy) !== null
  }

  canOpenCrate(wx: number, wy: number): EntityId | null {
    const id = this.crates.underPointer(wx, wy)
    const c = id !== null ? this.crates.get(id) : undefined
    if (!c) return null
    const pdx = c.x - this.player.x
    const pdy = c.y - this.player.y
    if (pdx * pdx + pdy * pdy > CRATE_RANGE * CRATE_RANGE) return null
    return c.id
  }

  canChopTree(wx: number, wy: number): boolean {
    const dx = wx - this.player.x
    const dy = wy - this.player.y
    if (dx * dx + dy * dy > TOOL_RANGE * TOOL_RANGE) return false
    return findChoppableTree(wx, wy) !== null
  }

  canMineRock(wx: number, wy: number): boolean {
    const dx = wx - this.player.x
    const dy = wy - this.player.y
    if (dx * dx + dy * dy > TOOL_RANGE * TOOL_RANGE) return false
    return findMineTarget(wx, wy) !== null
  }

  canMount(): EntityId | null {
    const rangeSq = MOUNT_RANGE * MOUNT_RANGE
    for (const h of state.honses.values()) {
      if (!HONSE_TRAITS[h.species].mountable) continue
      const dx = h.x - this.player.x
      const dy = h.y - this.player.y
      if (dx * dx + dy * dy <= rangeSq) return h.id
    }
    return null
  }

  canDismount(wx: number, wy: number): EntityId | null {
    const mounted = getLocalPlayer().mounted
    if (mounted === null) return null
    const h = state.honses.get(mounted)
    if (!h) return null
    const dx = h.x - wx
    const dy = h.y - wy
    return dx * dx + dy * dy <= MOUNT_RANGE * MOUNT_RANGE ? mounted : null
  }

  resolveOverworldAction(worldX: number, worldY: number): OverworldAction | null {
    const ui = this.scene.get('UI') as UI
    const holding = ui.getDragController()?.isHolding() ?? false
    return resolveAction(this.worldCtx, worldX, worldY, holding)
  }

  private shakeTree(sprite: Phaser.GameObjects.Sprite, baseX: number) {
    this.tweens.killTweensOf(sprite)
    sprite.x = baseX
    this.tweens.add({
      targets: sprite,
      x: baseX + 2,
      duration: 40,
      yoyo: true,
      repeat: 3,
      ease: 'Sine.inOut',
      onComplete: () => { sprite.x = baseX },
    })
  }

  private syncTreeChops() {
    syncFelledWildTrees()
    this.plantedKeys.clear()
    for (const t of state.plantedTrees) {
      const key = `${t.x},${t.y}`
      this.plantedKeys.add(key)
      const saplingLive = this.plantedTreeSprites.has(key)
      if (t.stage === 'sapling') {
        if (!saplingLive && this.treeInCullRange(t.x, t.y)) this.instantiateSapling(t)
      } else if (saplingLive) {
        this.deinstantiateTree(t.x, t.y)
        this.instantiateTree(t)
      }
    }
    for (const key of this.plantedTreeSprites.keys()) {
      if (this.plantedKeys.has(key)) continue
      const comma = key.indexOf(',')
      this.deinstantiateTree(Number(key.slice(0, comma)), Number(key.slice(comma + 1)))
    }
    for (const [key, live] of this.liveTrees) {
      const hits = sharedState.treeChopHits.get(key) ?? 0
      if (live.entry.stage === 'stump' && live.sprite.texture.key !== 'cottonwood_stump') this.playTreeFall(key, live.entry, live.sprite)
      else if (hits > live.hitsSeen) this.shakeTree(live.sprite, live.entry.x)
      live.hitsSeen = hits
    }
  }

  private playTreeFall(key: string, t: TreeEntry, sprite: Phaser.GameObjects.Sprite) {
    const fallingTexture = sprite.texture.key
    this.tweens.killTweensOf(sprite)
    sprite.x = t.x
    sprite.setTexture('cottonwood_stump')
    const shadow = this.treeShadowSprites.get(key)
    if (shadow) { shadow.destroy(); this.treeShadowSprites.delete(key) }

    const dir = treeFallDir(t)
    const CUT_ROW = 11
    const cutFrac = CUT_ROW / 16
    const falling = this.add.sprite(t.x, t.y + 9, fallingTexture)
      .setScale(3)
      .setOrigin(0.5, cutFrac)
      .setCrop(0, 0, 12, CUT_ROW)
      .setDepth(t.y + 19)
    this.tweens.chain({
      targets: falling,
      completeDelay: TREE_REST_MS,
      onComplete: () => falling.destroy(),
      tweens: [
        {
          x: t.x + dir * 6,
          duration: TREE_SLIDE_MS,
          ease: 'Quad.easeOut',
        },
        {
          rotation: dir * Math.PI / 2,
          x: t.x + dir * TREE_LOG_DX,
          y: t.y + 9 + 4,
          duration: TREE_TIP_MS,
          ease: 'Quad.easeIn',
        },
      ],
    })
  }

  private makeTreeTrunkObstacle(tx: number, ty: number) {
    const TRUNK_W = 8
    const TRUNK_H = 2
    const footY = ty + 18
    return {
      x: tx - TRUNK_W / 2,
      y: footY - TRUNK_H / 2,
      w: TRUNK_W,
      h: TRUNK_H,
      kind: 'tree' as ObstacleKind,
    }
  }

  private static POST_BLOCKER_H = 12
  private makePostBlocker(obs: { x: number; y: number; w: number; h: number }): MatterJS.BodyType {
    const cy = obs.y + obs.h / 2
    const blockerH = Math.max(Overworld.POST_BLOCKER_H, obs.h)
    return this.addBlocker({ x: obs.x, y: cy - blockerH / 2, w: obs.w, h: blockerH })
  }

  private makeTroughBlocker(cx: number, cy: number, w: number, h: number): MatterJS.BodyType {
    return this.matter.add.rectangle(
      cx,
      cy,
      w,
      h,
      { isStatic: true, collisionFilter: { category: CAT_WATER, mask: 0xFFFFFFFF } },
    )
  }

  private rebuildTroughCollision() {
    for (const entry of this.placedTroughCollision) {
      const oi = this.obstacles.indexOf(entry.obs)
      if (oi !== -1) this.obstacles.splice(oi, 1)
      this.matter.world.remove(entry.body)
    }
    this.placedTroughCollision.length = 0
    const T = WOOD_TILE
    for (const t of state.placedTroughs) {
      const tileObs = { ...troughObstacleBox(t.x, t.y), kind: 'trough' as ObstacleKind }
      const tileBody = this.makeTroughBlocker(t.x, t.y - TROUGH_SOUTH_TRIM / 2, T, T - TROUGH_SOUTH_TRIM)
      this.obstacles.push(tileObs)
      this.placedTroughCollision.push({ obs: tileObs, body: tileBody })
      for (const s of troughSeams(t.x, t.y, (cx, cy) => hasTroughAt(cx, cy, t.kind))) {
        const seamObs = { x: s.cx - s.w / 2, y: s.cy - s.h / 2, w: s.w, h: s.h, kind: 'trough' as ObstacleKind }
        const seamBody = this.makeTroughBlocker(s.cx, s.cy, s.w, s.h)
        this.obstacles.push(seamObs)
        this.placedTroughCollision.push({ obs: seamObs, body: seamBody })
      }
    }
  }

  private solidBlockedAt(px: number, py: number, ignoreHonseId: EntityId): boolean {
    const half = PLAYER_HALF
    for (const o of this.obstacles) {
      if (o.kind === 'building') continue
      if (aabbOverlap(px, py, half, o.x, o.y, o.w, o.h)) return true
    }
    for (const h of state.honses.values()) {
      if (h.id === ignoreHonseId) continue
      const b = getHonseBodyAABB(h)
      if (aabbOverlap(px, py, half, b.x, b.y, b.w, b.h)) return true
    }
    return false
  }

  private static HONSE_KNOCKBACK_V = 6
  private static ENEMY_HURT_MS = 400
  private static ENEMY_DEATH_MS = 200

  private updateBullets(dt: number) {
    if (!isSimulating()) advanceBullets(null, dt)
    else stepBullets(null, dt, (b: Bullet) => {
      if (b.owner === null) {
        const hit = playerHitBy(b)
        if (hit !== null) {
          this.damagePlayer(hit, BANDIT_BULLET_DAMAGE)
          return true
        }
      } else {
        if (this.coyotes.bulletHit(b)) return true
        if (this.bandits.bulletHit(b)) return true
      }

      for (const o of this.obstacles) {
        if (o.kind === 'trough') continue
        if (b.x >= o.x && b.x <= o.x + o.w && b.y >= o.y && b.y <= o.y + o.h) {
          return true
        }
      }

      const shooterMount = b.owner === null ? null : getPlayer(b.owner)?.mounted ?? null
      for (const h of state.honses.values()) {
        if (h.id === shooterMount) continue
        if (h.dying) continue
        const hb = getHonseBodyAABB(h)
        if (b.x >= hb.x && b.x <= hb.x + hb.w && b.y >= hb.y && b.y <= hb.y + hb.h) {
          this.damageHonse(h, BULLET_DAMAGE, b.x, b.y)
          return true
        }
      }

      return false
    })
    this.bulletViews.sync(bulletsIn(null))
  }

  private damageHonse(h: Honse, amount: number, fromX: number, fromY: number) {
    if (h.dying) return
    h.health -= amount
    h.hurtUntil = state.gameTime + Overworld.ENEMY_HURT_MS
    spookHonse(h, fromX, fromY, state.gameTime, worldRoll, true)
    let kx = h.x - fromX
    let ky = h.y - fromY
    const len = Math.sqrt(kx * kx + ky * ky) || 1
    kx /= len; ky /= len
    h.knockbackUntil = state.gameTime + ENEMY_KNOCKBACK_MS
    const mb = this.honseBodies.get(h.id)
    if (mb) {
      if (mb.isSleeping) { mb.isSleeping = false; (mb as any).sleepCounter = 0 }
      this.matter.body.setVelocity(mb, { x: kx * Overworld.HONSE_KNOCKBACK_V, y: ky * Overworld.HONSE_KNOCKBACK_V })
    }
    if (h.health <= 0) {
      h.dying = true
      h.hurtUntil = state.gameTime + Overworld.ENEMY_DEATH_MS
    }
  }

  damagePlayer(peerId: PeerId, amount: number): boolean {
    if (devFlags.godMode && peerId === LOCAL_PEER_ID) return false
    const p = getPlayer(peerId)
    if (!p || p.health === 0) return false
    if (state.gameTime < p.invulnerableUntil) return false
    p.changeHealth(-amount)
    if (p.health === 0) {
      this.killPlayer(peerId)
      return true
    }
    p.invulnerableUntil = state.gameTime + PLAYER_IFRAME_MS
    p.hurtCount++
    return true
  }

  private killPlayer(peerId: PeerId) {
    const p = getPlayer(peerId)
    if (!p) return
    const grave = placeGrave(p.playerX, p.playerY, p.name)
    const items = p.takeAllItems()
    if (state.worldSettings.deathChest === true) placeDeathChest(items, grave.x, grave.y)
    dismountPlayer(p)
    putDownBandit(p)
    if (peerId === LOCAL_PEER_ID) {
      this.closeInteractMenu()
      this.input.enabled = false
      this.input.keyboard!.enabled = false
      const elapsed = state.gameTime
      ditherSwap(this.game, () => {
        this.player.setVisible(false)
        this.playerShadow.setVisible(false)
        this.registry.events.emit('player-died', elapsed)
      })
    }
  }

  private respawnLocal() {
    if (!submitIntent({ kind: 'respawn' })) return
    const p = getLocalPlayer()
    this.player.setPosition(p.respawnX, p.respawnY).setVisible(true)
    this.playerShadow.setVisible(true)
    this.playerLastX = this.player.x
    this.playerLastY = this.player.y
    this.wasInSafeZone = this.playerInSafeZone()
    this.input.enabled = true
    this.input.keyboard!.enabled = true
    this.input.keyboard!.resetKeys()
  }

  private placeOffSaddle(honseId: EntityId) {
    this.horseGear = 0
    const h = state.honses.get(honseId)
    const south = h ? h.y + 12 : this.player.y + 14
    const north = h ? h.y - 12 : this.player.y - 14
    this.player.y = this.solidBlockedAt(this.player.x, south, honseId) ? north : south
  }

  private syncHonseRiders() {
    for (const [id, sprites] of this.honseBanditSprites) {
      if (state.honseBanditRiders.has(id) && state.honses.has(id)) continue
      sprites.bandit.destroy()
      sprites.manacles.destroy()
      this.honseBanditSprites.delete(id)
    }
    for (const id of state.honseBanditRiders.keys()) {
      if (this.honseBanditSprites.has(id)) continue
      const h = state.honses.get(id)
      if (h) this.createHonseRiderSprites(h)
    }
  }

  private drainLocalEvents() {
    const self = getLocalPlayer()
    if (this.lastLocalMount !== null && self.mounted === null) this.placeOffSaddle(this.lastLocalMount)
    this.lastLocalMount = self.mounted
    if (isSimulating()) for (const cmd of sharedState.takeNpcCommands()) this.npcs.applyCommand(cmd)
    const ui = this.scene.get('UI') as UI
    if (!ui.isDialogueOpen()) {
      const start = self.dialogueStarts.shift()
      if (start) runDialogue(this.registry.events, start.graphId, { npcX: start.npcX, npcY: start.npcY })
    }
  }

  private syncGraves() {
    for (let i = this.graveSprites.length; i < state.graves.length; i++) {
      const t = state.graves[i]
      this.graveSprites.push(this.add.sprite(t.x, t.y, t.sprite).setScale(GRAVE_SCALE).setDepth(t.y))
    }
  }

  private playerInSafeZone(): boolean {
    return inSafeZone(this.player.x, this.player.y)
  }

  private collidesAt(px: number, py: number, ignoreHonseId?: EntityId, checkBuildings = ignoreHonseId !== undefined, ignoreAllHonses = false): boolean {
    const half = PLAYER_HALF
    this.ensureObstacleGrid()
    const c0 = Math.floor((px - half) / OBSTACLE_GRID_CELL)
    const c1 = Math.floor((px + half) / OBSTACLE_GRID_CELL)
    const r0 = Math.floor((py - half) / OBSTACLE_GRID_CELL)
    const r1 = Math.floor((py + half) / OBSTACLE_GRID_CELL)
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const cell = this.obstacleGrid.get(`${c},${r}`)
        if (!cell) continue
        for (const o of cell) {
          if (!checkBuildings && o.kind === 'building') continue
          if (aabbOverlap(px, py, half, o.x, o.y, o.w, o.h)) return true
        }
      }
    }
    if (!ignoreAllHonses) {
      for (const h of state.honses.values()) {
        if (h.id === ignoreHonseId) continue
        const b = getHonseBodyAABB(h)
        if (aabbOverlap(px, py, half, b.x, b.y, b.w, b.h)) return true
      }
    }
    return false
  }

  private driveBodyOnSlope(h: Honse, mb: MatterJS.BodyType, groundVx: number, groundVy: number) {
    const next = slopeStep(h, groundVx, groundVy)
    const screenVx = next.x - h.x
    const screenVy = next.y - h.y
    this.matter.body.setVelocity(mb, { x: screenVx, y: screenVy })
    this.bodyLifts.set(h.id, { x: h.x, y: h.y, groundY: h.y + h.lift, groundVy, screenVx, screenVy })
  }

  private settleBodyLift(h: Honse) {
    const drive = this.bodyLifts.get(h.id)
    if (!drive) return
    this.bodyLifts.delete(h.id)
    const steps = Math.abs(drive.screenVx) > BODY_LIFT_EPSILON ? (h.x - drive.x) / drive.screenVx
      : Math.abs(drive.screenVy) > BODY_LIFT_EPSILON ? (h.y - drive.y) / drive.screenVy
      : 0
    const groundY = drive.groundY + Math.max(0, steps) * drive.groundVy
    h.lift = groundLiftAt(h.x, groundY)
  }

  private startCall() {
    const self = getLocalPlayer()
    if (self.inventory[self.selectedInventorySlot]?.type === 'mallet') return
    if (self.interior || !this.cameras.main.visible) return
    if (cattleNear(state.honses, this.player.x, this.player.y, CALL_PROMPT_RADIUS).length === 0) return
    this.callRing?.destroy()
    this.callRing = this.add.graphics().setDepth(DECOR_DEPTH + 1)
    this.callHeldMs = 0
    this.callPulseMs = CALL_PULSE_MS
    this.callSpin = 0
  }

  private endCall() {
    this.callRing?.destroy()
    this.callRing = null
  }

  private updateCall(dt: number) {
    const ring = this.callRing
    if (!ring) return
    const self = getLocalPlayer()
    if (self.interior || self.inventory[self.selectedInventorySlot]?.type === 'mallet') { this.endCall(); return }
    this.callHeldMs += dt
    if (this.callHeldMs >= CALL_HOLD_MAX_MS) { this.endCall(); return }
    const life = this.callHeldMs / CALL_HOLD_MAX_MS
    this.callSpin += CALL_RING_SPIN * Math.sin(Math.PI * life) * dt / 1000
    const grow = Math.min(1, this.callHeldMs / CALL_RING_GROW_MS)
    const eased = 0.5 - 0.5 * Math.cos(Math.PI * grow)
    const radius = CALL_RING_START + (CALL_RADIUS - CALL_RING_START) * eased
    this.callPulseMs += dt
    if (this.callPulseMs >= CALL_PULSE_MS) {
      this.callPulseMs = 0
      submitIntent({ kind: 'call-cattle', radius })
    }
    const cx = this.player.x
    const cy = this.player.y + PLAYER_SHADOW.dy
    const dashArc = (Math.PI * 2 / CALL_RING_DASHES) * CALL_RING_DASH_FILL
    ring.clear()
    ring.lineStyle(CALL_RING_WIDTH, PLAYER_SHIRT_COLORS[self.colorIndex], 1)
    for (let i = 0; i < CALL_RING_DASHES; i++) {
      const a = this.callSpin + (i / CALL_RING_DASHES) * Math.PI * 2
      ring.beginPath()
      for (let k = 0; k <= CALL_RING_DASH_POINTS; k++) {
        const t = a + dashArc * (k / CALL_RING_DASH_POINTS)
        const px = cx + Math.cos(t) * radius
        const py = cy + Math.sin(t) * radius * CALL_OVAL_RATIO
        if (k === 0) ring.moveTo(px, py)
        else ring.lineTo(px, py)
      }
      ring.strokePath()
    }
  }

  private ensureObstacleGrid() {
    const frame = this.game.loop.frame
    if (this.obstacleGridFrame === frame) return
    this.obstacleGridFrame = frame
    this.obstacleGrid.clear()
    for (const o of this.obstacles) {
      const c0 = Math.floor(o.x / OBSTACLE_GRID_CELL)
      const c1 = Math.floor((o.x + o.w) / OBSTACLE_GRID_CELL)
      const r0 = Math.floor(o.y / OBSTACLE_GRID_CELL)
      const r1 = Math.floor((o.y + o.h) / OBSTACLE_GRID_CELL)
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const key = `${c},${r}`
          const cell = this.obstacleGrid.get(key)
          if (cell) cell.push(o)
          else this.obstacleGrid.set(key, [o])
        }
      }
    }
  }

  spawnRockFormation(x: number, y: number) {
    const formation = addRockFormation(x, y)
    const container = this.add.container(0, 0).setDepth(y)
    this.rockContainers.set(formation.key, container)
    for (const t of formation.tiles) {
      if (!isTileStanding(t.key)) continue
      const sprite = this.makeRockSprite(t, y + ROCK_TILE / 2).setDepth(y)
      container.add(sprite)
      this.rockSprites.set(t.key, sprite)
      const hits = sharedState.rockMineHits.get(t.key) ?? 0
      if (hits > 0) this.rockHitsSeen.set(t.key, hits)
    }
    this.rebuildRockCollision(formation)
  }

  private makeRockSprite(t: RockTile, bottomY: number): Phaser.GameObjects.Sprite {
    const BUMP_W = 8, BUMP_H = 11, TOP_ROWS = 5
    switch (t.piece) {
      case 'left': return this.add.sprite(t.x, t.y, 'rock_tl').setScale(3)
      case 'right': return this.add.sprite(t.x, t.y, 'rock_tr').setScale(3)
      case 'base': return this.add.sprite(t.x, bottomY, 'rock_bump').setScale(3).setOrigin(0.5, 1).setCrop(0, TOP_ROWS, BUMP_W, BUMP_H - TOP_ROWS)
      case 'top': return this.add.sprite(t.x, bottomY, 'rock_bump').setScale(3).setOrigin(0.5, 1).setCrop(0, 0, BUMP_W, TOP_ROWS)
    }
  }

  getBlockers(pad = 40): { x: number; y: number; radius: number }[] {
    const out = this.obstacles.map(o => obstacleBlocker(o, pad))
    for (const h of state.honses.values()) {
      out.push({ x: h.x, y: h.y, radius: 20 + pad })
    }
    return out
  }

  private getWorldGenBlockers(pad = 40): { x: number; y: number; radius: number }[] {
    return this.obstacles.filter(o => WORLD_GEN_BLOCKER_KINDS.has(o.kind)).map(o => obstacleBlocker(o, pad))
  }

  private boxBlocked(x: number, y: number, w: number, h: number): boolean {
    for (const o of this.obstacles) {
      if (boxOverlap(x, y, w, h, o.x, o.y, o.w, o.h)) return true
    }
    for (const hs of state.honses.values()) {
      const b = getHonseBodyAABB(hs)
      if (boxOverlap(x, y, w, h, b.x, b.y, b.w, b.h)) return true
    }
    return false
  }

  private addSolid(aabb: { x: number; y: number; w: number; h: number }): () => void {
    const obs = { x: aabb.x, y: aabb.y, w: aabb.w, h: aabb.h, kind: 'solid_building' as ObstacleKind }
    this.obstacles.push(obs)
    const body = this.addBlocker(obs)
    return () => {
      const i = this.obstacles.indexOf(obs)
      if (i !== -1) this.obstacles.splice(i, 1)
      this.matter.world.remove(body)
    }
  }

  private addBlocker(aabb: { x: number; y: number; w: number; h: number }): MatterJS.BodyType {
    return this.matter.add.rectangle(
      aabb.x + aabb.w / 2,
      aabb.y + aabb.h / 2,
      aabb.w,
      aabb.h,
      { isStatic: true },
    )
  }

  private logPlacement(label: string, x: number, y: number) {
    console.log(`[place] ${label} @ ${Math.round(x)}, ${Math.round(y)}`)
  }

  private eatSelectedFood(): boolean {
    const def = this.peekSelectedEdibleDef()
    if (!def || !submitIntent({ kind: 'eat', slot: getLocalPlayer().selectedInventorySlot })) return false
    this.spawnCrumbs(this.player.x, this.player.y, def.crumbColor!)
    return true
  }

  private peekSelectedEdibleDef(): ItemDef | undefined {
    const self = getLocalPlayer()
    const stack = self.inventory[self.selectedInventorySlot]
    if (!stack) return undefined
    const def = ITEMS[stack.type]
    if (!def.edible) return undefined
    return def
  }

  private spawnCrumbs(x: number, y: number, color: number) {
    spawnCrumbs(this, x, y, color)
  }

  private tryMalletClick(clickX: number, clickY: number): boolean {
    const self = getLocalPlayer()
    if (self.inventory[self.selectedInventorySlot]?.type !== 'mallet') return false
    const point = { x: Math.round(clickX), y: Math.round(clickY) }
    if (!this.malletFrom) {
      this.malletFrom = point
      console.log(`[mallet] A set at ${point.x}, ${point.y} — click again to lay the ${malletModeName(this.malletMode)}`)
      return true
    }
    const a = this.malletFrom
    const b = point
    const width = this.malletMode === Terrain.Water ? this.malletRiverWidth : Overworld.MALLET_PATH_WIDTH
    this.paintDirtLine(a, b, width, this.malletMode)
    this.chunkTerrain?.bakeVisible()
    console.log(`this.paintDirtLine({ x: ${a.x}, y: ${a.y} }, { x: ${b.x}, y: ${b.y} }, ${width}, Terrain.${MALLET_MODES[this.malletModeIndex()].terrainKey})`)
    this.malletFrom = null
    return true
  }

  private malletModeIndex(): number {
    return MALLET_MODES.findIndex(m => m.terrain === this.malletMode)
  }

  spawnCrate(x: number, y: number, item: ItemType = 'crate') {
    this.crates.place(x, y, item, createContainerContents(item), !isLockbox(item))
  }

  private startPostDrag(clickX: number, clickY: number): boolean {
    const self = getLocalPlayer()
    const postStack = self.inventory[self.selectedInventorySlot]
    if (!postStack) return false
    const species = postStack.type
    if (!isPostSpecies(species)) return false
    const g = postGridFor(species)
    const sx = Math.round(clickX / g) * g
    const sy = Math.round(clickY / g) * g
    const dx = sx - this.player.x
    const dy = sy - this.player.y
    if (dx * dx + dy * dy > TOOL_RANGE * TOOL_RANGE) return false
    this.postDragAnchor = { x: sx, y: sy }
    this.postDragSpecies = species
    return true
  }

  private startTroughDrag(clickX: number, clickY: number, kind: TroughKind): boolean {
    const { x: sx, y: sy } = sharedState.woodCellCenter(clickX, clickY)
    const dx = sx - this.player.x
    const dy = sy - this.player.y
    if (dx * dx + dy * dy > TOOL_RANGE * TOOL_RANGE) return false
    this.troughDragAnchor = { x: sx, y: sy }
    this.troughDragKind = kind
    return true
  }

  private syncTroughs() {
    const shape = state.placedTroughs.map(t => `${t.x},${t.y},${t.kind}`).join('|')
    const look = `${shape}#${state.placedTroughs.map(t => t.displayLevel).join(',')}`
    if (shape !== this.troughShapeSig) {
      this.troughShapeSig = shape
      this.rebuildTroughCollision()
    }
    if (look !== this.troughLookSig) {
      this.troughLookSig = look
      this.rebuildTroughs()
    }
  }

  private rebuildTroughs() {
    for (const c of this.placedTroughContainers.values()) c.destroy(true)
    this.placedTroughContainers.clear()
    const T = WOOD_TILE
    for (const t of state.placedTroughs) {
      const { x, y, kind } = t
      const has = (cx: number, cy: number) => hasTroughAt(cx, cy, kind)
      const container = this.add.container(0, 0).setDepth(y - 28)
      this.placedTroughContainers.set(`${x},${y}`, container)
      const tex = troughSpriteKey(kind, pickTroughVariantKey(has, x, y, T), t.displayLevel)
      container.add(this.add.sprite(x, y, tex).setScale(ITEMS[kind].scale))
      if (t.displayLevel !== TROUGH_FILL_LEVELS) continue
      const seamColor = Phaser.Display.Color.HexStringToColor(TROUGH_PALETTES[kind].seamColor).color
      const rects = this.add.container(0, 0).setDepth(y - 27)
      this.placedTroughContainers.set(`r${x},${y}`, rects)
      for (const seam of troughSeams(x, y, has)) rects.add(this.add.rectangle(seam.cx, seam.cy, seam.w, seam.h, seamColor))
    }
  }

  private canDestroyWood(worldX: number, worldY: number): boolean {
    const dx = worldX - this.player.x
    const dy = worldY - this.player.y
    return dx * dx + dy * dy <= TOOL_RANGE * TOOL_RANGE && hasFloorAt(worldX, worldY)
  }

  private onCratePointerDown(p: Phaser.Input.Pointer) {
    if (!p.leftButtonDown()) return
    const ui = this.scene.get('UI') as UI
    if (ui.isDialogueOpen()) return
    dispatchClick(this.clickHandlers, this.resolveOverworldAction(p.worldX, p.worldY), p.worldX, p.worldY)
  }

  private tryOpenCrate(id: EntityId): boolean {
    const ui = this.scene.get('UI') as UI
    if (ui.isCrateOpen()) return false
    const c = this.crates.get(id)
    if (!c) return false
    const pdx = c.x - this.player.x
    const pdy = c.y - this.player.y
    if (pdx * pdx + pdy * pdy > CRATE_RANGE * CRATE_RANGE) return false
    this.registry.events.emit('open-crate', id)
    return true
  }

  private placeVisualDecor(sprite: string, x: number, y: number, scale: number, depth?: number) {
    this.add.sprite(x, y, sprite).setScale(scale).setDepth(depth ?? y)
  }

  private placeNonEnterable(x: number, y: number, sprite: string, scale: number, flipX = false, tint?: number) {
    const spr = this.add.sprite(x, y, sprite).setScale(scale).setDepth(y + 8)
    if (flipX) spr.setFlipX(true)
    if (tint !== undefined) spr.setTint(tint)
    const obs = { x: x - 16, y: y, w: 28, h: 20, kind: 'solid' as ObstacleKind }
    this.obstacles.push(obs)
    this.addBlocker(obs)
  }

  private rollHouseColors(seed: number) {
    const rng = makeRng(seed >>> 0)
    const roofHue = rng()
    const roofMain = this.hslHex(roofHue, 0.06 + rng() * 0.06, 0.5 + rng() * 0.12)
    const roofStripe = this.hslHex(roofHue, 0.06 + rng() * 0.06, 0.38 + rng() * 0.08)
    const wallHue = 0.05 + rng() * 0.03
    const wall = this.hslHex(wallHue, 0.22 + rng() * 0.10, 0.23 + rng() * 0.04)
    return { roofMain, roofStripe, wall }
  }

  private placeRoofedHouse(x: number, y: number, scale: number, colorSeed?: number, double = false) {
    const { roofMain, roofStripe, wall } = this.rollHouseColors(colorSeed ?? positionSeed(SEED_SALT.houseColors, x, y))
    const key = `${double ? 'house_roof_double' : 'house_roof'}_${x}_${y}`
    const sprite = recolorHouseRoof(roofMain, roofStripe, wall, double ? HOUSE_ROOF_DOUBLE : undefined)
    spriteToTexture(this, key, sprite)

    this.add.sprite(x, y, key).setScale(scale).setDepth(y + 8)
    this.roofedHousePositions.push({ x, y })
    const h = 38
    const halfW = double ? 36 : 18
    const baseY = y + 20
    const obs = { x: x - halfW, y: baseY - h, w: halfW * 2, h, kind: 'solid' as ObstacleKind }
    this.obstacles.push(obs)
    this.addBlocker(obs)
  }

  private addDecor(items: readonly DecorItem[]) {
    this.decorData.push(...items)
    registerPathPoints(items.filter(d => d.path))
  }

  private stampPathDirt(centerline: { x: number; y: number }[], halfWidth: number) {
    const T = TERRAIN_TILE
    const stampDisc = (px: number, py: number) => {
      for (let oy = -halfWidth; oy <= halfWidth; oy += T) {
        for (let ox = -halfWidth; ox <= halfWidth; ox += T) {
          if (ox * ox + oy * oy > halfWidth * halfWidth) continue
          const wx = px + ox
          const wy = py + oy
          if (state.terrainAt(wx, wy) === Terrain.Grass) {
            state.setTerrainAt(wx, wy, Terrain.PathDirt)
            this.chunkTerrain?.markTileDirty(wx, wy)
          }
        }
      }
    }
    for (let i = 0; i < centerline.length - 1; i++) {
      const a = centerline[i]
      const b = centerline[i + 1]
      const dist = Math.hypot(b.x - a.x, b.y - a.y)
      const steps = Math.max(1, Math.ceil(dist / (T / 2)))
      for (let s = 0; s <= steps; s++) {
        const t = s / steps
        stampDisc(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
      }
    }
  }

  private paintDirtLine(a: { x: number; y: number }, b: { x: number; y: number }, widthTiles: number, target: Terrain = Terrain.PathDirt) {
    const T = TERRAIN_TILE
    const dist = Math.hypot(b.x - a.x, b.y - a.y)
    const steps = Math.max(1, Math.ceil(dist / T))
    const dx = b.x - a.x, dy = b.y - a.y
    const len = Math.max(1, dist)
    const px = -dy / len, py = dx / len
    const wOffset = (widthTiles - 1) / 2
    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      const cx = a.x + dx * t
      const cy = a.y + dy * t
      for (let i = 0; i < widthTiles; i++) {
        const w = i - wOffset
        const wx = cx + px * w * T
        const wy = cy + py * w * T
        state.setTerrainAt(wx, wy, target)
        this.chunkTerrain?.markTileDirty(wx, wy)
      }
    }
  }

  private paintDirtRect(x1: number, y1: number, x2: number, y2: number, target: Terrain = Terrain.PathDirt) {
    const T = TERRAIN_TILE
    const minX = Math.min(x1, x2), maxX = Math.max(x1, x2)
    const minY = Math.min(y1, y2), maxY = Math.max(y1, y2)
    for (let wy = minY; wy <= maxY; wy += T) {
      for (let wx = minX; wx <= maxX; wx += T) {
        state.setTerrainAt(wx, wy, target)
        this.chunkTerrain?.markTileDirty(wx, wy)
      }
    }
  }
  private hslHex(h: number, s: number, l: number): string {
    const f = (n: number) => {
      const k = (n + h * 12) % 12
      const a = s * Math.min(l, 1 - l)
      const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
      return Math.round(c * 255).toString(16).padStart(2, '0')
    }
    return `#${f(0)}${f(8)}${f(4)}`
  }

  private static SETTLEMENT_TINTS = [
    0x8B7355, 0x9B8268, 0x7A6248, 0xA08862, 0x8B7B5E,
    0x947A55, 0x82704F, 0x8B7355, 0x9B8B7A, 0x6E5C40,
    0x888888, 0x7088A0, 0x6B7A6B, 0x6E7B8B, 0x8B8178,
  ]

  private static LONG_HOUSE_TINTS = [
    0x946248, 0x986046, 0x8C5E4A, 0xA06A4E, 0x82543C,
    0x8A7044, 0x907842, 0x82683E, 0x9C8250, 0x766038,
    0x8A6A4A, 0x7E6248, 0x8C7254, 0x9A7A58, 0x6E5640,
    0x946248, 0x986046, 0x8C5E4A, 0xA06A4E, 0x82543C,
    0x8A7044, 0x907842, 0x82683E, 0x9C8250, 0x766038,
    0x5A4632, 0x6E5238, 0x4E3C2A, 0x7A5C40, 0x614A34,
    0xB0906A, 0xA88A60, 0xBC9C74, 0xA6885C, 0xC4A47C,
    0x8A7058, 0x96785E, 0x7E664E, 0x9E8064, 0x726052,
    0x7E5E42, 0x885A3E, 0x90704C, 0x6E5238, 0xA47C54,
    0x6A5440, 0x7C6248, 0x846A4E, 0x5E4A36, 0x98785A,
    0x76704C, 0x72744A, 0x7C7850,
    0x5E6A70, 0x586670, 0x647078,
    0x5E5E70, 0x645E72, 0x585468,
    0x8A5E64, 0x946068, 0x80565E,
  ]

  private instantiateSite(site: PlacedSite, freshWorld: boolean) {
    const template = SITE_TEMPLATES[site.templateId]
    if (!template) return
    const tintRng = makeRng(positionSeed(SEED_SALT.siteTint, site.x, site.y))
    const tintTypes = template.tintTypes ?? []
    for (const b of template.buildings) {
      const bx = site.x + b.dx
      const by = site.y + b.dy
      const tintPool = b.type === 'long_house'
        ? Overworld.LONG_HOUSE_TINTS
        : Overworld.SETTLEMENT_TINTS
      const tint = b.tint ?? (tintTypes.includes(b.type)
        ? tintPool[Math.floor(tintRng() * tintPool.length)]
        : undefined)
      if (b.walkable) {
        if (!freshWorld) continue
        state.worldStructures.push({
          type: b.type,
          x: bx,
          y: by,
          flipX: b.flipX,
          tint,
          banditFree: site.banditFree,
        })
        const def = WORLD_STRUCTURES[b.type]
        const spr = this.add.sprite(bx, by, def.sprite).setScale(def.scale).setDepth(by + 24 - 16)
        if (b.flipX) spr.setFlipX(true)
        const sprTint = tint ?? def.tint
        if (sprTint !== undefined) spr.setTint(sprTint)
        const hb = def.hitbox ?? { w: 48, h: 48 }
        const obs = { x: bx - hb.w / 2, y: by - hb.h / 2, w: hb.w, h: hb.h, kind: 'building' as ObstacleKind }
        this.obstacles.push(obs)
        this.addBlocker(obs)
      } else if (b.type === 'house_roof' || b.type === 'house_roof_double') {
        this.placeRoofedHouse(bx, by, WORLD_STRUCTURES.house_roof.scale, undefined, b.type === 'house_roof_double')
      } else {
        const def = WORLD_STRUCTURES[b.type]
        this.placeNonEnterable(bx, by, def.sprite, def.scale, b.flipX, tint)
      }
    }
    if (template.decor) {
      for (const d of template.decor) {
        this.placeVisualDecor(d.sprite, site.x + d.dx, site.y + d.dy, d.scale, d.depth)
      }
    }
    if (template.deadTravelers) {
      for (const dt of template.deadTravelers) {
        const x = site.x + dt.dx
        const y = site.y + dt.dy
        this.siteDeadTravelers.push({ x, y, header: dt.header, text: dt.text, sprite: dt.sprite })
        this.add.sprite(x, y, dt.sprite).setScale(2).setDepth(y)
      }
    }
    if (freshWorld && template.containers) {
      for (const c of template.containers) {
        this.crates.place(site.x + c.dx, site.y + c.dy, c.type, createContainerContents(c.type), true)
      }
    }
    if (template.wells) {
      for (const wlDef of template.wells) {
        const wx = site.x + wlDef.dx
        const wy = site.y + wlDef.dy
        if (wlDef.dry) {
          this.placeNonEnterable(wx, wy, 'dry_well', 3)
        } else if (freshWorld) {
          state.worldWells.push({ x: wx, y: wy, water: 0, lastTickAt: state.gameTime })
        }
      }
    }
    if (freshWorld && template.posts) {
      for (const p of template.posts) {
        const px = Math.round((site.x + p.dx) / POST_GRID) * POST_GRID
        const py = Math.round((site.y + p.dy) / POST_GRID) * POST_GRID
        addPost(px, py, p.species)
      }
    }
    if (freshWorld && template.plots) {
      for (const pl of template.plots) {
        pushPlotState(site.x + pl.dx, site.y + pl.dy)
      }
    }
    let pendingPathLine: { x: number; y: number }[] | null = null
    if (template.path) {
      const rng = makeRng(positionSeed(SEED_SALT.sitePath, site.x, site.y))
      const trailY = trailYAtX(TRAIL_WAYPOINTS, site.x)
      let startY = site.y + template.path.startDy
      let endY = site.y + template.path.endDy
      if (Math.abs(startY - trailY) < Math.abs(endY - trailY)) {
        startY = trailY
      } else {
        endY = trailY
      }
      const len = endY - startY
      const steps = Math.floor(len / 6)
      let drift = 0
      const pathLine: { x: number; y: number }[] = []
      for (let i = 0; i <= steps; i++) {
        const py = startY + (i / steps) * len
        drift += (rng() - 0.5) * 1.5
        drift *= 0.995
        const spread = (rng() - 0.5) * template.path.width
        const px = site.x - 5 + drift + spread
        this.addDecor([{ x: Math.floor(px), y: Math.floor(py), type: 'pebbles', scale: 2, path: true }])
        pathLine.push({ x: site.x - 5 + drift, y: py })
      }
      pendingPathLine = pathLine
    }
    if (template.scatterGrass) {
      const sg = template.scatterGrass
      const grassRng = makeRng(positionSeed(SEED_SALT.siteGrass, site.x, site.y))
      const T = TERRAIN_TILE
      for (let i = 0; i < sg.count; i++) {
        const angle = grassRng() * Math.PI * 2
        const dist = grassRng() * sg.radius
        const cx = site.x + Math.cos(angle) * dist
        const cy = site.y + (sg.dy ?? 0) + Math.sin(angle) * dist
        const patchSize = 1 + Math.floor(grassRng() * 3)
        for (let dy = -patchSize; dy <= patchSize; dy++) {
          for (let dx = -patchSize; dx <= patchSize; dx++) {
            if (dx * dx + dy * dy > patchSize * patchSize) continue
            if (grassRng() < 0.4) continue
            state.setTerrainAt(cx + dx * T, cy + dy * T, Terrain.Grass)
          }
        }
      }
    }
    if (pendingPathLine && template.path) {
      this.stampPathDirt(pendingPathLine, Math.max(10, template.path.width / 2 + 4))
    }
    if (template.scatterTrees) {
      const st = template.scatterTrees
      const treeRng = makeRng(positionSeed(SEED_SALT.siteTrees, site.x, site.y))
      let placed = 0
      let attempts = 0
      while (placed < st.count && attempts < st.count * 30) {
        attempts++
        const angle = treeRng() * Math.PI * 2
        const dist = st.minDist + treeRng() * (st.radius - st.minDist)
        const tx = site.x + Math.cos(angle) * dist
        const ty = site.y + Math.sin(angle) * dist
        let tooClose = false
        for (const b of template.buildings) {
          const bx = site.x + b.dx
          const by = site.y + b.dy
          if (b.type === 'long_house') {
            if (Math.abs(tx - bx) < 30 && Math.abs(ty - by) < 50) { tooClose = true; break }
          } else if (b.type === 'abandoned_house' || b.type === 'house_roof') {
            if (Math.abs(tx - bx) < 30 && Math.abs(ty - by) < 30) { tooClose = true; break }
          } else {
            const ddx = tx - bx
            const ddy = ty - by
            if (ddx * ddx + ddy * ddy < st.minDist * st.minDist) { tooClose = true; break }
          }
        }
        if (tooClose) continue
        const pathClearance = template.path ? 50 : 0
        if (pathClearance > 0 && Math.abs(tx - site.x) < pathClearance) continue
        this.placeTree(Math.floor(tx), Math.floor(ty))
        placed++
      }
    }
  }
  getPlayerPos(): { x: number; y: number } {
    return { x: this.player.x, y: this.player.y }
  }

  private applyPermanentGrows() {
    const fresh = !state.worldGrown
    state.worldGrown = true
    const sim = { ...WORLD_ORIGIN }
    const grows: ['west' | 'north' | 'south', number][] = [
      ['west', PERMANENT_WEST_PX],
      ['north', PERMANENT_VERTICAL_PX],
      ['south', PERMANENT_VERTICAL_PX],
    ]
    for (const [direction, amount] of grows) {
      const added = Math.ceil(amount / TERRAIN_TILE) * TERRAIN_TILE
      const before = { ...sim }
      if (direction === 'west') { sim.minX -= added; sim.width += added }
      else if (direction === 'north') { sim.minY -= added; sim.height += added }
      else { sim.height += added }
      if (fresh) state.growWorld(direction, amount)
      const strip: GenRect = {
        x: sim.minX,
        y: direction === 'south' ? before.minY + before.height : sim.minY,
        w: direction === 'west' ? added : sim.width,
        h: direction === 'west' ? sim.height : added,
      }
      this.populateStrip(strip)
    }
    this.refreshWorldBounds()
  }

  private refreshWorldBounds() {
    const wb = state.worldBounds
    this.cameras.main.setBounds(wb.minX, wb.minY, wb.width, wb.height)
    this.worldBg.setPosition(wb.minX + wb.width / 2, wb.minY + wb.height / 2)
    this.worldBg.setSize(wb.width, wb.height)
    const hit = this.worldBg.input?.hitArea as Phaser.Geom.Rectangle | undefined
    if (hit) { hit.width = wb.width; hit.height = wb.height }
    this.cullDecor()
  }

  private scatterByNoise(opts: NoiseScatter, place: (x: number, y: number) => void) {
    const wb = state.worldBounds
    const eastX = wb.minX + GRASS_BAND_W
    const rng = makeRng(opts.seed)
    const overlapSq = opts.overlap * opts.overlap
    const blockers = this.getWorldGenBlockers(SCATTER_BLOCKER_RADIUS)
    const placed: { x: number; y: number }[] = []
    for (let gy = wb.minY + opts.step / 2; gy < wb.minY + wb.height; gy += opts.step) {
      for (let gx = wb.minX + opts.step / 2; gx < eastX; gx += opts.step) {
        const x = gx + (rng() - 0.5) * opts.step
        const y = gy + (rng() - 0.5) * opts.step
        const n = layeredNoise(opts.seed, x, y, opts.cell)
        if (n < opts.floor) continue
        if (rng() > ((n - opts.floor) / (1 - opts.floor)) * opts.maxProb) continue
        if (state.terrainAt(x, y) !== Terrain.Grass) continue
        if (pointToPolylineDist(x, y, opts.road) < SCATTER_ROAD_CLEARANCE) continue
        if (inRect(x, y, FORT_EAST_NO_SCATTER) || inRect(x, y, FORT_NO_BUILD)) continue
        if (placed.some(p => (x - p.x) * (x - p.x) + (y - p.y) * (y - p.y) < overlapSq)) continue
        if (blockers.some(b => (x - b.x) * (x - b.x) + (y - b.y) * (y - b.y) < b.radius * b.radius)) continue
        if (this.insidePlotFootprint(x, y)) continue
        if (opts.accept && !opts.accept(x, y)) continue
        placed.push({ x, y })
        place(x, y)
      }
    }
  }

  private populateStrip(strip: GenRect) {
    this.addDecor(generateRegionDecor(strip, positionSeed(SEED_SALT.regionDecor, strip.x, strip.y), ['pebbles', 'grass', 'cow_skull']))
    addBuried(generateRegionBuried(strip, positionSeed(SEED_SALT.regionBuried, strip.x, strip.y)))
  }

  devGrowWorld(direction: 'west' | 'east' | 'north' | 'south', amount: number): number {
    const before = { ...state.worldBounds }
    const added = state.growWorld(direction, amount)
    if (added <= 0) return 0

    const strip: GenRect =
      direction === 'east'  ? { x: before.minX + before.width, y: before.minY,                    w: added,        h: before.height } :
      direction === 'west'  ? { x: before.minX - added,        y: before.minY,                    w: added,        h: before.height } :
      direction === 'north' ? { x: before.minX,                y: before.minY - added,            w: before.width, h: added } :
                              { x: before.minX,                y: before.minY + before.height,    w: before.width, h: added }

    this.populateStrip(strip)
    this.refreshWorldBounds()
    return added
  }

  private cullDecor() {
    const view = this.cameras.main.worldView
    const m = DECOR_CULL_MARGIN
    const left = view.x - m
    const right = view.right + m
    const top = view.y - m
    const bottom = view.bottom + m
    for (let i = 0; i < this.decorData.length; i++) {
      const d = this.decorData[i]
      const inView = d.x >= left && d.x <= right && d.y >= top && d.y <= bottom
      const sprite = this.activeDecor.get(i)
      if (inView && !sprite) {
        if (state.terrainAt(d.x, d.y) !== Terrain.Salt) continue
        this.activeDecor.set(i, this.add.sprite(d.x, d.y - groundLiftAt(d.x, d.y), d.type).setScale(d.scale).setDepth(DECOR_DEPTH))
      } else if (!inView && sprite) {
        sprite.destroy()
        this.activeDecor.delete(i)
      }
    }
  }

  private cullPosts() {
    const view = this.cameras.main.worldView
    const m = DECOR_CULL_MARGIN
    const left = view.x - m
    const right = view.right + m
    const top = view.y - m
    const bottom = view.bottom + m
    const has = (x: number, y: number) => this.postKeys.has(postKey(x, y))
    for (const p of state.placedPosts) {
      const key = postKey(p.x, p.y)
      const inView = p.x >= left && p.x <= right && p.y >= top && p.y <= bottom
      const sprite = this.placedPostSprites.get(key)
      if (inView && !sprite) {
        const species = p.species ?? 'post'
        const drawY = species === 'iron_post' ? p.y - IRON_POST_DRAW_DY : p.y
        const tex = this.postTexture(p, has)
        const isWallDiag = species === 'wood_wall' && p.diagonal === true
        const s = this.add.sprite(p.x, drawY, tex).setScale(2).setDepth(p.y - 8)
        if (isWallDiag) {
          const baseH = this.textures.getFrame('wood_wall_upright').height
          s.setOrigin(0.5, 1).setY(drawY + baseH)
        }
        this.placedPostSprites.set(key, s)
        if (p.rail && (p.species ?? 'post') !== 'wood_wall') this.postRailSprites.set(key, this.makePostRail(p))
      } else if (!inView && sprite) {
        this.destroyPostSprites(key)
      }
    }
  }

  private treeInCullRange(x: number, y: number): boolean {
    const view = this.cameras.main.worldView
    const m = TREE_CULL_MARGIN
    return x >= view.x - m && x <= view.right + m && y >= view.y - m && y <= view.bottom + m
  }

  isViewReady(): boolean {
    return this.chunkTerrain.isVisibleBaked()
  }

  hideForCapture(): () => void {
    const targets: Phaser.GameObjects.Components.Visible[] = [this.player, this.playerShadow, this.ePrompt]
    for (const [id, view] of this.plotViews) {
      if (state.plots.get(id)?.built !== 'empty') continue
      targets.push(view.square, view.priceTag)
    }
    const wasVisible = targets.map(t => t.visible)
    for (const t of targets) t.setVisible(false)
    return () => targets.forEach((t, i) => t.setVisible(wasVisible[i]))
  }

  private cullWorld() {
    this.cullDecor()
    this.cullPosts()
    this.cullTrees()
    this.cullBushes()
    this.cullRocks()
    this.cullBigTrees()
  }

  private cullBigTrees() {
    const view = this.cameras.main.worldView
    const cm = TREE_CULL_MARGIN
    const dm = TREE_CULL_DESTROY_MARGIN
    for (const tree of allBigTrees(null)) {
      const live = this.liveBigTrees.has(tree.id)
      const inCreate = tree.x >= view.x - cm && tree.x <= view.right + cm && tree.y >= view.y - cm && tree.y <= view.bottom + cm
      if (inCreate && !live) {
        this.instantiateBigTree(tree)
      } else if (live) {
        const inKeep = tree.x >= view.x - dm && tree.x <= view.right + dm && tree.y >= view.y - dm && tree.y <= view.bottom + dm
        if (!inKeep) this.deinstantiateBigTree(tree.id)
      }
    }
  }

  private instantiateBigTree(tree: BigTree) {
    const gfx = this.add.graphics()
    gfx.setPosition(tree.x, tree.y).setDepth(tree.y + 8)
    drawBigTreeInto(gfx, tree.seed)
    console.log('[bigTree] instantiate', tree.id, 'at', tree.x, tree.y)
    const p = BIG_TREE_PARAMS
    const obs = {
      x: tree.x - p.trunkFootprintW / 2,
      y: tree.y - p.trunkFootprintH / 2,
      w: p.trunkFootprintW,
      h: p.trunkFootprintH,
      kind: 'tree' as ObstacleKind,
    }
    this.obstacles.push(obs)
    const body = this.addBlocker(obs)
    this.liveBigTrees.set(tree.id, { gfx, obs, body })
  }

  private deinstantiateBigTree(id: EntityId) {
    const entry = this.liveBigTrees.get(id)
    if (!entry) return
    entry.gfx.destroy()
    const oi = this.obstacles.indexOf(entry.obs)
    if (oi !== -1) this.obstacles.splice(oi, 1)
    this.matter.world.remove(entry.body)
    this.liveBigTrees.delete(id)
  }

  private cullTrees() {
    const view = this.cameras.main.worldView
    const cm = TREE_CULL_MARGIN
    const dm = TREE_CULL_DESTROY_MARGIN
    for (const entry of allTrees()) {
      const key = `${entry.x},${entry.y}`
      const live = this.liveTrees.has(key) || this.plantedTreeSprites.has(key)
      const inCreate = entry.x >= view.x - cm && entry.x <= view.right + cm && entry.y >= view.y - cm && entry.y <= view.bottom + cm
      if (inCreate && !live) {
        this.instantiateTree(entry)
      } else if (!live) {
        continue
      } else {
        const inKeep = entry.x >= view.x - dm && entry.x <= view.right + dm && entry.y >= view.y - dm && entry.y <= view.bottom + dm
        if (!inKeep) this.deinstantiateTree(entry.x, entry.y)
      }
    }
  }

  private cullRocks() {
    const view = this.cameras.main.worldView
    const m = TREE_CULL_MARGIN
    for (const [formKey, container] of this.rockContainers) {
      const ci = formKey.indexOf(',')
      const fx = Number(formKey.slice(0, ci))
      const fy = Number(formKey.slice(ci + 1))
      const inView = fx >= view.x - m && fx <= view.right + m && fy >= view.y - m && fy <= view.bottom + m
      if (container.visible !== inView) container.setVisible(inView)
    }
  }

  private honseFootprintBlocked(x: number, y: number, species: HonseSpecies = 'honse'): boolean {
    const t = HONSE_TUNING[species]
    const fx = x - t.bodyW / 2
    const fy = y - t.bodyH / 2 + t.bodyYOffset
    for (const o of this.obstacles) {
      if (boxOverlap(fx, fy, t.bodyW, t.bodyH, o.x, o.y, o.w, o.h)) return true
    }
    for (const tree of allTrees()) {
      const o = this.makeTreeTrunkObstacle(tree.x, tree.y)
      if (boxOverlap(fx, fy, t.bodyW, t.bodyH, o.x, o.y, o.w, o.h)) return true
    }
    const rockSq = HONSE_SPAWN_ROCK_CLEARANCE * HONSE_SPAWN_ROCK_CLEARANCE
    for (const r of allRockTiles()) {
      if ((r.x - x) * (r.x - x) + (r.y - y) * (r.y - y) < rockSq) return true
    }
    for (const h of state.honses.values()) {
      const ht = HONSE_TUNING[h.species]
      if (boxOverlap(fx, fy, t.bodyW, t.bodyH, h.x - ht.bodyW / 2, h.y - ht.bodyH / 2 + ht.bodyYOffset, ht.bodyW, ht.bodyH)) return true
    }
    return false
  }

  private spawnLonghornHerds() {
    const rng = makeRng(seedFor(SEED_SALT.longhornSpawn))
    const wb = state.worldBounds
    const zones = flatZones()
    const m = LONGHORN_EDGE_MARGIN
    const trailXs = TRAIL_WAYPOINTS.map(p => p.x)
    const trailMinX = Math.min(...trailXs)
    const trailMaxX = Math.max(...trailXs)
    const inBounds = (x: number, y: number) => x >= wb.minX + m && x <= wb.minX + wb.width - m && y >= wb.minY + m && y <= wb.minY + wb.height - m
    for (let herd = 0; herd < LONGHORN_HERD_COUNT; herd++) {
      const side = herd % 2 === 0 ? -1 : 1
      let spot: { x: number; y: number } | null = null
      for (let attempt = 0; attempt < LONGHORN_PLACE_ATTEMPTS && !spot; attempt++) {
        const x = trailMinX + rng() * (trailMaxX - trailMinX)
        const offset = LONGHORN_TRAIL_OFFSET_MIN + rng() * (LONGHORN_TRAIL_OFFSET_MAX - LONGHORN_TRAIL_OFFSET_MIN)
        const y = trailYAtX(TRAIL_WAYPOINTS, x) + side * offset
        if (inBounds(x, y) && zones.every(z => distanceOutside(x, y, z) >= LONGHORN_ZONE_CLEARANCE)) spot = { x, y }
      }
      if (!spot) continue
      const herdId = state.nextHerdId++
      const size = LONGHORN_HERD_MIN + Math.floor(rng() * (LONGHORN_HERD_MAX - LONGHORN_HERD_MIN + 1))
      for (let i = 0; i < size; i++) {
        const angle = rng() * Math.PI * 2
        const radius = rng() * LONGHORN_HERD_SPREAD
        this.spawnHonse(spot.x + Math.cos(angle) * radius, spot.y + Math.sin(angle) * radius, false, false, 'longhorn', herdId, i === 0, rng)
      }
    }
  }

  private findFreeHonseSpot(x: number, y: number, species: HonseSpecies = 'honse'): { x: number; y: number } {
    if (!this.honseFootprintBlocked(x, y, species)) return { x, y }
    const STEP = 16
    const RINGS = 12
    for (let ring = 1; ring <= RINGS; ring++) {
      const r = ring * STEP
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2
        const nx = x + Math.cos(ang) * r
        const ny = y + Math.sin(ang) * r
        if (!this.honseFootprintBlocked(nx, ny, species)) return { x: Math.round(nx), y: Math.round(ny) }
      }
    }
    return { x, y }
  }

  spawnHonse(x: number, y: number, tame = false, exact = false, species: HonseSpecies = 'honse', herdId?: number, isLead?: boolean, rng: () => number = worldRoll) {
    if (!exact) {
      const spot = this.findFreeHonseSpot(x, y, species)
      x = spot.x; y = spot.y
    }
    const resolvedHerdId = herdId ?? state.nextHerdId++
    const resolvedIsLead = isLead ?? (herdId === undefined)
    const honse = createHonse(sharedState.allocateId(), x, y, rng, state.gameTime, species, resolvedHerdId, resolvedIsLead)
    honse.tame = tame
    state.honses.set(honse.id, honse)
    this.createHonseView(honse)
  }





  private createHonseView(h: Honse) {
    const spr = this.add.sprite(h.x, h.y, h.sprite).setScale(2).setDepth(h.y - 8)
    if (h.tinted) spr.setTint(h.tint)
    this.honseSprites.set(h.id, spr)
    this.honseShadows.set(h.id, this.add.sprite(h.x, h.y + HONSE_FEET_DY, 'blob_shadow').setOrigin(0.5, 0).setScale(2).setDepth(h.y - 9).setAlpha(0.22))
    const t = HONSE_TUNING[h.species]
    this.honseBodies.set(h.id, this.matter.add.rectangle(h.x, h.y + t.bodyYOffset, t.bodyW, t.bodyH, { inertia: Infinity, frictionAir: 0.05, restitution: 0.6, collisionFilter: { category: CAT_HONSE, mask: 0xFFFFFFFF, group: 0 } } as any))
  }

  private createHonseRiderSprites(h: Honse) {
    const bandit = this.add.sprite(h.x, h.y + MOUNT_SADDLE_Y, 'player').setScale(PLAYER_SCALE).setDepth(h.y - 7)
    const manacles = outlineIcon(this.add.sprite(h.x, h.y + MOUNT_SADDLE_Y + BANDIT_MANACLE_ICON_DY, 'item_manacles').setScale(OVERWORLD_MANACLE_ICON_SCALE).setDepth(h.y - 6), COLORS.worldBg)
    this.honseBanditSprites.set(h.id, { bandit, manacles })
  }

  private removeHonse(h: Honse) {
    for (const p of getPlayers().values()) if (p.mounted === h.id) dismountPlayer(p)
    const rider = state.honseBanditRiders.get(h.id)
    if (rider) {
      state.honseBanditRiders.delete(h.id)
      this.bandits.placeManacled(rider, h.x, h.y)
    }
    this.removeHonseView(h.id)
    state.honses.delete(h.id)
    if (!h.isLead) return
    for (const candidate of state.honses.values()) {
      if (candidate.herdId === h.herdId && !candidate.dying) {
        candidate.isLead = true
        return
      }
    }
  }

  private removeHonseView(id: EntityId) {
    this.honseSprites.get(id)?.destroy()
    this.honseSprites.delete(id)
    this.honseShadows.get(id)?.destroy()
    this.honseShadows.delete(id)
    const mb = this.honseBodies.get(id)
    if (mb) this.matter.world.remove(mb)
    this.honseBodies.delete(id)
    this.honseLastPrint.delete(id)
  }

  private syncHonseViews() {
    for (const h of state.honses.values()) if (!this.honseSprites.has(h.id)) this.createHonseView(h)
    for (const id of [...this.honseSprites.keys()]) if (!state.honses.has(id)) this.removeHonseView(id)
  }

  private applyChargeHits(targets: AiTarget[]) {
    for (const h of state.honses.values()) {
      if (h.mode !== 'charge_dash') continue
      const t = HONSE_TUNING[h.species]
      for (const target of targets) {
        const dx = target.x - h.x
        const dy = target.y - h.y
        if (dx * dx + dy * dy > t.chargeImpactRadius * t.chargeImpactRadius) continue
        if (!this.damagePlayer(target.peerId, t.chargeDamage)) continue
        const p = getPlayer(target.peerId)
        if (!p) continue
        p.knockbackVx = h.fleeDirX * t.chargeKnockbackV
        p.knockbackVy = h.fleeDirY * t.chargeKnockbackV
        p.knockbackUntil = state.gameTime + t.chargeKnockbackMs
      }
    }
  }

  private resetStrayHonses() {
    const b = state.worldBounds
    for (const h of state.honses.values()) {
      if (h.tame) continue
      if (h.x < b.minX + 8 || h.x > b.minX + b.width - 8 || h.y < b.minY + 8 || h.y > b.minY + b.height - 8) {
        h.x = h.homeX
        h.y = h.homeY
        h.vx = 0
        h.vy = 0
      }
    }
  }

  spawnCoyote(x: number, y: number) {
    this.coyotes.spawn(x, y)
  }

  spawnBandit(x: number, y: number) {
    this.bandits.spawnBandit(x, y)
  }

  private pipeSideFor(plotId: EntityId, wx: number, wy: number):
    { side: 'top' | 'bottom' | 'left' | 'right'; x: number; y: number; rot: number } {
    const v = this.plotView(plotId)
    const dx = wx - v.x
    const dy = wy - v.y
    const o = PLOT_SIZE / 2 + Overworld.PIPE_TILE / 2
    if (Math.abs(dx) > Math.abs(dy)) {
      return dx >= 0
        ? { side: 'right', x: v.x + o, y: v.y, rot: 0 }
        : { side: 'left', x: v.x - o, y: v.y, rot: Math.PI }
    }
    return dy >= 0
      ? { side: 'bottom', x: v.x, y: v.y + o, rot: Math.PI / 2 }
      : { side: 'top', x: v.x, y: v.y - o, rot: -Math.PI / 2 }
  }

  private placePipeMarker(
    spr: Phaser.GameObjects.Sprite | null,
    anchor: { x: number; y: number; rot: number },
    alpha: number,
  ): Phaser.GameObjects.Sprite {
    if (!spr) spr = this.add.sprite(anchor.x, anchor.y, 'item_pipe').setScale(2)
    spr.setPosition(anchor.x, anchor.y)
      .setRotation(anchor.rot)
      .setFlipY(Math.abs(anchor.rot) > Math.PI / 2)
      .setDepth(anchor.y)
      .setAlpha(alpha)
      .setVisible(true)
    return spr
  }

  private updatePipeGhosts(wx: number, wy: number) {
    if (this.pendingPipeFrom !== null && this.pendingPipeSide !== null) {
      const v = this.plotView(this.pendingPipeFrom)
      const o = PLOT_SIZE / 2 + Overworld.PIPE_TILE / 2
      const anchor =
        this.pendingPipeSide === 'right' ? { x: v.x + o, y: v.y, rot: 0 } :
        this.pendingPipeSide === 'left' ? { x: v.x - o, y: v.y, rot: Math.PI } :
        this.pendingPipeSide === 'bottom' ? { x: v.x, y: v.y + o, rot: Math.PI / 2 } :
        { x: v.x, y: v.y - o, rot: -Math.PI / 2 }
      this.pipeSourceMarker = this.placePipeMarker(this.pipeSourceMarker, anchor, 1)
    } else if (this.pipeSourceMarker) {
      this.pipeSourceMarker.setVisible(false)
    }

    const hovered = builtPlotNear(wx, wy)
    const validTarget = hovered !== null
      && hovered !== this.pendingPipeFrom
      && (this.pendingPipeFrom === null || plotsAdjacent(this.pendingPipeFrom, hovered))
    if (validTarget) {
      const anchor = this.pipeSideFor(hovered!, wx, wy)
      this.pipeHoverGhost = this.placePipeMarker(
        this.pipeHoverGhost, anchor, Overworld.PIPE_GHOST_ALPHA,
      )
    } else if (this.pipeHoverGhost) {
      this.pipeHoverGhost.setVisible(false)
    }
  }

  private clearPipeGhosts() {
    if (this.pipeHoverGhost) { this.pipeHoverGhost.destroy(); this.pipeHoverGhost = null }
    if (this.pipeSourceMarker) { this.pipeSourceMarker.destroy(); this.pipeSourceMarker = null }
    this.pendingPipeFrom = null
    this.pendingPipeSide = null
  }

  private handlePipeClick(wx: number, wy: number): boolean {
    const plotId = builtPlotNear(wx, wy)
    if (plotId === null) return false
    if (this.pendingPipeFrom === null) {
      this.pendingPipeFrom = plotId
      this.pendingPipeSide = this.pipeSideFor(plotId, wx, wy).side
    } else {
      if (this.pendingPipeFrom !== plotId) submitIntent({ kind: 'connect-pipe', fromPlot: this.pendingPipeFrom, toPlot: plotId })
      this.clearPipeGhosts()
    }
    return true
  }

  private drawPipe(pipe: Pipe): { sprites: Phaser.GameObjects.Sprite[]; arrow: Phaser.GameObjects.Sprite; mid: { x: number; y: number } } {
    const fromView = this.plotView(pipe.fromPlot)
    const toView = this.plotView(pipe.toPlot)

    const dx = toView.x - fromView.x
    const dy = toView.y - fromView.y
    const dist = Math.sqrt(dx * dx + dy * dy)
    const angle = Math.atan2(dy, dx)

    const pipeLen = Overworld.PIPE_TILE
    const count = Math.max(1, Math.round(dist / pipeLen))
    const stepX = dx / count
    const stepY = dy / count

    const flipShade = Math.abs(angle) > Math.PI / 2

    const sprites: Phaser.GameObjects.Sprite[] = []
    for (let i = 0; i < count; i++) {
      const sx = fromView.x + stepX * (i + 0.5)
      const sy = fromView.y + stepY * (i + 0.5)
      const spr = this.add.sprite(sx, sy, 'item_pipe')
        .setScale(2)
        .setRotation(angle)
        .setFlipY(flipShade)
        .setDepth(sy)
      sprites.push(spr)
    }

    const midX = (fromView.x + toView.x) / 2
    const midY = (fromView.y + toView.y) / 2
    const flipped = Math.abs(angle) > Math.PI / 2
    const chevronKey = flipped ? 'pipe_chevron_flip' : 'pipe_chevron'
    const arrow = this.add.sprite(midX, midY, chevronKey)
      .setScale(2)
      .setRotation(angle)
      .setDepth(midY + 1)
    return { sprites, arrow, mid: { x: midX, y: midY } }
  }

  previewPostTexture(x: number, y: number): string | null {
    const self = getLocalPlayer()
    const species = self.inventory[self.selectedInventorySlot]?.type
    if (!species || !isPostSpecies(species)) return null
    return this.postTexture({ x, y, species, diagonal: true }, (px, py) => this.postKeys.has(postKey(px, py)))
  }

  private postDragIsDiagonal(): boolean {
    if (!this.postDragDiagonal || !this.postDragAnchor || this.postDragSpecies === null || !canPlaceDiagonal(this.postDragSpecies)) return false
    const target = this.postDragTarget()
    return target.x !== this.postDragAnchor.x && target.y !== this.postDragAnchor.y
  }

  isPostDragging(): boolean {
    return this.postDragAnchor !== null
  }

  private postDragTarget(): { x: number; y: number } {
    const G = postGridFor(this.postDragSpecies ?? undefined)
    const ptr = this.input.activePointer
    const w = this.cameras.main.getWorldPoint(ptr.x, ptr.y)
    return { x: Math.round(w.x / G) * G, y: Math.round(w.y / G) * G }
  }

  private computePostDragPath(): { x: number; y: number }[] {
    if (!this.postDragAnchor) return []
    const spacing = postDiagonalSpacing(this.postDragSpecies ?? undefined)
    const { x: cx, y: cy } = this.postDragTarget()
    const ax = this.postDragAnchor.x
    const ay = this.postDragAnchor.y
    const path: { x: number; y: number }[] = []
    if (!this.postDragIsDiagonal()) {
      path.push(...postLinePoints(ax, ay, cx, ay, spacing))
      path.push(...postLinePoints(cx, ay, cx, cy, spacing).slice(1))
    } else {
      path.push(...postLinePoints(ax, ay, cx, cy, spacing))
    }
    const rangeSq = TOOL_RANGE * TOOL_RANGE
    const self = getLocalPlayer()
    const stack = self.inventory[self.selectedInventorySlot]
    const maxCount = stack?.count ?? 0
    const filtered: { x: number; y: number }[] = []
    for (const cell of path) {
      if (filtered.length >= maxCount) break
      const dx = cell.x - this.player.x
      const dy = cell.y - this.player.y
      if (dx * dx + dy * dy > rangeSq) break
      filtered.push(cell)
    }
    return filtered
  }

  private computeTroughDragPath(): { x: number; y: number }[] {
    if (!this.troughDragAnchor) return []
    const G = WOOD_TILE
    const ptr = this.input.activePointer
    const w = this.cameras.main.getWorldPoint(ptr.x, ptr.y)
    const { x: cx, y: cy } = sharedState.woodCellCenter(w.x, w.y)
    const ax = this.troughDragAnchor.x
    const ay = this.troughDragAnchor.y
    const path: { x: number; y: number }[] = []
    const stepX = cx > ax ? G : -G
    if (cx !== ax) {
      for (let x = ax; x !== cx + stepX; x += stepX) path.push({ x, y: ay })
    } else {
      path.push({ x: ax, y: ay })
    }
    const stepY = cy > ay ? G : -G
    if (cy !== ay) {
      for (let y = ay + stepY; y !== cy + stepY; y += stepY) path.push({ x: cx, y })
    }
    const rangeSq = TOOL_RANGE * TOOL_RANGE
    const self = getLocalPlayer()
    const stack = self.inventory[self.selectedInventorySlot]
    const maxCount = stack?.count ?? 0
    const filtered: { x: number; y: number }[] = []
    for (const cell of path) {
      if (filtered.length >= maxCount) break
      const dx = cell.x - this.player.x
      const dy = cell.y - this.player.y
      if (dx * dx + dy * dy > rangeSq) continue
      filtered.push(cell)
    }
    return filtered
  }

  private updateTroughDragGhosts() {
    const kind = this.troughDragKind
    if (!kind) return
    const path = this.computeTroughDragPath()
    const T = WOOD_TILE
    const scale = ITEMS[kind].scale
    const seamColor = Phaser.Display.Color.HexStringToColor(TROUGH_PALETTES[kind].seamColor).color
    const inPath = (cx: number, cy: number) => path.some(c => c.x === cx && c.y === cy)
    const hasShape = (cx: number, cy: number) => inPath(cx, cy) || hasTroughAt(cx, cy, kind)

    const cam = this.cameras.main
    const view = cam.worldView
    if (!this.troughDragRT) {
      this.troughDragRT = this.add.renderTexture(view.x, view.y, view.width, view.height)
        .setOrigin(0, 0)
        .setAlpha(0.65)
        .setDepth(900000)
    }
    const rt = this.troughDragRT
    if (rt.width !== view.width || rt.height !== view.height) rt.setSize(view.width, view.height)
    rt.setPosition(view.x, view.y)
    rt.clear()
    if (path.length === 0) { rt.render(); return }

    const spriteStamp = (key: string) => {
      let s = this.troughDragStamps.get(key)
      if (!s) {
        s = this.make.sprite({ x: 0, y: 0, key, add: false }).setOrigin(0.5, 0.5).setScale(scale)
        this.troughDragStamps.set(key, s)
      }
      return s
    }
    const drawRect = (cx: number, cy: number, w: number, h: number) => {
      const r = this.add.rectangle(0, 0, w, h, seamColor).setOrigin(0.5, 0.5).setVisible(false)
      rt.draw(r, cx - view.x, cy - view.y)
      r.destroy()
    }

    for (const cell of path) {
      const { x, y } = cell
      const variant = pickTroughVariantKey(hasShape, x, y, T)
      const tex = troughSpriteKey(kind, variant, TROUGH_FILL_LEVELS)
      rt.draw(spriteStamp(tex), x - view.x, y - view.y)
      for (const seam of troughSeams(x, y, hasShape)) drawRect(seam.cx, seam.cy, seam.w, seam.h)
    }
    rt.render()
  }

  private clearTroughDragGhosts() {
    if (this.troughDragRT) { this.troughDragRT.destroy(); this.troughDragRT = null }
  }

  private updatePostDragGhosts() {
    const path = this.computePostDragPath()
    const species = this.postDragSpecies!
    const anchor = this.postDragAnchor!
    const dragging = path.length > 1 || (path.length === 1 && (path[0].x !== anchor.x || path[0].y !== anchor.y))
    const showPath = dragging ? path : []

    const cam = this.cameras.main
    const view = cam.worldView
    if (!this.postDragRT) {
      this.postDragRT = this.add.renderTexture(view.x, view.y, view.width, view.height)
        .setOrigin(0, 0)
        .setAlpha(0.65)
        .setDepth(900000)
    }
    const rt = this.postDragRT
    if (rt.width !== view.width || rt.height !== view.height) rt.setSize(view.width, view.height)
    rt.setPosition(view.x, view.y)
    rt.clear()
    if (showPath.length === 0) { rt.render(); return }

    const pathSet = new Set(showPath.map(p => postKey(p.x, p.y)))
    const has = (x: number, y: number) => pathSet.has(postKey(x, y)) || this.postKeys.has(postKey(x, y))
    const drawDY = species === 'iron_post' ? -IRON_POST_DRAW_DY : 0
    const isWall = species === 'wood_wall'
    if (!isWall) {
      showPath.forEach((cell, i) => {
        const next = showPath[i + 1]
        if (!next) return
        const angle = Math.atan2(next.y - cell.y, next.x - cell.x)
        const t = this.railTransform(species, cell.x, cell.y + drawDY, angle, Math.hypot(next.x - cell.x, next.y - cell.y))
        rt.draw(this.postDragStamp(t.tex, i).setScale(t.scaleX, 2).setRotation(t.rotation), t.x - view.x, t.y - view.y)
      })
    }
    const wallBaseH = isWall ? this.textures.getFrame('wood_wall_upright').height : 0
    showPath.forEach((cell, i) => {
      if (this.postKeys.has(postKey(cell.x, cell.y))) return
      const tall = isWall && i % WOOD_WALL_TALL_INTERVAL === WOOD_WALL_TALL_INTERVAL - 1
      const tex = this.postTexture({ x: cell.x, y: cell.y, species, diagonal: true, tall }, has)
      rt.draw(this.postDragStamp(tex).setOrigin(0.5, wallBaseH > 0 ? 1 : 0.5), cell.x - view.x, cell.y + drawDY + wallBaseH - view.y)
    })
    rt.render()
  }

  private postDragStamp(tex: string, slot?: number): Phaser.GameObjects.Sprite {
    const key = slot === undefined ? tex : `${tex}#${slot}`
    let stamp = this.postDragStamps.get(key)
    if (!stamp) {
      stamp = this.make.sprite({ x: 0, y: 0, key: tex, add: false }).setScale(2)
      this.postDragStamps.set(key, stamp)
    }
    return stamp
  }

  private clearPostDragGhosts() {
    if (this.postDragRT) { this.postDragRT.destroy(); this.postDragRT = null }
    for (const s of this.postDragStamps.values()) s.destroy()
    this.postDragStamps.clear()
    this.postDragAnchor = null
    this.postDragSpecies = null
  }

  private startGateDrag(clickX: number, clickY: number): boolean {
    const self = getLocalPlayer()
    const stack = self.inventory[self.selectedInventorySlot]
    if (!stack || stack.type !== 'fence_gate') return false
    const dx = clickX - this.player.x
    const dy = clickY - this.player.y
    if (dx * dx + dy * dy > TOOL_RANGE * TOOL_RANGE) return false
    const sx = Math.round(clickX / GATE_GRID) * GATE_GRID
    const sy = Math.round(clickY / GATE_GRID) * GATE_GRID
    this.gateDragAnchor = { x: sx, y: sy }
    return true
  }

  isGateDragging(): boolean {
    return this.gateDragAnchor !== null
  }

  private gateDragTarget(): { x: number; y: number } {
    const ptr = this.input.activePointer
    const w = this.cameras.main.getWorldPoint(ptr.x, ptr.y)
    return { x: Math.round(w.x / GATE_GRID) * GATE_GRID, y: Math.round(w.y / GATE_GRID) * GATE_GRID }
  }

  private gateDragStamp(tex: string): Phaser.GameObjects.Sprite {
    let s = this.gateDragStamps.get(tex)
    if (!s) {
      s = this.make.sprite({ x: 0, y: 0, key: tex, add: false })
      this.gateDragStamps.set(tex, s)
    }
    return s
  }

  private updateGateDragGhosts() {
    if (!this.gateDragAnchor) return
    const cam = this.cameras.main
    const view = cam.worldView
    if (!this.gateDragRT) {
      this.gateDragRT = this.add.renderTexture(view.x, view.y, view.width, view.height)
        .setOrigin(0, 0)
        .setAlpha(0.65)
        .setDepth(900000)
    }
    const rt = this.gateDragRT
    if (rt.width !== view.width || rt.height !== view.height) rt.setSize(view.width, view.height)
    rt.setPosition(view.x, view.y)
    rt.clear()
    const anchor = this.gateDragAnchor
    const target = this.gateDragTarget()
    const { angle, anchors } = gateRow(anchor.x, anchor.y, target.x, target.y)
    const layouts = anchors.map(a => gateLayout(a.x, a.y, angle))
    for (const layout of layouts) {
      for (const r of layout.rails) {
        rt.draw(this.gateDragStamp(GATE_RAIL_TEX).setScale(r.length, GATE_DRAW_SCALE).setRotation(angle), r.x - view.x, r.y - view.y)
      }
    }
    for (const p of layouts.flatMap(l => l.posts).sort((a, b) => a.y - b.y)) {
      rt.draw(this.gateDragStamp(GATE_POST_TEX).setScale(GATE_DRAW_SCALE), p.x - view.x, p.y - view.y)
    }
    rt.render()
  }

  private clearGateDragGhosts() {
    if (this.gateDragRT) { this.gateDragRT.destroy(); this.gateDragRT = null }
    for (const s of this.gateDragStamps.values()) s.destroy()
    this.gateDragStamps.clear()
    this.gateDragAnchor = null
  }

  private postTexture(p: PlacedPost, has: (x: number, y: number) => boolean): string {
    const species = p.species ?? 'post'
    const orientation = postOrientation(p.x, p.y, species, p.diagonal === true, has)
    if (orientation === 'horizontal') return species
    if (orientation === 'vertical') return `${species}_v`
    return `${species}_upright`
  }

  private syncPosts() {
    const stamp = ++this.postStamp
    this.postKeys.clear()
    for (const p of state.placedPosts) this.postKeys.add(postKey(p.x, p.y))
    const has = (x: number, y: number) => this.postKeys.has(postKey(x, y))
    for (const p of state.placedPosts) {
      const key = postKey(p.x, p.y)
      const species = p.species ?? 'post'
      const orientation = postOrientation(p.x, p.y, species, p.diagonal === true, has)
      let entry = this.postCollision.get(key)

      if (entry && (entry.orientation !== orientation || entry.species !== species)) {
        this.removePostCollision(entry)
        entry = undefined
      }
      if (!entry) {
        const obs = { ...postObstacleBox(p.x, p.y, species, orientation), kind: 'post' as ObstacleKind }
        this.obstacles.push(obs)
        entry = { x: p.x, y: p.y, species, orientation, obs, body: this.makePostBlocker(obs), stamp }
        this.postCollision.set(key, entry)
      }
      entry.stamp = stamp
      const sprite = this.placedPostSprites.get(key)
      if (sprite) {
        const tex = this.postTexture(p, has)
        if (sprite.texture.key !== tex) sprite.setTexture(tex)
        const baseDrawY = species === 'iron_post' ? p.y - IRON_POST_DRAW_DY : p.y
        const isWallDiag = species === 'wood_wall' && p.diagonal === true
        const drawY = isWallDiag ? baseDrawY + this.textures.getFrame('wood_wall_upright').height : baseDrawY
        if (isWallDiag && sprite.originY !== 1) sprite.setOrigin(0.5, 1)
        if (sprite.y !== drawY) sprite.setY(drawY)
        const railSprite = this.postRailSprites.get(key)
        const wantRail = !!p.rail && (p.species ?? 'post') !== 'wood_wall'
        if (wantRail && !railSprite) this.postRailSprites.set(key, this.makePostRail(p))
        else if (!wantRail && railSprite) { railSprite.destroy(); this.postRailSprites.delete(key) }
      }
    }
    for (const [key, entry] of this.postCollision) {
      if (entry.stamp === stamp) continue
      this.removePostCollision(entry)
      this.postCollision.delete(key)
      this.destroyPostSprites(key)
      this.spawnParticles(entry.x, entry.y, spriteColors(entry.species))
    }
  }

  private static POST_RAIL_DEPTH_ABOVE = POST_GRID + 1

  private railTransform(species: PostSpecies, x: number, y: number, angle: number, length: number) {
    const tex = `${species}_rail`
    return {
      tex,
      x: x + POST_UPRIGHT_DX + Math.cos(angle) * length / 2,
      y: y + Math.sin(angle) * length / 2,
      scaleX: length / this.textures.getFrame(tex).width,
      rotation: boardAngle(angle),
    }
  }

  private makePostRail(p: PlacedPost): Phaser.GameObjects.Sprite {
    const rail = p.rail!
    const y = rail.species === 'iron_post' ? p.y - IRON_POST_DRAW_DY : p.y
    const t = this.railTransform(rail.species, p.x, y, rail.angle, rail.length)
    return this.add.sprite(t.x, t.y, t.tex).setScale(t.scaleX, 2).setRotation(t.rotation).setDepth(p.y - 8 + Overworld.POST_RAIL_DEPTH_ABOVE)
  }

  private destroyPostSprites(key: string) {
    const sprite = this.placedPostSprites.get(key)
    if (sprite) { sprite.destroy(); this.placedPostSprites.delete(key) }
    const rail = this.postRailSprites.get(key)
    if (rail) { rail.destroy(); this.postRailSprites.delete(key) }
  }

  private removePostCollision(entry: { obs: { x: number; y: number; w: number; h: number; kind: ObstacleKind }; body: MatterJS.BodyType }) {
    const i = this.obstacles.indexOf(entry.obs)
    if (i !== -1) this.obstacles.splice(i, 1)
    this.matter.world.remove(entry.body)
  }

  private spawnParticles(x: number, y: number, colors: number[], wave = 0) {
    spawnParticles(this, x, y, colors, wave)
  }

  private spawnGoldFloat(x: number, y: number, amount: number) {
    const startY = y - 12
    const txt = this.add.bitmapText(x, startY, 'mainSmall', `+${amount} gold`, FONT.cost)
      .setOrigin(0.5, 1)
      .setTint(COLORS.uiGold)
    this.tweens.add({
      targets: txt,
      y: startY - 36,
      alpha: 0,
      duration: 3000,
      ease: 'Cubic.easeOut',
      onComplete: () => txt.destroy(),
    })
  }

  private pushCratesForPlayers(dt: number) {
    for (const t of aiTargets(undefined)) {
      if (t.mounted) continue
      const p = getPlayer(t.peerId)
      if (!p || (p.moveDirX === 0 && p.moveDirY === 0)) continue
      const step = (p.moveSpeed() * dt) / 1000
      this.crates.push(t.x + p.moveDirX * step, t.y + p.moveDirY * step, PLAYER_HALF, p.moveDirX, p.moveDirY)
    }
  }

  private tryHoldSwing() {
    const pointer = this.input.activePointer
    if (!pointer.leftButtonDown()) return
    if (pointer.rightButtonDown()) return
    if (!getLocalPlayer().playerInWorld) return
    const ui = this.scene.get('UI') as UI
    if (ui.isDialogueOpen()) return
    const drag = ui.getDragController()
    if (!drag || drag.isHolding()) return
    if (ui.isPointerOverInventory(pointer.x, pointer.y)) return
    if (this.postDragAnchor || this.troughDragAnchor || this.gateDragAnchor) return
    if (this.pendingPipeFrom !== null) return
    if (state.gameTime - getLocalPlayer().lastSwingAt < CHOP_COOLDOWN_MS) return
    const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y)
    const action = this.resolveOverworldAction(world.x, world.y)
    if (!action || !SUSTAINABLE_KINDS.has(action.kind)) return
    dispatchClick(this.clickHandlers, action, world.x, world.y)
  }

  update(_t: number, dt: number) {
    this.updateCall(dt)
    const self = getLocalPlayer()
    self.playerX = this.player.x
    self.playerY = this.player.y

    if (!self.interior && consumeHurt(LOCAL_PEER_ID, self.hurtCount)) playHurtBlink(this, this.player, () => playerTexture(self))

    const simulating = isSimulating()
    this.tryHoldSwing()
    if (simulating) {
      stepBots(dt, (px, py) => this.collidesAt(px, py, undefined, true))
      stepWorld(dt)
    } else {
      advanceClock(dt)
    }
    tickSession(dt)
    syncRooms(this.game)
    this.syncHonseViews()
    this.syncHonseRiders()
    this.drainLocalEvents()
    if (!self.interior) {
      self.moveDirX = 0
      self.moveDirY = 0
    }

    if (dt > 0) {
      getLocalPlayer().vx = (this.player.x - this.playerLastX) * 1000 / dt
      getLocalPlayer().vy = (this.player.y - this.playerLastY) * 1000 / dt
    }
    this.playerLastX = this.player.x
    this.playerLastY = this.player.y

    const overworldVisible = this.cameras.main.visible

    const overworldTargets = aiTargets(undefined)
    const mounted = getLocalPlayer().mounted
    const leaderMap = mounted !== null
      ? honseLeaderMap(mounted)
      : null

    if (simulating) updateHonses(
      state.honses,
      dt,
      state.gameTime,
      (px, py, ignoreHonseId) => this.collidesAt(px, py, ignoreHonseId),
      (honseId) => honseTetherAnchors(honseId),
      mountedHonseIds(),
      overworldTargets,
      (honseId) => {
        const leaderId = leaderMap?.get(honseId)
        return leaderId === undefined ? null : state.honses.get(leaderId) ?? null
      },
      HORSE_GEAR_SPEEDS[1],
      nearestFilledTrough,
      drainTroughGroup,
      worldRoll,
    )
    if (simulating) {
      this.coyotes.simulate(dt)
      this.bandits.simulate(dt)
    }
    this.coyotes.sync()
    this.bandits.sync()
    this.updateBullets(dt)
    if (simulating) this.applyChargeHits(overworldTargets)
    if (getLocalPlayer().inventory[getLocalPlayer().selectedInventorySlot]?.type === 'pipe') {
      const ptr = this.input.activePointer
      const w = this.cameras.main.getWorldPoint(ptr.x, ptr.y)
      this.updatePipeGhosts(w.x, w.y)
    } else if (this.pendingPipeFrom !== null || this.pipeHoverGhost || this.pipeSourceMarker) {
      this.clearPipeGhosts()
    }

    if (this.postDragAnchor) {
      const self = getLocalPlayer()
      const stack = self.inventory[self.selectedInventorySlot]
      if (!stack || (stack.type !== 'post' && stack.type !== 'cedar_post' && stack.type !== 'iron_post' && stack.type !== 'wood_wall')) {
        this.clearPostDragGhosts()
      } else {
        this.updatePostDragGhosts()
      }
    }

    if (this.troughDragAnchor) {
      const self = getLocalPlayer()
      const stack = self.inventory[self.selectedInventorySlot]
      if (!stack || stack.type !== this.troughDragKind) {
        this.clearTroughDragGhosts()
      } else {
        this.updateTroughDragGhosts()
      }
    }

    if (this.gateDragAnchor) {
      const self = getLocalPlayer()
      const stack = self.inventory[self.selectedInventorySlot]
      if (!stack || stack.type !== 'fence_gate') {
        this.clearGateDragGhosts()
      } else {
        this.updateGateDragGhosts()
      }
    }

    const ptr = this.input.activePointer
    const dw = this.cameras.main.getWorldPoint(ptr.x, ptr.y)
    if (this.resolveOverworldAction(dw.x, dw.y)?.kind === 'place-deed') {
      const self = getLocalPlayer()
      const heldDef = ITEMS[self.inventory[self.selectedInventorySlot]!.type]
      const cols = heldDef.deedCols ?? 1
      const rows = heldDef.deedRows ?? 1
      drawDeedGhost(this, dw.x, dw.y, cols, rows, deedPlaceable(heldDef, dw.x, dw.y))
    } else {
      clearDeedGhost()
    }

    if (simulating) this.resetStrayHonses()

    if (getLocalPlayer().mounted === null) {
      const half = PLAYER_HALF
      for (const h of state.honses.values()) {
        if (h.mode === 'charge_dash') continue
        const b = getHonseBodyAABB(h)
        const px = this.player.x
        const py = this.player.y
        if (aabbOverlap(px, py, half, b.x, b.y, b.w, b.h)) {
          const overlapLeft   = (px + half) - b.x
          const overlapRight  = (b.x + b.w) - (px - half)
          const overlapTop    = (py + half) - b.y
          const overlapBottom = (b.y + b.h) - (py - half)
          const minX = Math.min(overlapLeft, overlapRight)
          const minY = Math.min(overlapTop, overlapBottom)
          if (minX < minY) {
            this.player.x += overlapLeft < overlapRight ? -minX : minX
          } else {
            this.player.y += overlapTop < overlapBottom ? -minY : minY
          }
        }
      }
    }

    {
      const pushed = this.coyotes.pushOutPlayer(this.player.x, this.player.y, PLAYER_HALF)
      this.player.x = pushed.x
      this.player.y = pushed.y
    }
    for (const h of state.honses.values()) {
      const s = this.honseSprites.get(h.id)
      if (!s) continue
      const mb = this.honseBodies.get(h.id)
      const yOff = HONSE_TUNING[h.species].bodyYOffset
      if (mb && !simulating) {
        if (h.id === mounted) {
          h.x = mb.position.x
          h.y = mb.position.y - yOff
        } else {
          if (mb.isSleeping) { mb.isSleeping = false; (mb as any).sleepCounter = 0 }
          chaseVelocity(this, mb, h.x, h.y + yOff, dt)
        }
      } else if (mb) {
        const knocked = h.dying || state.gameTime < h.knockbackUntil
        const isFollower = leaderMap?.has(h.id) ?? false
        if (isFollower && !knocked) {
          if (mb.isSleeping) { mb.isSleeping = false; (mb as any).sleepCounter = 0 }
          this.driveBodyOnSlope(h, mb, h.vx / 60, h.vy / 60)
          h.x = mb.position.x
          h.y = mb.position.y - yOff
        } else {
          if (h.id !== getLocalPlayer().mounted && !knocked) {
            if (mb.isSleeping) { mb.isSleeping = false; (mb as any).sleepCounter = 0 }
            chaseVelocity(this, mb, h.x, h.y + yOff, dt)
          }
          h.x = mb.position.x
          h.y = mb.position.y - yOff
        }
      }
      const tethers = simulating ? honseTetherAnchors(h.id) : []
      for (const t of tethers) {
        const rx = h.x - t.x
        const ry = h.y - t.y
        const distSq = rx * rx + ry * ry
        const maxSq = ROPE_LEASH_LENGTH * ROPE_LEASH_LENGTH
        if (distSq > maxSq) {
          const dist = Math.sqrt(distSq)
          h.x = t.x + (rx / dist) * ROPE_LEASH_LENGTH
          h.y = t.y + (ry / dist) * ROPE_LEASH_LENGTH
          if (mb) this.matter.body.setPosition(mb, { x: h.x, y: h.y + 3 }, false)
        }
      }
      this.settleBodyLift(h)
      s.x = h.x
      s.y = h.y
      s.setDepth(h.y - 8)
      s.setFlipX(h.facingRight)
      const sh = this.honseShadows.get(h.id)
      if (sh) { sh.x = h.x; sh.y = h.y + HONSE_FEET_DY; sh.setDepth(h.y - 9) }
      const rider = this.honseBanditSprites.get(h.id)
      if (rider) {
        rider.bandit.setPosition(h.x, h.y + MOUNT_SADDLE_Y).setDepth(h.y - 7)
        rider.manacles.setPosition(h.x, h.y + MOUNT_SADDLE_Y + BANDIT_MANACLE_ICON_DY).setDepth(h.y - 6)
      }

      const hurtTex = `${h.species}_hurt`
      const desiredTex = state.gameTime < h.hurtUntil ? hurtTex
        : state.gameTime < h.feedUntil ? `${h.sprite}_feed`
        : h.sprite
      if (s.texture.key !== desiredTex) {
        s.setTexture(desiredTex)
        if (desiredTex === hurtTex) s.clearTint()
        else if (h.tinted) s.setTint(h.tint); else s.clearTint()
      }

      if (simulating && h.dying && state.gameTime >= h.hurtUntil) {
        this.removeHonse(h)
        continue
      }

      if (state.gameTime < h.hurtUntil) {
        s.setTint(0xFF3030)
      } else if (h.tinted) {
        s.setTint(h.tint)
      } else {
        s.clearTint()
      }

      const last = this.honseLastPrint.get(h.id)
      if (!last) {
        this.honseLastPrint.set(h.id, { x: h.x, y: h.y })
      } else {
        const pdx = h.x - last.x
        const pdy = h.y - last.y
        if (pdx * pdx + pdy * pdy >= 36 * 36) {
          this.chunkTerrain.stampFootprint(h.x, h.y + 10, COLORS.honseFootprint, 0.7)
          this.honseLastPrint.set(h.id, { x: h.x, y: h.y })
        }
      }
    }
    this.honseBells.sync(state.honses)

    this.crates.update(dt)
    this.placedDecor.sync()
    this.syncGraves()
    this.gates.update()

    this.rope.update()

    updateTumbleweeds(this, this.player.x, this.player.y, PLAYER_HALF)

    if (overworldVisible && Phaser.Input.Keyboard.JustDown(this.rKey)) {
      submitIntent({ kind: 'reload' })
    }

    if (simulating && overworldVisible && Phaser.Input.Keyboard.JustDown(this.devToggleTroughFillKey)) {
      const ptr = this.input.activePointer
      const w = this.cameras.main.getWorldPoint(ptr.x, ptr.y)
      cycleTroughFill(w.x, w.y)
    }

    if (overworldVisible && Phaser.Input.Keyboard.JustDown(this.eKey)) {
      const ui = this.scene.get('UI') as UI
      if (getLocalPlayer().carriedBandit) {
        const nearHonse = this.canMount()
        if (nearHonse !== null) {
          this.openCarryHonseMenu(nearHonse)
        } else {
          submitIntent({ kind: 'put-down-bandit' })
        }
      } else if (this.interactMenuTarget) {
        if (ui.isCrateOpen()) ui.closeCrate()
        this.closeInteractMenu()
      } else if (ui.isBuildMenuOpen()) {
        ui.closeMenu()
      } else if (ui.isCrateOpen()) {
        ui.closeCrate()
      } else if (ui.isUpperInventoryOpen()) {
        this.registry.events.emit('toggle-inventory')
      } else {
        const target = this.findNearestInteractable(this.player.x, this.player.y)
        if (target && target.options.length === 1) {
          target.options[0].act()
        } else if (target) {
          this.openInteractMenu(target)
        } else {
          this.registry.events.emit('toggle-inventory')
        }
      }
    }

    {
      let promptTarget: { x: number; y: number } | null = null
      if (overworldVisible && !this.interactMenuTarget && getLocalPlayer().health > 0) {
        const nearest = this.findNearestInteractable(this.player.x, this.player.y)
        if (nearest) promptTarget = { x: nearest.x, y: nearest.y + nearest.promptDy }
      }
      if (promptTarget) {
        this.ePrompt.setPosition(promptTarget.x, promptTarget.y).setVisible(true)
      } else if (this.ePrompt.visible) {
        this.ePrompt.setVisible(false)
      }
    }

    const localMounted = getLocalPlayer().mounted
    const mountedHonse = overworldVisible && localMounted !== null ? state.honses.get(localMounted) : undefined
    if (mountedHonse) {
      let dx = 0
      let dy = 0
      if (this.wasd.A.isDown || this.arrows.left!.isDown) dx -= 1
      if (this.wasd.D.isDown || this.arrows.right!.isDown) dx += 1
      if (this.wasd.W.isDown) dy -= 1
      if (this.wasd.S.isDown) dy += 1
      if (dx !== 0 && dy !== 0) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2 }
      const reversedX = dx !== 0 && this.mountedLastDx !== 0 && Math.sign(dx) !== Math.sign(this.mountedLastDx)
      const reversedY = dy !== 0 && this.mountedLastDy !== 0 && Math.sign(dy) !== Math.sign(this.mountedLastDy)
      if (reversedX || reversedY) {
        this.mountedRampTime = 0
      }
      if (dx === 0 && dy === 0) {
        this.mountedRampTime = 0
      } else {
        this.mountedRampTime = Math.min(this.mountedRampTime + dt, MOUNTED_RAMP_MS)
      }
      this.mountedLastDx = dx
      this.mountedLastDy = dy

      const rampFrac = this.mountedRampTime / MOUNTED_RAMP_MS
      const leadingString = honseLeaderMap(mountedHonse.id).size > 0
      const speed = leadingString
        ? HORSE_GEAR_SPEEDS[1] * mountedHonse.speedMul
        : getLocalPlayer().inventory[getLocalPlayer().selectedInventorySlot]?.type === 'quirt'
        ? HORSE_GEAR_SPEEDS[this.horseGear] * mountedHonse.speedMul
        : (MOUNTED_SPEED_MIN + (MOUNTED_SPEED_MAX - MOUNTED_SPEED_MIN) * rampFrac) * mountedHonse.speedMul
      const pathSpeed = speed * pathSpeedMultiplier(mountedHonse.x, mountedHonse.y + HONSE_FEET_DY + mountedHonse.lift)

      const tethers = honseTetherAnchors(mountedHonse.id)
      if (isRopeAttached(LOCAL_PEER_ID, null)) {
        const leash = leashAnchor(LOCAL_PEER_ID, null)
        if (leash) tethers.push(leash)
      }
      for (const tether of tethers) {
        if (dx === 0 && dy === 0) break
        const rx = mountedHonse.x - tether.x
        const ry = mountedHonse.y - tether.y
        const dist = Math.sqrt(rx * rx + ry * ry)
        if (dist > 0.0001) {
          const rNormX = rx / dist
          const rNormY = ry / dist
          const radial = dx * rNormX + dy * rNormY
          if (radial > 0) {
            const softStart = ROPE_LEASH_LENGTH * ROPE_LEASH_SOFT_START
            const t = Math.max(0, Math.min(1, (dist - softStart) / (ROPE_LEASH_LENGTH - softStart)))
            const scale = 1 - t
            dx -= radial * rNormX
            dy -= radial * rNormY
            dx += radial * scale * rNormX
            dy += radial * scale * rNormY
          }
        }
      }
 
      const mb = this.honseBodies.get(mountedHonse.id)
      if (mb) {
        if (mb.isSleeping) { mb.isSleeping = false; (mb as any).sleepCounter = 0 }
        let vx = (dx * pathSpeed) / 60
        let vy = (dy * pathSpeed) / 60
        const cp = (this.time.now - this.honseRopeContactAt <= 120) ? this.honseRopeContactPoint : null
        if (cp) {
          let ix = cp.x - mb.position.x
          let iy = cp.y - mb.position.y
          const ilen = Math.sqrt(ix * ix + iy * iy)
          if (ilen > 0.0001) {
            ix /= ilen; iy /= ilen
  
            let nx = ix, ny = iy   
            const line = this.honseRopeLine
            if (line) {
              const lx = line.bx - line.ax, ly = line.by - line.ay
              const llen = Math.sqrt(lx * lx + ly * ly)
              if (llen > 0.0001) {
                let px = -ly / llen, py = lx / llen
                if (px * ix + py * iy < 0) { px = -px; py = -py }
                nx = px; ny = py
              }
            }
            const bx = (ix + nx) * 0.5, by = (iy + ny) * 0.5
            const blen = Math.sqrt(bx * bx + by * by)
            if (blen > 0.0001) {
              const cancelX = bx / blen, cancelY = by / blen
              const into = vx * cancelX + vy * cancelY
              if (into > 0) { vx -= into * cancelX; vy -= into * cancelY }
            }
          }
        }
        this.driveBodyOnSlope(mountedHonse, mb, vx, vy)
      }

      for (const tether of tethers) {
        if (!mb) break
        const rx = mb.position.x - tether.x
        const ry = (mb.position.y - 3) - tether.y
        const distSq = rx * rx + ry * ry
        const maxSq = ROPE_LEASH_LENGTH * ROPE_LEASH_LENGTH
        if (distSq > maxSq) {
          const dist = Math.sqrt(distSq)
          const outX = rx / dist, outY = ry / dist
          const v = mb.velocity
          const outward = v.x * outX + v.y * outY
          if (outward > 0) {
            this.matter.body.setVelocity(mb, { x: v.x - outward * outX, y: v.y - outward * outY })
          }
        }
      }
      if (dx > 0.001) mountedHonse.facingRight = true
      else if (dx < -0.001) mountedHonse.facingRight = false
      this.player.x = mountedHonse.x
      this.player.y = mountedHonse.y + MOUNT_SADDLE_Y
      getLocalPlayer().lift = mountedHonse.lift
      this.player.setDepth(mountedHonse.y - 7)
      this.playerShadow.setVisible(false)
    } else if (overworldVisible && !this.inPopup && getLocalPlayer().health > 0) {
      const self = getLocalPlayer()
      const speed = self.moveSpeed()
      const step = (speed * dt) / 1000
      const knockedBack = state.gameTime < self.knockbackUntil
      let dx = 0
      let dy = 0
      if (!knockedBack) {
        if (this.wasd.A.isDown || this.arrows.left!.isDown) dx -= 1
        if (this.wasd.D.isDown || this.arrows.right!.isDown) dx += 1
        if (this.wasd.W.isDown) dy -= 1
        if (this.wasd.S.isDown) dy += 1
        if (dx !== 0 && dy !== 0) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2 }
      }
      const collidesAt = (px: number, py: number): boolean => this.collidesAt(px, py)
      const leash = dampenLeash(LOCAL_PEER_ID, null, this.player.x, this.player.y, dx, dy)
      dx = leash.dx
      dy = leash.dy
      self.moveDirX = dx
      self.moveDirY = dy
      const feetY = this.player.y + PLAYER_SHADOW.dy + self.lift
      const slopeMul = slopeSpeedMultiplier(this.player.x, feetY, dx, dy) * pathSpeedMultiplier(this.player.x, feetY)
      const minX = state.worldBounds.minX + 8
      const maxX = state.worldBounds.minX + state.worldBounds.width - 8
      const minY = state.worldBounds.minY + 8
      const maxY = state.worldBounds.minY + state.worldBounds.height - 8
      const totalX = dx * step * slopeMul + (knockedBack ? self.knockbackVx * dt / 1000 : 0)
      const totalY = dy * step * slopeMul + (knockedBack ? self.knockbackVy * dt / 1000 : 0)
      const slice = PLAYER_HALF
      const dist = Math.sqrt(totalX * totalX + totalY * totalY)
      const subSteps = Math.max(1, Math.ceil(dist / slice))
      const incX = totalX / subSteps
      const incY = totalY / subSteps
      const stepOnSlope = (sx: number, sy: number) => {
        const p = slopeStep({ x: this.player.x, y: this.player.y + PLAYER_SHADOW.dy, lift: self.lift }, sx, sy)
        const nx = Phaser.Math.Clamp(p.x, minX, maxX)
        const ny = Phaser.Math.Clamp(p.y - PLAYER_SHADOW.dy, minY, maxY)
        if (collidesAt(nx, ny)) return
        this.player.x = nx
        this.player.y = ny
        self.lift = p.lift
      }
      for (let s = 0; s < subSteps; s++) {
        if (incX !== 0) stepOnSlope(incX, 0)
        if (incY !== 0) stepOnSlope(0, incY)
      }
      if (isRopeAttached(LOCAL_PEER_ID, null)) {
        const anchor = leashAnchor(LOCAL_PEER_ID, null)
        if (anchor !== null) {
          const rx = this.player.x - anchor.x
          const ry = this.player.y - anchor.y
          const distSq = rx * rx + ry * ry
          const maxSq = ROPE_LEASH_LENGTH * ROPE_LEASH_LENGTH
          if (distSq > maxSq) {
            const dist = Math.sqrt(distSq)
            this.player.x = anchor.x + (rx / dist) * ROPE_LEASH_LENGTH
            this.player.y = anchor.y + (ry / dist) * ROPE_LEASH_LENGTH
          }
        }
      }
      this.player.setDepth(this.player.y + PLAYER_DEPTH_DY)
      this.playerShadow.setVisible(true)
      this.playerShadow.setPosition(this.player.x + PLAYER_SHADOW.dx, this.player.y + PLAYER_SHADOW.dy)
      this.playerShadow.setDepth(this.player.y + PLAYER_SHADOW.depthDY)
    }
    this.carriedView.sync(this.player.x, this.player.y, this.player.depth)
    if (simulating) this.pushCratesForPlayers(dt)

    const px = this.player.x
    const py = this.player.y

    this.chunkTerrain.bakeVisible()

    this.decorCullElapsed += dt
    if (this.decorCullElapsed >= DECOR_CULL_INTERVAL_MS) {
      this.cullWorld()
      this.chunkTerrain.freeFar()
      this.decorCullElapsed = 0
    }

    if (overworldVisible && this.interactMenuTarget) {
      const dx = px - this.interactMenuTarget.x
      const dy = py - this.interactMenuTarget.y
      if (dx * dx + dy * dy > this.interactMenuTarget.rangeSq) this.closeInteractMenu()
    }

    const localPlayer = getLocalPlayer()
    for (const coin of localPlayer.coinPickups) this.spawnGoldFloat(coin.x, coin.y, coin.reward)
    localPlayer.coinPickups.length = 0
    if (simulating) {
      for (const hit of sharedState.takeHonseHits()) {
        const h = state.honses.get(hit.honseId)
        if (h) this.damageHonse(h, hit.damage, hit.fromX, hit.fromY)
      }
    }
    for (const plotId of sharedState.takeDepotPayouts()) {
      const view = this.plotViews.get(plotId)
      if (view) this.spawnParticles(view.x, view.y - 20, DEPOT_PAYOUT_COLORS)
    }

    this.syncPlots()
    this.pipeViews.sync(state.pipes.values())
    for (const c of sharedState.takeTileChanges()) this.chunkTerrain.markTileDirty(c.x, c.y)
    this.syncPosts()
    this.syncTroughs()
    this.syncTreeChops()
    this.syncRocks()
    this.dugViews.sync(state.dugSpots)
    this.revealedViews.sync(state.revealedItems)
    this.digViews.sync(sharedState.pendingDigs)
    this.remotePlayers.sync()
    this.drops.sync()

    if (getLocalPlayer().health === 0) {
      if (simulating) this.npcs.simulate(dt)
      this.npcs.sync()
      return
    }

    let inAnyDoorZone = false
    for (const plot of state.plots.values()) {
      if (plot.built === 'empty') continue
      const view = this.plotView(plot.id)
      if (overworldVisible && Math.abs(px - view.x) < 16 && Math.abs(py - view.y) < 16) {
        inAnyDoorZone = true
        if (!this.doorCheckBlocked) {
          this.enterPlotInterior(plot.id, plot.built)
          return
        }
      }
    }
    for (let i = 0; i < state.worldStructures.length; i++) {
      const s = state.worldStructures[i]
      const inZone = overworldVisible && (
        s.sprite === 'longhouse'
          ? Math.abs(px - s.x) < 40 && Math.abs(py - s.y) < 20
          : (s.type === 'shop' || s.type === 'general_store')
          ? (px - s.x) >= -22 && (px - s.x) <= 46 && Math.abs(py - s.y) < 16
          : s.type === 'church_bell' || s.type === 'church_bell_back'
          ? Math.abs(px - s.x) < 37 && (py - s.y) > -4 && (py - s.y) < 37
          : s.type === 'long_house'
          ? (px - s.x) >= -16 && (px - s.x) <= 26 && Math.abs(py - s.y) < 42
          : s.type === 'abandoned_house'
          ? (px - s.x) >= -26 && (px - s.x) <= 19 && Math.abs(py - s.y) < 16
          : s.type === 'barracks' && s.door
          ? (() => {
              const scale = 2.25
              const w = 65 * scale
              const dx = s.door.side === 'east' ? s.x + w / 2 - 2 : s.door.side === 'west' ? s.x - w / 2 + 2 : s.x
              const dy = s.door.side === 'north' || s.door.side === 'south' ? s.y : s.y + s.door.offset
              return Math.abs(px - dx) < 20 && Math.abs(py - dy) < 20
            })()
          : Math.abs(px - s.x) < 16 && Math.abs(py - s.y) < 16
      )
      if (inZone) {
        inAnyDoorZone = true
        if (!this.doorCheckBlocked) {
          this.enterWorldStructure(i, s.interior ?? s.type)
          return
        }
      }
    }
    for (let i = 0; i < state.worldWells.length; i++) {
      const wl = state.worldWells[i]
      if (overworldVisible && Math.abs(px - wl.x) < 16 && Math.abs(py - wl.y) < 16) {
        inAnyDoorZone = true
        if (!this.doorCheckBlocked) {
          this.enterWorldWell(i)
          return
        }
      }
    }
    if (!inAnyDoorZone) this.doorCheckBlocked = false

    const inSafe = this.playerInSafeZone()
    if (this.wasInSafeZone && !inSafe) {
      self.respawnX = this.playerLastX
      self.respawnY = this.playerLastY
      if (simulating && localState.currentSlotId) saveWorld(localState.currentSlotId)
    }
    this.wasInSafeZone = inSafe

    if (!self.heartsRevealed && !inSafe) {
      self.heartsRevealed = true

      this.registry.set('inCombat', true)
    }

    if (simulating) this.npcs.simulate(dt)
    this.npcs.sync()
  }

  private buildDepotBubbles(plot: PlotState) {
    const old = this.depotBubbles.get(plot.id)
    if (old) { old.container.destroy(); this.depotBubbles.delete(plot.id) }
    if (!plot.depotOrder || plot.depotOrder.length === 0) return
    const view = this.plotView(plot.id)
    const bubbleY = view.y - 76
    const spacing = 44
    const totalW = (plot.depotOrder.length - 1) * spacing
    const container = this.add.container(view.x, bubbleY).setDepth(100000)
    for (let i = 0; i < plot.depotOrder.length; i++) {
      const req = plot.depotOrder[i]
      const def = ITEMS[req.type]
      const bx = -totalW / 2 + i * spacing
      const shadowOff = 2
      const bgShadow = this.add.ellipse(bx + shadowOff, shadowOff, 52, 36, 0x808080).setOrigin(0.5, 0.5).setAlpha(0.3)
      const tailShadowW = 4
      const tailShadowH = 5
      const tailShadow = this.add.triangle(bx + shadowOff, 18 + shadowOff, -tailShadowW, 0, tailShadowW, 0, 0, tailShadowH, 0x808080).setOrigin(0.5, 0).setAlpha(0.3)
      const bg = this.add.ellipse(bx, 0, 52, 36, 0xffffff).setOrigin(0.5, 0.5)
      const tailW = 4
      const tailH = 5
      const tail = this.add.triangle(bx, 18, -tailW, 0, tailW, 0, 0, tailH, 0xffffff).setOrigin(0.5, 0)
      const icon = this.add.sprite(bx, 0, def.sprite).setScale(def.scale)
      container.add([bgShadow, tailShadow, bg, tail, icon])
    }
    this.depotBubbles.set(plot.id, { container, order: plot.depotOrder })
  }

}
