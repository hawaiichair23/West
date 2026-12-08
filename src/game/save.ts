import { state } from './state'
import { localState } from './localState'
import { sharedState } from './sharedState'
import { LOCAL_PEER_ID, PlayerState, getLocalPlayer, getOfflinePlayers, getPlayers, type PeerId } from './playerState'
import { resolveSettings, type WorldSettings } from './worldSettings'
import { decodeValue, encodeValue } from './codec'

const INDEX_KEY = 'west:worlds'
const SLOT_PREFIX = 'west:world:'

const RUNTIME_ONLY_KEYS = new Set<string>([
  'menuPreview',
  'pausedSlotId',
  'currentSlotId',
  'npcs',
  'worldSettings',
  'isBot',
  'botSteerSide',
  'botSlideDirX',
  'botSlideDirY',
  'botSlideUntil',

  'sustainedAction',
  'dialogueStarts',
])

export interface WorldSlot {
  id: string
  name: string
  seedText: string
  worldSeed: number
  settings: WorldSettings
  createdAt: number
  lastPlayedAt: number
  screenshot?: string
}

export function listWorlds(): WorldSlot[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as WorldSlot[]
    if (!Array.isArray(parsed)) return []
    return parsed.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
  } catch {
    return []
  }
}

function writeIndex(worlds: WorldSlot[]) {
  localStorage.setItem(INDEX_KEY, JSON.stringify(worlds))
}

export function createWorld(opts: {
  name: string
  seedText: string
  worldSeed: number
  settings: WorldSettings
}): WorldSlot {
  const worlds = listWorlds()
  const existing = new Set(worlds.map(w => w.name))
  let name = opts.name
  let n = 2
  while (existing.has(name)) {
    name = `${opts.name} ${n}`
    n++
  }
  const slot: WorldSlot = {
    id: crypto.randomUUID(),
    name,
    seedText: opts.seedText,
    worldSeed: opts.worldSeed,
    settings: opts.settings,
    createdAt: Date.now(),
    lastPlayedAt: Date.now(),
  }
  worlds.unshift(slot)
  writeIndex(worlds)
  return slot
}

function serializePlayer(p: PlayerState): Record<string, unknown> {
  const fields: Record<string, unknown> = {}
  const anyPlayer = p as unknown as Record<string, unknown>
  for (const key of Object.keys(anyPlayer)) {
    if (key.startsWith('_')) continue
    if (RUNTIME_ONLY_KEYS.has(key)) continue
    if (typeof anyPlayer[key] === 'function') continue
    fields[key] = anyPlayer[key]
  }
  return fields
}

function applyPlayer(p: PlayerState, fields: Record<string, unknown>) {
  const anyPlayer = p as unknown as Record<string, unknown>
  for (const key of Object.keys(fields)) {
    if (RUNTIME_ONLY_KEYS.has(key)) continue
    if (!(key in anyPlayer)) continue
    anyPlayer[key] = fields[key]
  }
}

export function saveWorld(slotId: string, screenshot?: string) {
  const worlds = listWorlds()
  const slot = worlds.find(w => w.id === slotId)
  if (!slot) return
  slot.lastPlayedAt = Date.now()
  if (screenshot) slot.screenshot = screenshot
  writeIndex(worlds)
  const snapshot: Record<string, unknown> = {}
  const anyState = state as unknown as Record<string, unknown>
  const keys = new Set<string>(Object.keys(state))
  const proto = Object.getPrototypeOf(state)
  for (const key of Object.getOwnPropertyNames(proto)) {
    if (key === 'constructor') continue
    const descriptor = Object.getOwnPropertyDescriptor(proto, key)
    if (descriptor?.get) keys.add(key)
  }
  for (const key of keys) {
    if (key.startsWith('_')) continue
    if (RUNTIME_ONLY_KEYS.has(key)) continue
    const val = anyState[key]
    if (typeof val === 'function') continue
    snapshot[key] = val
  }
  const players = new Map<PeerId, Record<string, unknown>>()
  for (const [id, p] of getOfflinePlayers()) players.set(id, serializePlayer(p))
  for (const [id, p] of getPlayers()) if (!p.isBot) players.set(id, serializePlayer(p))
  snapshot.players = players
  try {
    localStorage.setItem(SLOT_PREFIX + slotId, encodeValue(snapshot))
  } catch (e) {
    console.error('saveWorld failed:', e)
  }
}

export function loadWorld(slotId: string): { slot: WorldSlot; hadSnapshot: boolean } | null {
  const worlds = listWorlds()
  const slot = worlds.find(w => w.id === slotId)
  if (!slot) return null

  let hadSnapshot = false
  const raw = localStorage.getItem(SLOT_PREFIX + slotId)
  if (raw) {
    try {
      const snapshot = decodeValue<Record<string, unknown>>(raw)
      state.resetAll()
      const anyState = state as unknown as Record<string, unknown>
      for (const key of Object.keys(snapshot)) {
        if (RUNTIME_ONLY_KEYS.has(key)) continue
        if (!(key in anyState)) continue
        anyState[key] = snapshot[key]
      }
      const savedPlayers = snapshot.players as Map<PeerId, Record<string, unknown>> | undefined
      if (savedPlayers) {
        for (const [id, fields] of savedPlayers) {
          if (id === LOCAL_PEER_ID) {
            applyPlayer(getLocalPlayer(), fields)
          } else {
            const p = new PlayerState()
            applyPlayer(p, fields)
            getOfflinePlayers().set(id, p)
          }
        }
      }
      for (const p of [...getPlayers().values(), ...getOfflinePlayers().values()]) {
        if (p.mounted !== null && !state.honses.has(p.mounted)) p.mounted = null
      }
      hadSnapshot = true
    } catch (e) {
      console.error('loadWorld: failed to apply snapshot:', e)
    }
  }

  slot.settings = resolveSettings(slot.settings)
  return { slot, hadSnapshot }
}

export function deleteWorld(slotId: string) {
  const worlds = listWorlds().filter(w => w.id !== slotId)
  writeIndex(worlds)
  localStorage.removeItem(SLOT_PREFIX + slotId)
}

export function setWorldSetting(slotId: string, key: string, value: string | boolean) {
  const worlds = listWorlds()
  const slot = worlds.find(w => w.id === slotId)
  if (!slot) return
  slot.settings[key] = value
  writeIndex(worlds)
  if (slotId !== localState.currentSlotId && slotId !== localState.pausedSlotId) return
  state.worldSettings[key] = value
  if (!sharedState.enemiesEnabled()) sharedState.clearHostiles()
}

export function renameWorld(slotId: string, name: string) {
  const worlds = listWorlds()
  const slot = worlds.find(w => w.id === slotId)
  if (!slot) return
  slot.name = name
  writeIndex(worlds)
  if (slotId === localState.currentSlotId || slotId === localState.pausedSlotId) sharedState.worldName = name
}

export function hasAnyWorld(): boolean {
  return listWorlds().length > 0
}
