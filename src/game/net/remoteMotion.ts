import { NET_INTERP_DELAY_MS, NET_SNAP_DISTANCE } from './netConfig'

export type Space = string | null

interface Sample {
  at: number
  x: number
  y: number
}

interface Track {
  space: Space
  samples: Sample[]
}

export class MotionTracks {
  private readonly tracks: Map<string, Track> = new Map()

  record(key: string, space: Space, x: number, y: number) {
    const now = performance.now()
    let track = this.tracks.get(key)
    const last = track?.samples[track.samples.length - 1]
    if (!track || track.space !== space || (last && Math.hypot(x - last.x, y - last.y) > NET_SNAP_DISTANCE)) {
      track = { space, samples: [] }
      this.tracks.set(key, track)
    }
    const samples = track.samples
    samples.push({ at: now, x, y })
    const renderAt = now - NET_INTERP_DELAY_MS
    while (samples.length > 2 && samples[1].at <= renderAt) samples.shift()
  }

  sample(key: string, space: Space, fallbackX: number, fallbackY: number): { x: number; y: number } {
    const track = this.tracks.get(key)
    if (!track || track.space !== space || track.samples.length === 0) return { x: fallbackX, y: fallbackY }
    const samples = track.samples
    const renderAt = performance.now() - NET_INTERP_DELAY_MS
    if (renderAt <= samples[0].at) return { x: samples[0].x, y: samples[0].y }
    for (let i = 1; i < samples.length; i++) {
      const b = samples[i]
      if (b.at < renderAt) continue
      const a = samples[i - 1]
      const f = (renderAt - a.at) / (b.at - a.at)
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }
    }
    const last = samples[samples.length - 1]
    return { x: last.x, y: last.y }
  }

  prune(alive: ReadonlySet<string>) {
    for (const key of this.tracks.keys()) if (!alive.has(key)) this.tracks.delete(key)
  }
}

export const playerMotion = new MotionTracks()
export const entityMotion = new MotionTracks()
