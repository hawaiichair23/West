import { DurableObject } from 'cloudflare:workers'

interface Env {
  ROOMS: DurableObjectNamespace<Room>
  DIRECTORY: DurableObjectNamespace<Directory>
  TURN_KEY_ID: string
  TURN_KEY_API_TOKEN: string
  LISTING_TTL_MS: string
  ICE_TTL_SECONDS: string
}

interface RoomInfo {
  name: string
  hostName: string
  players: number
  maxPlayers: number
  locked: boolean
}

interface Listing extends RoomInfo {
  roomId: string
  hostId: string
}

interface StoredListing extends Listing {
  updatedAt: number
}

interface IceServer {
  urls: string | string[]
  username?: string
  credential?: string
}

interface SocketTag {
  roomId: string
  peer: string
  role: 'host' | 'client'
}

const DIRECTORY_NAME = 'directory'
const LISTING_PREFIX = 'room:'
const MAX_TEXT = 48
const MAX_PLAYERS_CAP = 16
const ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/
const ROOM_PATH = /^\/room\/([A-Za-z0-9-]{1,64})$/
const TURN_API = 'https://rtc.live.cloudflare.com/v1/turn/keys'
const ICE_URL_PATTERN = /^(stuns?|turns?):[^:?]+:(\d+)(?:\?transport=(udp|tcp))?$/
const ICE_URLS_KEPT: { scheme: string; port: string; transport: string | null }[] = [
  { scheme: 'stun', port: '3478', transport: null },
  { scheme: 'turn', port: '3478', transport: 'udp' },
  { scheme: 'turns', port: '443', transport: 'tcp' },
]
const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

function directory(env: Env): DurableObjectStub<Directory> {
  return env.DIRECTORY.get(env.DIRECTORY.idFromName(DIRECTORY_NAME))
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, MAX_TEXT) : ''
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(MAX_PLAYERS_CAP, Math.floor(value))) : 0
}

async function iceServers(env: Env): Promise<Response> {
  const res = await fetch(`${TURN_API}/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: Number(env.ICE_TTL_SECONDS) }),
  })
  if (!res.ok) return json({ error: 'turn-unavailable' }, 502)
  const body = await res.json<{ iceServers: IceServer[] }>()
  const iceServers = body.iceServers
    .map(server => ({ ...server, urls: (Array.isArray(server.urls) ? server.urls : [server.urls]).filter(keepIceUrl) }))
    .filter(server => server.urls.length > 0)
  return json({ iceServers })
}

function keepIceUrl(url: string): boolean {
  const match = ICE_URL_PATTERN.exec(url)
  if (!match) return false
  const [, scheme, port, transport = null] = match
  return ICE_URLS_KEPT.some(k => k.scheme === scheme && k.port === port && k.transport === transport)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS })
    const url = new URL(request.url)
    if (url.pathname === '/rooms') return json({ rooms: await directory(env).list() })
    if (url.pathname === '/ice') return iceServers(env)
    const match = url.pathname.match(ROOM_PATH)
    if (match && request.headers.get('Upgrade') === 'websocket') {
      return env.ROOMS.get(env.ROOMS.idFromName(match[1])).fetch(request)
    }
    return json({ error: 'not-found' }, 404)
  },
}

export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const match = url.pathname.match(ROOM_PATH)
    const peer = url.searchParams.get('peer') ?? ''
    const role = url.searchParams.get('role')
    if (!match || !ID_PATTERN.test(peer) || (role !== 'host' && role !== 'client')) return json({ error: 'bad-request' }, 400)
    const hosts = this.ctx.getWebSockets('host')
    if (role === 'host' && hosts.length > 0) return json({ error: 'room-taken' }, 409)
    if (role === 'client' && hosts.length === 0) return json({ error: 'no-host' }, 404)
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    this.ctx.acceptWebSocket(server, [role, `peer:${peer}`])
    const tag: SocketTag = { roomId: match[1], peer, role }
    server.serializeAttachment(tag)
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const tag = ws.deserializeAttachment() as SocketTag
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw))
    } catch {
      return
    }
    if (msg.t === 'signal' && typeof msg.to === 'string') {
      if (tag.role === 'client' && !this.isHost(msg.to)) return
      const out = JSON.stringify({ t: 'signal', from: tag.peer, payload: msg.payload })
      for (const target of this.ctx.getWebSockets(`peer:${msg.to}`)) target.send(out)
      return
    }
    if (msg.t === 'listing' && tag.role === 'host') {
      await directory(this.env).upsert({
        roomId: tag.roomId,
        hostId: tag.peer,
        name: text(msg.name),
        hostName: text(msg.hostName),
        players: count(msg.players),
        maxPlayers: count(msg.maxPlayers),
        locked: msg.locked === true,
      })
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    await this.release(ws)
    ws.close(code, reason)
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.release(ws)
  }

  private isHost(peer: string): boolean {
    return this.ctx.getWebSockets(`peer:${peer}`).some(s => (s.deserializeAttachment() as SocketTag).role === 'host')
  }

  private async release(ws: WebSocket) {
    const tag = ws.deserializeAttachment() as SocketTag
    if (tag.role !== 'host') return
    await directory(this.env).remove(tag.roomId)
    for (const client of this.ctx.getWebSockets('client')) client.close(1000, 'host-left')
  }
}

export class Directory extends DurableObject<Env> {
  async upsert(listing: Listing): Promise<void> {
    const stored: StoredListing = { ...listing, updatedAt: Date.now() }
    await this.ctx.storage.put(LISTING_PREFIX + listing.roomId, stored)
  }

  async remove(roomId: string): Promise<void> {
    await this.ctx.storage.delete(LISTING_PREFIX + roomId)
  }

  async list(): Promise<Listing[]> {
    const ttl = Number(this.env.LISTING_TTL_MS)
    const now = Date.now()
    const live: Listing[] = []
    const stale: string[] = []
    for (const [key, stored] of await this.ctx.storage.list<StoredListing>({ prefix: LISTING_PREFIX })) {
      if (now - stored.updatedAt > ttl) {
        stale.push(key)
        continue
      }
      const { updatedAt: _updatedAt, ...listing } = stored
      live.push(listing)
    }
    if (stale.length > 0) await this.ctx.storage.delete(stale)
    return live
  }
}
