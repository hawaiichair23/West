import { state } from '../state'
import { sharedState } from '../sharedState'
import { addPeer, getLocalPlayer, getPlayer, getPlayers, LOCAL_PEER_ID, removePeer, type PeerId, type PlayerState } from '../playerState'
import { encodeValue } from '../codec'
import { FAST_MAX_CHARS } from './transport'
import { NET_TRANSFORM_PRECISION } from './netConfig'
import { entityMotion, playerMotion } from './remoteMotion'
import type { EntryChanges, HostMessage, PeerEvents, PresenceState, StateDelta, TransformTuple } from './protocol'

type Key = string | number
type Obj = Record<string, unknown>

const HOST_ONLY_FIELDS = new Set(['tileChanges', 'terrainDirty', 'woodDirty', 'depotPayouts', 'honseHits', 'npcCommands', 'lastPipeTickAt'])
const KEYED_ARRAY_FIELDS = new Set(['bullets', 'droppedItems'])
const MOVER_FIELDS = ['x', 'y', 'vx', 'vy', 'steerSide', 'lift']
const UNCOMPARED_FIELDS: Record<string, readonly string[]> = {
  honses: MOVER_FIELDS,
  coyotes: [...MOVER_FIELDS, 'stuckFrames', 'slowFrames'],
  bandits: [...MOVER_FIELDS, 'stuckFrames'],
  npcs: MOVER_FIELDS,
  placedCrates: ['x', 'y'],
  bullets: ['x', 'y', 'travelled'],
}
const TRANSFORM_COLLECTIONS = ['honses', 'coyotes', 'bandits', 'npcs', 'placedCrates']
const TRANSFORM_KEPT_FIELDS = new Map(TRANSFORM_COLLECTIONS.map(c => [c, new Set(UNCOMPARED_FIELDS[c] ?? [])]))
const PLAYERS_COLLECTION = 'players'
const EVENT_QUEUE_FIELDS = ['itemPickups', 'coinPickups', 'dialogueStarts']
const PLAYER_UNCOMPARED_FIELDS = new Set(['playerX', 'playerY', 'vx', 'vy', 'botSteerSide', 'botSlideDirX', 'botSlideDirY', 'botSlideUntil', 'lift', ...EVENT_QUEUE_FIELDS])
const PLAYER_SENT_SKIP = new Set(EVENT_QUEUE_FIELDS)
const PRESENCE_OWNED_FIELDS = new Set(['playerX', 'playerY', 'vx', 'vy', 'moveDirX', 'moveDirY', 'playerInWorld', 'interior', 'selectedInventorySlot', 'lift', ...EVENT_QUEUE_FIELDS])

export interface Baseline {
  values: Map<string, string>
  entries: Map<string, Map<Key, string>>
  gridSizes: Map<string, number>
  players: Map<PeerId, string>
}

export function emptyBaseline(): Baseline {
  return { values: new Map(), entries: new Map(), gridSizes: new Map(), players: new Map() }
}

const shared = sharedState as unknown as Obj

function replicatedKeys(): string[] {
  return Object.keys(shared).filter(k => !HOST_ONLY_FIELDS.has(k) && typeof shared[k] !== 'function')
}

function strip(value: unknown, skip: ReadonlySet<string> | readonly string[] | undefined): unknown {
  if (!skip || value === null || typeof value !== 'object' || Array.isArray(value)) return value
  const skipSet = skip instanceof Set ? skip : new Set(skip)
  const out: Obj = {}
  for (const [k, v] of Object.entries(value as Obj)) {
    if (!skipSet.has(k) && typeof v !== 'function') out[k] = v
  }
  return out
}

function diffEntries(baseline: Baseline, field: string, items: Iterable<[Key, unknown]>, skip: readonly string[] | undefined): EntryChanges | null {
  const prev = baseline.entries.get(field) ?? new Map<Key, string>()
  const next = new Map<Key, string>()
  const changes: EntryChanges = { set: [], removed: [] }
  for (const [key, value] of items) {
    const encoded = encodeValue(strip(value, skip))
    next.set(key, encoded)
    if (prev.get(key) !== encoded) changes.set.push([key, value])
  }
  for (const key of prev.keys()) if (!next.has(key)) changes.removed.push(key)
  baseline.entries.set(field, next)
  return changes.set.length > 0 || changes.removed.length > 0 ? changes : null
}

export function computeDelta(baseline: Baseline, incremental: boolean): StateDelta {
  const delta: StateDelta = { fields: {}, entries: {}, terrain: [], wood: [], players: [], departed: [], depotPayouts: [] }
  const dirty = incremental ? sharedState.takeDirtyTiles() : { terrain: [], wood: [] }
  for (const key of replicatedKeys()) {
    const value = shared[key]
    let changes: EntryChanges | null = null
    if (value instanceof Uint8Array) {
      if (baseline.gridSizes.get(key) !== value.length) {
        delta.fields[key] = value
        baseline.gridSizes.set(key, value.length)
      } else {
        const list = key === 'terrain' ? dirty.terrain : dirty.wood
        const out = key === 'terrain' ? delta.terrain : delta.wood
        for (const index of list) out.push([index, value[index]])
      }
      continue
    }
    if (value instanceof Map) changes = diffEntries(baseline, key, value.entries(), UNCOMPARED_FIELDS[key])
    else if (value instanceof Set) changes = diffEntries(baseline, key, [...value].map(k => [k as Key, true] as [Key, unknown]), undefined)
    else if (KEYED_ARRAY_FIELDS.has(key)) changes = diffEntries(baseline, key, (value as { id: Key }[]).map(e => [e.id, e] as [Key, unknown]), UNCOMPARED_FIELDS[key])
    else if (value !== null && typeof value === 'object' && !Array.isArray(value)) changes = diffEntries(baseline, key, Object.entries(value as Obj), undefined)
    else {
      const encoded = encodeValue(value)
      if (baseline.values.get(key) !== encoded) {
        delta.fields[key] = value
        baseline.values.set(key, encoded)
      }
      continue
    }
    if (changes) delta.entries[key] = changes
  }
  const seen = new Set<PeerId>()
  for (const [id, p] of getPlayers()) {
    seen.add(id)
    const encoded = encodeValue({ ...(strip(p, PLAYER_UNCOMPARED_FIELDS) as Obj), interior: p.interior?.key ?? null })
    if (baseline.players.get(id) === encoded) continue
    baseline.players.set(id, encoded)
    delta.players.push([id, strip(p, PLAYER_SENT_SKIP) as Obj])
  }
  for (const id of [...baseline.players.keys()]) {
    if (seen.has(id)) continue
    baseline.players.delete(id)
    delta.departed.push(id)
  }
  return delta
}

export function deltaIsEmpty(delta: StateDelta): boolean {
  return Object.keys(delta.fields).length === 0
    && Object.keys(delta.entries).length === 0
    && delta.terrain.length === 0
    && delta.wood.length === 0
    && delta.players.length === 0
    && delta.departed.length === 0
    && delta.depotPayouts.length === 0
}

function isPlainObject(v: unknown): v is Obj {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Map) && !(v instanceof Set) && !(v instanceof Uint8Array)
}

function mergeValue(existing: unknown, incoming: unknown): unknown {
  if (Array.isArray(existing) && Array.isArray(incoming)) {
    existing.length = 0
    existing.push(...incoming)
    return existing
  }
  if (existing instanceof Map && incoming instanceof Map) {
    for (const k of [...existing.keys()]) if (!incoming.has(k)) existing.delete(k)
    for (const [k, v] of incoming) existing.set(k, mergeValue(existing.get(k), v))
    return existing
  }
  if (existing instanceof Set && incoming instanceof Set) {
    existing.clear()
    for (const v of incoming) existing.add(v)
    return existing
  }
  if (isPlainObject(existing) && isPlainObject(incoming)) {
    assignFields(existing, incoming, null)
    return existing
  }
  return incoming
}

function assignFields(target: Obj, source: Obj, skip: ReadonlySet<string> | null) {
  for (const [k, v] of Object.entries(source)) {
    if (skip && skip.has(k)) continue
    target[k] = mergeValue(target[k], v)
  }
  for (const k of Object.keys(target)) {
    if (k in source || (skip && skip.has(k)) || typeof target[k] === 'function') continue
    delete target[k]
  }
}

function applyEntries(field: string, changes: EntryChanges) {
  const container = shared[field]
  if (container instanceof Map) {
    const kept = TRANSFORM_KEPT_FIELDS.get(field)
    for (const [key, value] of changes.set) {
      const existing = container.get(key)
      if (kept && isPlainObject(existing) && isPlainObject(value)) assignFields(existing, value, kept)
      else container.set(key, mergeValue(existing, value))
    }
    for (const key of changes.removed) container.delete(key)
    return
  }
  if (container instanceof Set) {
    for (const [key] of changes.set) container.add(key)
    for (const key of changes.removed) container.delete(key)
    return
  }
  if (KEYED_ARRAY_FIELDS.has(field) && Array.isArray(container)) {
    const list = container as Obj[]
    for (const [key, value] of changes.set) {
      const existing = list.find(e => e.id === key)
      if (existing) assignFields(existing, value as Obj, null)
      else list.push(value as Obj)
    }
    const removed = new Set(changes.removed)
    for (let i = list.length - 1; i >= 0; i--) if (removed.has(list[i].id as Key)) list.splice(i, 1)
    return
  }
  if (container !== null && typeof container === 'object') {
    const record = container as Obj
    for (const [key, value] of changes.set) record[String(key)] = mergeValue(record[String(key)], value)
    for (const key of changes.removed) delete record[String(key)]
  }
}

export function applyDelta(delta: StateDelta) {
  for (const [key, value] of Object.entries(delta.fields)) shared[key] = mergeValue(shared[key], value)
  for (const [field, changes] of Object.entries(delta.entries)) applyEntries(field, changes)
  for (const [index, value] of delta.terrain) sharedState.setTerrainIndex(index, value)
  for (const [index, value] of delta.wood) sharedState.setWoodIndex(index, value)
  for (const [id, fields] of delta.players) {
    if (id === LOCAL_PEER_ID) {
      assignFields(getLocalPlayer() as unknown as Obj, fields, PRESENCE_OWNED_FIELDS)
      continue
    }
    const p = getPlayer(id) ?? addPeer(id)
    assignFields(p as unknown as Obj, fields, PLAYER_SENT_SKIP)
  }
  for (const id of delta.departed) removePeer(id)
  sharedState.depotPayouts.push(...delta.depotPayouts)
}

export function applyWelcome(snapshot: StateDelta) {
  state.resetAll()
  applyDelta(snapshot)
  const own = snapshot.players.find(([id]) => id === LOCAL_PEER_ID)
  if (own) assignFields(getLocalPlayer() as unknown as Obj, own[1], PLAYER_SENT_SKIP)
  sharedState.takeTileChanges()
}

function round(n: number): number {
  return Math.round(n * NET_TRANSFORM_PRECISION) / NET_TRANSFORM_PRECISION
}

function transformsOf(collection: string): TransformTuple[] {
  const list: TransformTuple[] = []
  if (collection === PLAYERS_COLLECTION) {
    for (const [id, p] of getPlayers()) {
      const x = p.interior ? p.interior.x : p.playerX
      const y = p.interior ? p.interior.y : p.playerY
      list.push([id, round(x), round(y), round(p.vx), round(p.vy), p.interior?.key ?? null])
    }
    return list
  }
  const container = shared[collection] as Map<Key, Obj>
  for (const [id, e] of container) {
    list.push([id, round(e.x as number), round(e.y as number), round((e.vx as number | undefined) ?? 0), round((e.vy as number | undefined) ?? 0)])
  }
  return list
}

export function buildTransformMessages(tick: number): HostMessage[] {
  const messages: HostMessage[] = []
  for (const collection of [...TRANSFORM_COLLECTIONS, PLAYERS_COLLECTION]) {
    let chunk: TransformTuple[] = []
    let size = 0
    for (const tuple of transformsOf(collection)) {
      const tupleSize = encodeValue(tuple).length + 1
      if (chunk.length > 0 && size + tupleSize > FAST_MAX_CHARS - 256) {
        messages.push({ t: 'transforms', tick, collection, list: chunk })
        chunk = []
        size = 0
      }
      chunk.push(tuple)
      size += tupleSize
    }
    if (chunk.length > 0) messages.push({ t: 'transforms', tick, collection, list: chunk })
  }
  return messages
}

export function applyTransforms(collection: string, list: TransformTuple[]) {
  if (collection === PLAYERS_COLLECTION) {
    for (const [id, x, y, vx, vy, space = null] of list) {
      const peerId = String(id)
      if (peerId === LOCAL_PEER_ID) continue
      const p = getPlayer(peerId)
      if (!p) continue
      if (space === null) {
        p.playerX = x
        p.playerY = y
      } else if (p.interior?.key === space) {
        p.interior.x = x
        p.interior.y = y
      }
      p.vx = vx
      p.vy = vy
      playerMotion.record(peerId, space, x, y)
    }
    return
  }
  const container = shared[collection]
  if (!(container instanceof Map)) return
  const localMount = getLocalPlayer().mounted
  for (const [id, x, y, vx, vy] of list) {
    if (collection === 'honses' && id === localMount) continue
    const e = container.get(id) as Obj | undefined
    if (!e) continue
    e.x = x
    e.y = y
    if ('vx' in e) e.vx = vx
    if ('vy' in e) e.vy = vy
    entityMotion.record(entityKey(collection, id), null, x, y)
  }
}

function entityKey(collection: string, id: Key): string {
  return `${collection}:${id}`
}

export function interpolateEntities() {
  const localMount = getLocalPlayer().mounted
  const alive = new Set<string>()
  for (const collection of TRANSFORM_COLLECTIONS) {
    const container = shared[collection] as Map<Key, Obj>
    for (const [id, e] of container) {
      if (collection === 'honses' && id === localMount) continue
      if (e.despawned === true) continue
      const key = entityKey(collection, id)
      alive.add(key)
      const pos = entityMotion.sample(key, null, e.x as number, e.y as number)
      e.x = pos.x
      e.y = pos.y
    }
  }
  entityMotion.prune(alive)
}

export function localPresence(): PresenceState {
  const p = getLocalPlayer()
  const mounted = p.mounted !== null ? state.honses.get(p.mounted) : undefined
  return {
    playerX: p.playerX,
    playerY: p.playerY,
    vx: p.vx,
    vy: p.vy,
    moveDirX: p.moveDirX,
    moveDirY: p.moveDirY,
    playerInWorld: p.playerInWorld,
    interior: p.interior ? { ...p.interior } : null,
    mount: mounted ? [mounted.id, mounted.x, mounted.y, mounted.vx, mounted.vy] : null,
    mountFacingRight: mounted ? mounted.facingRight : null,
    selectedInventorySlot: p.selectedInventorySlot,
  }
}

export function applyPresence(peerId: PeerId, p: PlayerState, presence: PresenceState) {
  p.playerX = presence.playerX
  p.playerY = presence.playerY
  p.vx = presence.vx
  p.vy = presence.vy
  p.moveDirX = presence.moveDirX
  p.moveDirY = presence.moveDirY
  p.playerInWorld = presence.playerInWorld
  p.interior = presence.interior
  p.selectedInventorySlot = presence.selectedInventorySlot
  const room = presence.interior
  playerMotion.record(peerId, room?.key ?? null, room ? room.x : presence.playerX, room ? room.y : presence.playerY)
  if (!presence.mount) return
  const [id, x, y, vx, vy] = presence.mount
  if (p.mounted !== id) return
  const h = state.honses.get(id as number)
  if (!h) return
  entityMotion.record(entityKey('honses', id), null, x, y)
  h.vx = vx
  h.vy = vy
  if (presence.mountFacingRight !== null) h.facingRight = presence.mountFacingRight
}

export function interpolateRemoteMounts() {
  const alive = new Set<string>()
  for (const [peerId, p] of getPlayers()) {
    if (peerId === LOCAL_PEER_ID || p.mounted === null) continue
    const h = state.honses.get(p.mounted)
    if (!h) continue
    const key = entityKey('honses', p.mounted)
    alive.add(key)
    const pos = entityMotion.sample(key, null, h.x, h.y)
    h.x = pos.x
    h.y = pos.y
  }
  entityMotion.prune(alive)
}

export function takePeerEvents(p: PlayerState): PeerEvents | null {
  if (p.itemPickups.length === 0 && p.coinPickups.length === 0 && p.dialogueStarts.length === 0) return null
  return {
    itemPickups: p.itemPickups.splice(0),
    coinPickups: p.coinPickups.splice(0),
    dialogueStarts: p.dialogueStarts.splice(0),
  }
}

export function applyPeerEvents(events: PeerEvents) {
  const p = getLocalPlayer()
  p.itemPickups.push(...events.itemPickups)
  p.coinPickups.push(...events.coinPickups)
  p.dialogueStarts.push(...events.dialogueStarts)
}
