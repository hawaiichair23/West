import type { PeerId } from '../playerState'
import type { Channel } from './protocol'
import { FAST_MAX_CHARS, type Signaler, type SignalPayload, type Transport, type TransportHandlers } from './transport'

const RELIABLE_LABEL = 'reliable'
const FAST_LABEL = 'fast'
const WHOLE_PREFIX = 'W'
const CHUNK_PREFIX = 'C'
const CHUNK_CHARS = 8192
const HIGH_WATER_BYTES = 1024 * 1024
const LOW_WATER_BYTES = 256 * 1024

interface InboundChunks {
  parts: string[]
  received: number
}

interface PeerLink {
  pc: RTCPeerConnection
  reliable: RTCDataChannel | null
  fast: RTCDataChannel | null
  pendingIce: RTCIceCandidateInit[]
  outbox: string[]
  inbound: Map<string, InboundChunks>
  nextChunkId: number
  open: boolean
}

export class WebRtcTransport implements Transport {
  readonly selfId: PeerId
  private signaler: Signaler
  private iceServers: RTCIceServer[]
  private handlers: TransportHandlers
  private links: Map<PeerId, PeerLink> = new Map()

  constructor(selfId: PeerId, signaler: Signaler, iceServers: RTCIceServer[], handlers: TransportHandlers) {
    this.selfId = selfId
    this.signaler = signaler
    this.iceServers = iceServers
    this.handlers = handlers
    signaler.onSignal((from, payload) => { void this.handleSignal(from, payload) })
  }

  connect(peerId: PeerId): void {
    void this.offer(peerId)
  }

  send(peerId: PeerId, channel: Channel, data: string): boolean {
    const link = this.links.get(peerId)
    if (!link || !link.open) return false
    if (channel === 'fast') {
      if (data.length > FAST_MAX_CHARS) throw new Error(`fast message of ${data.length} chars exceeds ${FAST_MAX_CHARS}`)
      const fast = link.fast!
      if (fast.bufferedAmount > HIGH_WATER_BYTES) return false
      fast.send(data)
      return true
    }
    link.outbox.push(...this.frame(link, data))
    this.flush(link)
    return true
  }

  broadcast(channel: Channel, data: string): void {
    for (const peerId of this.links.keys()) this.send(peerId, channel, data)
  }

  disconnect(peerId: PeerId): void {
    this.drop(peerId)
  }

  close(): void {
    for (const peerId of [...this.links.keys()]) this.drop(peerId)
    this.signaler.close()
  }

  private async offer(peerId: PeerId) {
    this.drop(peerId)
    const link = this.createLink(peerId)
    this.attachChannel(peerId, link, link.pc.createDataChannel(RELIABLE_LABEL, { ordered: true }))
    this.attachChannel(peerId, link, link.pc.createDataChannel(FAST_LABEL, { ordered: false, maxRetransmits: 0 }))
    try {
      const offer = await link.pc.createOffer()
      await link.pc.setLocalDescription(offer)
      this.signaler.send(peerId, { kind: 'offer', sdp: offer.sdp ?? '' })
    } catch (e) {
      console.error('webrtc offer failed:', e)
      this.drop(peerId)
    }
  }

  private async handleSignal(from: PeerId, payload: SignalPayload) {
    try {
      if (payload.kind === 'offer') {
        this.drop(from)
        const link = this.createLink(from)
        await link.pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp })
        await this.flushIce(link)
        const answer = await link.pc.createAnswer()
        await link.pc.setLocalDescription(answer)
        this.signaler.send(from, { kind: 'answer', sdp: answer.sdp ?? '' })
        return
      }
      const link = this.links.get(from)
      if (!link) return
      if (payload.kind === 'answer') {
        await link.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp })
        await this.flushIce(link)
        return
      }
      if (link.pc.remoteDescription) await link.pc.addIceCandidate(payload.candidate)
      else link.pendingIce.push(payload.candidate)
    } catch (e) {
      console.error('webrtc signal failed:', e)
      this.drop(from)
    }
  }

  private createLink(peerId: PeerId): PeerLink {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers })
    const link: PeerLink = {
      pc,
      reliable: null,
      fast: null,
      pendingIce: [],
      outbox: [],
      inbound: new Map(),
      nextChunkId: 0,
      open: false,
    }
    pc.onicecandidate = (e) => {
      if (e.candidate) this.signaler.send(peerId, { kind: 'ice', candidate: e.candidate.toJSON() })
    }
    pc.ondatachannel = (e) => this.attachChannel(peerId, link, e.channel)
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.drop(peerId)
    }
    this.links.set(peerId, link)
    return link
  }

  private attachChannel(peerId: PeerId, link: PeerLink, ch: RTCDataChannel) {
    let channel: Channel
    if (ch.label === RELIABLE_LABEL) {
      link.reliable = ch
      ch.bufferedAmountLowThreshold = LOW_WATER_BYTES
      ch.onbufferedamountlow = () => this.flush(link)
      channel = 'reliable'
    } else if (ch.label === FAST_LABEL) {
      link.fast = ch
      channel = 'fast'
    } else {
      return
    }
    ch.onopen = () => this.checkOpen(peerId, link)
    ch.onclose = () => this.drop(peerId)
    ch.onmessage = (e) => this.receive(peerId, link, channel, String(e.data))
    if (ch.readyState === 'open') this.checkOpen(peerId, link)
  }

  private checkOpen(peerId: PeerId, link: PeerLink) {
    if (link.open) return
    if (link.reliable?.readyState !== 'open' || link.fast?.readyState !== 'open') return
    link.open = true
    this.flush(link)
    this.handlers.onPeerOpen(peerId)
  }

  private async flushIce(link: PeerLink) {
    const pending = link.pendingIce
    link.pendingIce = []
    for (const candidate of pending) await link.pc.addIceCandidate(candidate)
  }

  private frame(link: PeerLink, data: string): string[] {
    if (data.length <= CHUNK_CHARS) return [WHOLE_PREFIX + data]
    const id = link.nextChunkId++
    const total = Math.ceil(data.length / CHUNK_CHARS)
    const frames: string[] = []
    for (let i = 0; i < total; i++) {
      frames.push(`${CHUNK_PREFIX}${id}:${i}:${total}:${data.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS)}`)
    }
    return frames
  }

  private flush(link: PeerLink) {
    const ch = link.reliable
    if (!ch || ch.readyState !== 'open') return
    while (link.outbox.length > 0 && ch.bufferedAmount <= HIGH_WATER_BYTES) ch.send(link.outbox.shift()!)
  }

  private receive(peerId: PeerId, link: PeerLink, channel: Channel, raw: string) {
    if (channel === 'fast') {
      this.handlers.onMessage(peerId, channel, raw)
      return
    }
    if (raw.startsWith(WHOLE_PREFIX)) {
      this.handlers.onMessage(peerId, channel, raw.slice(WHOLE_PREFIX.length))
      return
    }
    if (!raw.startsWith(CHUNK_PREFIX)) return
    const first = raw.indexOf(':')
    const second = raw.indexOf(':', first + 1)
    const third = raw.indexOf(':', second + 1)
    const id = raw.slice(CHUNK_PREFIX.length, first)
    const index = Number(raw.slice(first + 1, second))
    const total = Number(raw.slice(second + 1, third))
    let chunks = link.inbound.get(id)
    if (!chunks) {
      chunks = { parts: new Array<string>(total), received: 0 }
      link.inbound.set(id, chunks)
    }
    chunks.parts[index] = raw.slice(third + 1)
    chunks.received++
    if (chunks.received < total) return
    link.inbound.delete(id)
    this.handlers.onMessage(peerId, channel, chunks.parts.join(''))
  }

  private drop(peerId: PeerId) {
    const link = this.links.get(peerId)
    if (!link) return
    this.links.delete(peerId)
    for (const ch of [link.reliable, link.fast]) {
      if (!ch) continue
      ch.onopen = null
      ch.onclose = null
      ch.onmessage = null
      ch.onbufferedamountlow = null
      ch.close()
    }
    link.pc.onicecandidate = null
    link.pc.ondatachannel = null
    link.pc.onconnectionstatechange = null
    link.pc.close()
    this.handlers.onPeerClose(peerId)
  }
}
