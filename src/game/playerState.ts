import { ITEMS, cloneStack, isBag, createBagContents, type ItemDef, type ItemStack, type ItemType } from '../items/types'
import type { BuiltType } from './state'
import { PLAYER_BASE_SPEED, type EntityId } from './sharedState'
import { getPlayerId } from './identity'

export type PeerId = string
export const LOCAL_PEER_ID: PeerId = getPlayerId()

export const MAX_GOLD = 999_999
export const BASE_MAX_HEALTH = 3
export const STARTING_GOLD = 50
export const CARRY_SPEED_MULT = 0.7
export const PLAYER_TEXTURES = ['player', 'player_p2', 'player_p3', 'player_p4'] as const
export const HOST_COLOR_INDEX = 0


export const INVENTORY_SIZE = 15
export const HOTBAR_SIZE = 5
export const MAX_BAGS = 2
export const GENERAL_STORE_SLOTS = 18

export type OpenBuilding =
  | { kind: 'plot'; plotId: EntityId }
  | { kind: 'well'; index: number }
  | { kind: 'store'; index: number }

export interface CarriedBandit {
  name: string
  bounty: number
  contents: (ItemStack | null)[]
}

export class PlayerState {
  name = ''
  colorIndex = HOST_COLOR_INDEX
  pingMs = 0
  gold = STARTING_GOLD
  maxHealth = BASE_MAX_HEALTH
  health = BASE_MAX_HEALTH
  heartsRevealed = false
  tempMaxHealthBonus = 0
  tempMaxHealthExpiry = 0

  inventory: (ItemStack | null)[] = Array.from({ length: INVENTORY_SIZE }, () => null)
  selectedInventorySlot = 0
  cursor: ItemStack | null = null
  itemPickups: { type: ItemType; count: number }[] = []
  coinPickups: { x: number; y: number; reward: number }[] = []

  lastFireAt = 0
  lastSwingAt = 0

  gunFullReloadUntil = 0
  lastGunSlot = -1
  pendingReloadAmount = 0
  invulnerableUntil = 0
  hurtCount = 0
  knockbackVx = 0
  knockbackVy = 0
  knockbackUntil = 0
  moveDirX = 0
  moveDirY = 0
  dialogueStarts: { graphId: string; npcX: number; npcY: number }[] = []

  playerX = 0
  playerY = 0
  respawnX = 0
  respawnY = 0
  vx = 0
  vy = 0
  playerInWorld = true
  interior: { key: string; x: number; y: number } | null = null
  openBuilding: OpenBuilding | null = null
  playerSpeedOverride: number | null = null

  mounted: EntityId | null = null
  carriedBandit: CarriedBandit | null = null

  isBot = false
  botSteerSide: 1 | -1 = 1
  lift = 0
  botSlideDirX = 0
  botSlideDirY = 0
  botSlideUntil = 0

  sustainedAction: { kind: 'mine' | 'chop'; x: number; y: number } | null = null

  unlockedBuildings: Set<BuiltType> = new Set<BuiltType>(['mill', 'well', 'workshop'])
  hasCraftedRope = false
  hasHarvestedHemp = false
  hasCraftedPost = false
  hasCraftedBag = false
  hasPipeUnlock = false

  deputized = false
  flags: Set<string> = new Set()
  generalStoreSlots = new Map<number, (ItemStack | null)[]>()

  moveSpeed(): number {
    return (this.playerSpeedOverride ?? PLAYER_BASE_SPEED) * (this.carriedBandit ? CARRY_SPEED_MULT : 1)
  }

  canReach(x: number, y: number, range: number, interiorKey?: string): boolean {
    const here = this.interior
    if (here?.key !== interiorKey) return false
    if (!here && !this.playerInWorld) return false
    const dx = x - (here ? here.x : this.playerX)
    const dy = y - (here ? here.y : this.playerY)
    return dx * dx + dy * dy <= range * range
  }

  getGeneralStoreSlots(key: number): (ItemStack | null)[] {
    let slots = this.generalStoreSlots.get(key)
    if (!slots) {
      slots = Array.from({ length: GENERAL_STORE_SLOTS }, () => null)
      this.generalStoreSlots.set(key, slots)
    }
    return slots
  }

  isShovelSelected(): boolean {
    const s = this.inventory[this.selectedInventorySlot]
    return s !== null && (ITEMS[s.type]?.digging ?? 0) > 0
  }

  getSelectedTool(): ItemDef | null {
    const s = this.inventory[this.selectedInventorySlot]
    if (!s) return null
    const def = ITEMS[s.type]
    return def.activeTool ? def : null
  }

  getBags(): ItemStack[] {
    const out: ItemStack[] = []
    for (const s of this.inventory) {
      if (s !== null && isBag(s.type)) {
        if (!s.contents) s.contents = createBagContents(s.type)
        out.push(s)
      }
    }
    return out
  }

  inventoryAddAnywhere(stack: ItemStack, opts: { dryRun?: boolean } = {}): number {
    const cap = ITEMS[stack.type].maxStack
    const dryRun = opts.dryRun === true
    let added = 0

    const matches = (s: ItemStack | null) =>
      s !== null && s.type === stack.type && s.rarity === stack.rarity && s.count < cap

    const mergeInto = (s: ItemStack) => {
      const room = cap - s.count
      const moved = Math.min(room, stack.count)
      if (!dryRun) s.count += moved
      stack.count -= moved
      added += moved
    }

    const placeIntoEmpty = (write: (placed: ItemStack) => void) => {
      const moved = Math.min(cap, stack.count)
      if (!dryRun) {
        const placed = cloneStack(stack, moved)
        if (isBag(stack.type) && !placed.contents) {
          placed.contents = createBagContents(stack.type)
        }
        write(placed)
      }
      stack.count -= moved
      added += moved
      return true
    }

    for (const s of this.inventory) {
      if (stack.count <= 0) break
      if (matches(s)) mergeInto(s!)
    }
    for (const bag of this.getBags()) {
      if (stack.count <= 0) break
      for (const s of bag.contents!) {
        if (stack.count <= 0) break
        if (matches(s)) mergeInto(s!)
      }
    }
    for (let i = 0; i < this.inventory.length; i++) {
      if (stack.count <= 0) break
      if (this.inventory[i] === null) {
        if (!placeIntoEmpty(p => { this.inventory[i] = p })) break
      }
    }
    for (const bag of this.getBags()) {
      if (stack.count <= 0) break
      const contents = bag.contents!
      for (let i = 0; i < contents.length; i++) {
        if (stack.count <= 0) break
        if (contents[i] === null) {
          if (!placeIntoEmpty(p => { contents[i] = p })) break
        }
      }
    }
    return added
  }

  roomFor(stack: Readonly<ItemStack>): number {
    return this.inventoryAddAnywhere(cloneStack(stack as ItemStack), { dryRun: true })
  }

  countItem(type: ItemType): number {
    let n = 0
    for (const s of this.inventory) if (s && s.type === type) n += s.count
    return n
  }

  consumeItem(type: ItemType, want: number): number {
    let removed = 0
    for (let i = 0; i < this.inventory.length && removed < want; i++) {
      const s = this.inventory[i]
      if (!s || s.type !== type) continue
      const take = Math.min(s.count, want - removed)
      s.count -= take
      removed += take
      if (s.count <= 0) this.inventory[i] = null
    }
    return removed
  }

  addGold(n: number) {
    this.gold = Math.min(MAX_GOLD, this.gold + n)
  }

  trySpend(n: number): boolean {
    if (this.gold < n) return false
    this.gold -= n
    return true
  }

  changeHealth(n: number) {
    this.health = Math.max(0, Math.min(this.maxHealth, this.health + n))
  }

  takeAllItems(): ItemStack[] {
    const items = [...this.inventory, this.cursor].filter((s): s is ItemStack => s !== null)
    this.inventory.fill(null)
    this.cursor = null
    return items
  }

  healToFull() {
    this.health = this.maxHealth
  }

  increaseMaxHealth(hearts: number) {
    this.maxHealth += hearts
    this.changeHealth(hearts)
  }

  applyTempHearts(bonus: number, durationMs: number, gameTime: number) {
    if (this.tempMaxHealthBonus > 0) this.maxHealth -= this.tempMaxHealthBonus
    this.tempMaxHealthBonus = bonus
    this.tempMaxHealthExpiry = gameTime + durationMs
    this.maxHealth += bonus
    this.health = Math.min(this.health + bonus, this.maxHealth)
  }

  expireTempHearts(gameTime: number) {
    if (this.tempMaxHealthBonus <= 0) return
    if (gameTime < this.tempMaxHealthExpiry) return
    this.maxHealth -= this.tempMaxHealthBonus
    this.health = Math.min(this.health, this.maxHealth)
    this.tempMaxHealthBonus = 0
    this.tempMaxHealthExpiry = 0
  }

  applyFoodEffects(def: ItemDef, gameTime: number) {
    if (def.maxHeartsBonus) this.increaseMaxHealth(def.maxHeartsBonus)
    if (def.tempHeartsBonus && def.tempHeartsDurationMs) this.applyTempHearts(def.tempHeartsBonus, def.tempHeartsDurationMs, gameTime)
    if (def.healFull) this.healToFull()
    else if (def.healHearts) this.changeHealth(def.healHearts)
  }

  eatFromSlot(slot: number, gameTime: number): ItemDef | null {
    const stack = this.inventory[slot]
    if (!stack) return null
    const def = ITEMS[stack.type]
    if (!def.edible) return null
    stack.count -= 1
    if (stack.count <= 0) this.inventory[slot] = null
    this.applyFoodEffects(def, gameTime)
    return def
  }
}

const _players: Map<PeerId, PlayerState> = new Map([[LOCAL_PEER_ID, new PlayerState()]])
const _offline: Map<PeerId, PlayerState> = new Map()

export function resetPlayers() {
  _players.clear()
  _offline.clear()
  _players.set(LOCAL_PEER_ID, new PlayerState())
}

export function getPlayers(): Map<PeerId, PlayerState> {
  return _players
}

export function getPlayer(id: PeerId): PlayerState | undefined {
  return _players.get(id)
}

export function getOfflinePlayers(): Map<PeerId, PlayerState> {
  return _offline
}

export function findPlayer(id: PeerId): PlayerState | undefined {
  return _players.get(id) ?? _offline.get(id)
}

export function getLocalPlayer(): PlayerState {
  const p = _players.get(LOCAL_PEER_ID)
  if (!p) throw new Error('Local player state missing')
  return p
}

export function playerTexture(p: PlayerState): string {
  return PLAYER_TEXTURES[p.colorIndex]
}

export function freeColorIndex(forId: PeerId): number {
  const used = new Set<number>()
  for (const [id, p] of _players) if (id !== forId) used.add(p.colorIndex)
  return PLAYER_TEXTURES.findIndex((_, i) => !used.has(i))
}

export function addPeer(id: PeerId): PlayerState {
  let p = _players.get(id)
  if (!p) {
    p = _offline.get(id) ?? new PlayerState()
    _offline.delete(id)
    _players.set(id, p)
  }
  return p
}

export function removePeer(id: PeerId): boolean {
  if (id === LOCAL_PEER_ID) return false
  const p = _players.get(id)
  if (!p) return false
  _players.delete(id)
  if (!p.isBot) _offline.set(id, p)
  return true
}
