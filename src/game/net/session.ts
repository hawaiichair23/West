import { applyIntent, type Intent } from '../intents'
import { addPeer, freeColorIndex, getLocalPlayer, getPlayer, getPlayers, HOST_COLOR_INDEX, LOCAL_PEER_ID, removePeer, type PeerId } from '../playerState'
import { sharedState, worldSpawn, type EntityId } from '../sharedState'
import { decodeValue, encodeValue } from '../codec'
import { MAX_PLAYERS, NET_PING_INTERVAL_MS, NET_SYNC_HZ, NET_TRANSFORM_HZ } from './netConfig'
import type { Channel, ClientMessage, HostMessage, RejectReason } from './protocol'
import type { Transport, TransportHandlers } from './transport'
import {
  applyDelta,
  applyPeerEvents,
  applyPresence,
  applyTransforms,
  applyWelcome,
  buildTransformMessages,
  computeDelta,
  deltaIsEmpty,
  emptyBaseline,
  interpolateEntities,
  interpolateRemoteMounts,
  localPresence,
  takePeerEvents,
  type Baseline,
} from './replication'

export type Role = 'offline' | 'host' | 'client'
export type TransportFactory = (handlers: TransportHandlers) => Transport

export interface HostOptions {
  password: string | null
  onPlayersChanged(count: number): void
}

export interface ClientCallbacks {
  onWelcome(): void
  onReject(reason: RejectReason): void
  onClosed(): void
}

interface HostSession {
  kind: 'host'
  transport: Transport
  options: HostOptions
  ready: Set<PeerId>
  baseline: Baseline
  tick: number
  syncElapsed: number
  transformElapsed: number
  pingElapsed: number
  pingSeq: number
  pingSent: Map<PeerId, { id: number; at: number }>
  pendingPayouts: EntityId[]
}

interface ClientSession {
  kind: 'client'
  transport: Transport
  hostId: PeerId
  welcomed: boolean
  presenceElapsed: number
  transformTicks: Map<string, number>
  callbacks: ClientCallbacks
}

const SYNC_INTERVAL_MS = 1000 / NET_SYNC_HZ
const TRANSFORM_INTERVAL_MS = 1000 / NET_TRANSFORM_HZ

let session: HostSession | ClientSession | null = null

function send(transport: Transport, peerId: PeerId, channel: Channel, msg: HostMessage | ClientMessage) {
  transport.send(peerId, channel, encodeValue(msg))
}

export function currentRole(): Role {
  return session === null ? 'offline' : session.kind
}

export function hostPeerId(): PeerId | null {
  if (session === null) return null
  return session.kind === 'host' ? LOCAL_PEER_ID : session.hostId
}

export function isSimulating(): boolean {
  return session?.kind !== 'client'
}

export function sendIntent(intent: Intent): boolean {
  if (session?.kind !== 'client' || !session.welcomed) return false
  send(session.transport, session.hostId, 'reliable', { t: 'intent', intent })
  return true
}

export function startHosting(createTransport: TransportFactory, options: HostOptions) {
  endSession()
  getLocalPlayer().colorIndex = HOST_COLOR_INDEX
  const host: HostSession = {
    kind: 'host',
    transport: createTransport({
      onMessage: (from, _channel, raw) => hostReceive(host, from, raw),
      onPeerOpen: () => {},
      onPeerClose: (peerId) => hostPeerClosed(host, peerId),
    }),
    options,
    ready: new Set(),
    baseline: emptyBaseline(),
    tick: 0,
    syncElapsed: 0,
    transformElapsed: 0,
    pingElapsed: 0,
    pingSeq: 0,
    pingSent: new Map(),
    pendingPayouts: [],
  }
  session = host
}

export function joinHost(createTransport: TransportFactory, hostId: PeerId, password: string | null, name: string, callbacks: ClientCallbacks) {
  endSession()
  const client: ClientSession = {
    kind: 'client',
    transport: createTransport({
      onMessage: (from, _channel, raw) => { if (from === hostId) clientReceive(client, raw) },
      onPeerOpen: (peerId) => {
        if (peerId === hostId) send(client.transport, hostId, 'reliable', { t: 'hello', playerId: LOCAL_PEER_ID, name, password })
      },
      onPeerClose: (peerId) => { if (peerId === hostId) clientClosed(client) },
    }),
    hostId,
    welcomed: false,
    presenceElapsed: 0,
    transformTicks: new Map(),
    callbacks,
  }
  session = client
  client.transport.connect(hostId)
}

export function endSession() {
  const ending = session
  session = null
  ending?.transport.close()
}

export function tickSession(dt: number) {
  if (session?.kind === 'host') hostTick(session, dt)
  else if (session?.kind === 'client') clientTick(session, dt)
}

function rejectReason(host: HostSession, from: PeerId, hello: Extract<ClientMessage, { t: 'hello' }>): RejectReason | null {
  if (hello.playerId !== from || getPlayer(from)) return 'duplicate'
  const required = host.options.password
  if (required !== null && (required === '' || hello.password !== required)) return 'wrong-password'
  if (getPlayers().size >= MAX_PLAYERS) return 'full'
  return null
}

function hostAccept(host: HostSession, from: PeerId, hello: Extract<ClientMessage, { t: 'hello' }>) {
  const reason = rejectReason(host, from, hello)
  if (reason) {
    send(host.transport, from, 'reliable', { t: 'reject', reason })
    return
  }
  const p = addPeer(from)
  p.name = hello.name
  p.colorIndex = freeColorIndex(from)
  p.pingMs = 0
  if (!p.respawnX && !p.respawnY) {
    const spawn = worldSpawn()
    p.respawnX = spawn.x
    p.respawnY = spawn.y
    p.playerX = spawn.x
    p.playerY = spawn.y
  }
  if (p.health === 0) {
    p.health = p.maxHealth
    p.playerX = p.respawnX
    p.playerY = p.respawnY
  }
  p.playerInWorld = true
  p.interior = null
  const mount = p.mounted
  if (mount !== null && (!sharedState.honses.has(mount) || [...getPlayers()].some(([id, other]) => id !== from && other.mounted === mount))) p.mounted = null
  hostSync(host, true)
  send(host.transport, from, 'reliable', { t: 'welcome', snapshot: computeDelta(emptyBaseline(), false) })
  host.ready.add(from)
  host.options.onPlayersChanged(getPlayers().size)
}

function hostReceive(host: HostSession, from: PeerId, raw: string) {
  const msg = decodeValue<ClientMessage>(raw)
  if (msg.t === 'hello') {
    hostAccept(host, from, msg)
    return
  }
  if (!host.ready.has(from)) return
  if (msg.t === 'intent') {
    applyIntent(from, msg.intent)
    return
  }
  if (msg.t === 'pong') {
    hostPong(host, from, msg.id)
    return
  }
  const p = getPlayer(from)
  if (p) applyPresence(from, p, msg.presence)
}

function hostPing(host: HostSession) {
  for (const peerId of host.ready) {
    const id = ++host.pingSeq
    host.pingSent.set(peerId, { id, at: performance.now() })
    send(host.transport, peerId, 'fast', { t: 'ping', id })
  }
}

function hostPong(host: HostSession, from: PeerId, id: number) {
  const sent = host.pingSent.get(from)
  if (!sent || sent.id !== id) return
  host.pingSent.delete(from)
  const p = getPlayer(from)
  if (p) p.pingMs = Math.round(performance.now() - sent.at)
}

function hostPeerClosed(host: HostSession, peerId: PeerId) {
  host.pingSent.delete(peerId)
  if (!host.ready.delete(peerId)) return
  removePeer(peerId)
  host.options.onPlayersChanged(getPlayers().size)
}

function hostSync(host: HostSession, force: boolean) {
  if (!force && host.ready.size === 0) {
    host.pendingPayouts.length = 0
    return
  }
  const delta = computeDelta(host.baseline, true)
  delta.depotPayouts = host.pendingPayouts.splice(0)
  if (!deltaIsEmpty(delta)) {
    const msg: HostMessage = { t: 'delta', tick: host.tick, delta }
    for (const peerId of host.ready) send(host.transport, peerId, 'reliable', msg)
  }
  for (const peerId of host.ready) {
    const p = getPlayer(peerId)
    const events = p ? takePeerEvents(p) : null
    if (events) send(host.transport, peerId, 'reliable', { t: 'events', events })
  }
}

function hostTick(host: HostSession, dt: number) {
  host.tick++
  interpolateRemoteMounts()
  host.pendingPayouts.push(...sharedState.depotPayouts)
  host.syncElapsed += dt
  if (host.syncElapsed >= SYNC_INTERVAL_MS) {
    host.syncElapsed -= SYNC_INTERVAL_MS * Math.floor(host.syncElapsed / SYNC_INTERVAL_MS)
    hostSync(host, false)
  }
  host.pingElapsed += dt
  if (host.pingElapsed >= NET_PING_INTERVAL_MS) {
    host.pingElapsed -= NET_PING_INTERVAL_MS * Math.floor(host.pingElapsed / NET_PING_INTERVAL_MS)
    hostPing(host)
  }
  host.transformElapsed += dt
  if (host.transformElapsed < TRANSFORM_INTERVAL_MS) return
  host.transformElapsed -= TRANSFORM_INTERVAL_MS * Math.floor(host.transformElapsed / TRANSFORM_INTERVAL_MS)
  if (host.ready.size === 0) return
  for (const msg of buildTransformMessages(host.tick)) {
    for (const peerId of host.ready) send(host.transport, peerId, 'fast', msg)
  }
}

function clientReceive(client: ClientSession, raw: string) {
  const msg = decodeValue<HostMessage>(raw)
  switch (msg.t) {
    case 'welcome':
      applyWelcome(msg.snapshot)
      client.welcomed = true
      client.callbacks.onWelcome()
      return
    case 'reject':
      client.callbacks.onReject(msg.reason)
      endSession()
      return
    case 'delta':
      if (client.welcomed) applyDelta(msg.delta)
      return
    case 'transforms': {
      if (!client.welcomed) return
      const last = client.transformTicks.get(msg.collection) ?? -1
      if (msg.tick < last) return
      client.transformTicks.set(msg.collection, msg.tick)
      applyTransforms(msg.collection, msg.list)
      return
    }
    case 'events':
      if (client.welcomed) applyPeerEvents(msg.events)
      return
    case 'ping':
      send(client.transport, client.hostId, 'fast', { t: 'pong', id: msg.id })
      return
  }
}

function clientClosed(client: ClientSession) {
  if (session !== client) return
  session = null
  client.callbacks.onClosed()
}

function clientTick(client: ClientSession, dt: number) {
  if (!client.welcomed) return
  interpolateEntities()
  client.presenceElapsed += dt
  if (client.presenceElapsed < TRANSFORM_INTERVAL_MS) return
  client.presenceElapsed -= TRANSFORM_INTERVAL_MS * Math.floor(client.presenceElapsed / TRANSFORM_INTERVAL_MS)
  send(client.transport, client.hostId, 'fast', { t: 'presence', presence: localPresence() })
}
