import Phaser from 'phaser'
import { COLORS } from '../colors'
import { cellUnit, layeredNoise } from '../world/gen'

export const DITHER_SCENE_KEY = 'DitherTransition'
const DITHER_TEXTURE_KEY = 'ditherTransition'

export interface DitherConfig {
  dotSize: number
  bayerOrder: number
  band: number
  jitter: number
  edgeNoise: number
  edgeNoiseCell: number
  levels: number
  coverMs: number
  revealMs: number
  menuMs: number
  seed: number
  color: number
}

export const DITHER_CONFIG: DitherConfig = {
  dotSize: 4,
  bayerOrder: 3,
  band: 0.7,
  jitter: 0.3,
  edgeNoise: 0.2,
  edgeNoiseCell: 24,
  levels: 32,
  coverMs: 500,
  revealMs: 500,
  menuMs: 220,
  seed: 9431,
  color: COLORS.uiBarBg,
}

function bayerValue(x: number, y: number, order: number): number {
  const size = 1 << order
  let value = 0
  let weight = 1
  for (let bit = order - 1; bit >= 0; bit--) {
    const xb = (x >> bit) & 1
    const yb = (y >> bit) & 1
    value += (2 * (xb ^ yb) + yb) * weight
    weight *= 4
  }
  return (value + 0.5) / (size * size)
}

export class DitherTransition extends Phaser.Scene {
  private canvasTexture!: Phaser.Textures.CanvasTexture
  private image!: Phaser.GameObjects.Image
  private pixels!: ImageData
  private thresholds = new Float32Array(0)
  private progress = 0
  private target = 0
  private drawnLevel = -1
  private playIndex = 0
  private onArrive: (() => void) | null = null

  private masks: { camera: Phaser.Cameras.Scene2D.Camera; filter: Phaser.Filters.Mask }[] = []

  constructor() {
    super({ key: DITHER_SCENE_KEY, active: true })
  }

  create() {
    this.scale.on(Phaser.Scale.Events.RESIZE, this.rebuild, this)
    this.game.events.on(Phaser.Core.Events.STEP, this.step, this)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.rebuild, this)
      this.game.events.off(Phaser.Core.Events.STEP, this.step, this)
    })
    this.holdCovered()
  }

  isBusy(): boolean {
    return this.progress > 0 || this.target !== this.progress
  }

  cover(onCovered: () => void) {
    this.begin()
    this.animateTo(1, onCovered)
  }

  reveal(onRevealed: (() => void) | null = null) {
    this.animateTo(0, onRevealed)
  }

  pulse(peak: number, onPeak: () => void) {
    this.begin()
    this.animateTo(peak, () => {
      onPeak()
      this.reveal()
    })
  }

  maskIn(camera: Phaser.Cameras.Scene2D.Camera, onShown: (() => void) | null = null, hideCamera?: Phaser.Cameras.Scene2D.Camera) {
    this.begin()
    this.attachMask(camera, false)
    if (hideCamera) this.attachMask(hideCamera, true)
    this.animateTo(1, () => {
      this.detachMask()
      this.settle()
      onShown?.()
    })
  }

  maskOut(camera: Phaser.Cameras.Scene2D.Camera, onHidden: () => void, showCamera?: Phaser.Cameras.Scene2D.Camera) {
    this.begin()
    this.progress = 1
    this.attachMask(camera, false)
    if (showCamera) this.attachMask(showCamera, true)
    this.draw()
    this.animateTo(0, () => {
      this.detachMask()
      onHidden()
    })
  }

  private holdCovered() {
    this.begin()
    this.scene.bringToTop()
    this.progress = 1
    this.target = 1
    this.draw()
  }



  applyConfig() {
    this.rebuild()
  }

  private step(_time: number, delta: number) {

    if (this.progress === this.target) return
    const rising = this.target > this.progress
    const duration = this.masks.length > 0
      ? DITHER_CONFIG.menuMs
      : rising ? DITHER_CONFIG.coverMs : DITHER_CONFIG.revealMs
    const advance = delta / duration
    this.progress = rising
      ? Math.min(this.target, this.progress + advance)
      : Math.max(this.target, this.progress - advance)
    this.draw()
    if (this.progress === this.target) this.arrive()
  }

  private begin() {
    this.playIndex++
    this.rebuild()
  }

  private settle() {
    this.progress = 0
    this.target = 0
    this.draw()
  }

  private animateTo(target: number, onArrive: (() => void) | null) {
    this.scene.bringToTop()
    this.target = target
    this.onArrive = onArrive
    if (this.progress === this.target) this.arrive()
  }

  private attachMask(camera: Phaser.Cameras.Scene2D.Camera, invert: boolean) {
    this.masks.push({ camera, filter: camera.filters.external.addMask(DITHER_TEXTURE_KEY, invert) })
  }

  private detachMask() {
    for (const m of this.masks) m.camera.filters.external.remove(m.filter)
    this.masks.length = 0
  }



  private arrive() {
    const done = this.onArrive
    this.onArrive = null
    done?.()
  }

  private rebuild() {
    const { dotSize, bayerOrder, band, jitter, edgeNoise, edgeNoiseCell, color } = DITHER_CONFIG
    const seed = DITHER_CONFIG.seed + this.playIndex
    const w = Math.ceil(this.scale.width / dotSize)
    const h = Math.ceil(this.scale.height / dotSize)

    if (!this.canvasTexture) {
      this.canvasTexture = this.textures.createCanvas(DITHER_TEXTURE_KEY, w, h)!
      this.image = this.add.image(0, 0, DITHER_TEXTURE_KEY).setOrigin(0, 0)
    } else {
      this.canvasTexture.setSize(w, h)
      this.image.setTexture(DITHER_TEXTURE_KEY)
      for (const m of this.masks) m.filter.setTexture(DITHER_TEXTURE_KEY)
    }
    this.image.setScale(dotSize)

    const bayerMask = (1 << bayerOrder) - 1
    this.thresholds = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      const ey = (y + 0.5) / h
      for (let x = 0; x < w; x++) {
        const ex = (x + 0.5) / w
        const warp = (layeredNoise(seed, x, y, edgeNoiseCell) - 0.5) * edgeNoise
        const edge = Phaser.Math.Clamp(Math.min(ex, 1 - ex, ey, 1 - ey) * 2 + warp, 0, 1)
        const bayer = bayerValue(x & bayerMask, y & bayerMask, bayerOrder)
        const pattern = bayer * (1 - jitter) + cellUnit(seed, x, y) * jitter
        this.thresholds[y * w + x] = edge * (1 - band) + pattern * band
      }
    }

    this.pixels = this.canvasTexture.context.createImageData(w, h)
    const data = this.pixels.data
    const r = (color >> 16) & 0xff
    const g = (color >> 8) & 0xff
    const b = color & 0xff
    for (let i = 0; i < data.length; i += 4) {
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
    }

    this.drawnLevel = -1
    this.draw()
  }

  private draw() {
    const level = Math.round(this.progress * DITHER_CONFIG.levels)
    this.image.setVisible(level > 0 && this.masks.length === 0)
    if (level === this.drawnLevel) return
    this.drawnLevel = level
    const cutoff = level / DITHER_CONFIG.levels
    const data = this.pixels.data
    for (let i = 0; i < this.thresholds.length; i++) {
      data[i * 4 + 3] = this.thresholds[i] < cutoff ? 255 : 0
    }
    this.canvasTexture.context.putImageData(this.pixels, 0, 0)
    this.canvasTexture.refresh()
  }
}
