import Phaser from 'phaser'
import { getPlayers, LOCAL_PEER_ID, playerTexture, type PeerId, type PlayerState } from '../game/playerState'
import { playerMotion, type Space } from '../game/net/remoteMotion'
import { outlineIcon } from '../ui/iconOutline'
import { KeyedViews } from './keyedViews'

export interface RemoteShadowStyle {
  texture: string
  scale: number
  dx: number
  dy: number
  depthDY: number
  alpha: number
}

export interface RemotePlayerStyle {
  scale: number
  depthDY: number
  outlineColor?: number
  shadow?: RemoteShadowStyle
}

interface RemotePlayerView {
  body: Phaser.GameObjects.Sprite
  shadow: Phaser.GameObjects.Sprite | null
}

type Entry = [PeerId, PlayerState]

export class RemotePlayerViews {
  private readonly scene: Phaser.Scene
  private readonly space: Space
  private readonly style: RemotePlayerStyle
  private readonly views: KeyedViews<Entry, RemotePlayerView>

  constructor(scene: Phaser.Scene, space: Space, style: RemotePlayerStyle) {
    this.scene = scene
    this.space = space
    this.style = style
    this.views = new KeyedViews<Entry, RemotePlayerView>(
      ([peerId]) => peerId,
      (entry) => {
        const view = this.create(entry[1])
        this.place(view, entry)
        return view
      },
      (view) => {
        view.body.destroy()
        view.shadow?.destroy()
      },
      (view, entry) => this.place(view, entry),
    )
  }

  sync() {
    const players = getPlayers()
    playerMotion.prune(new Set(players.keys()))
    const shown: Entry[] = []
    for (const entry of players) {
      if (entry[0] !== LOCAL_PEER_ID && this.inSpace(entry[1])) shown.push(entry)
    }
    this.views.sync(shown)
  }

  destroy() {
    this.views.sync([])
  }

  private inSpace(p: PlayerState): boolean {
    if (this.space === null) return p.playerInWorld && !p.interior
    return p.interior?.key === this.space
  }

  private create(p: PlayerState): RemotePlayerView {
    const body = this.scene.add.sprite(0, 0, playerTexture(p)).setScale(this.style.scale)
    if (this.style.outlineColor !== undefined) outlineIcon(body, this.style.outlineColor)
    const s = this.style.shadow
    const shadow = s ? this.scene.add.sprite(0, 0, s.texture).setScale(s.scale).setAlpha(s.alpha) : null
    return { body, shadow }
  }

  private place(view: RemotePlayerView, [peerId, p]: Entry) {
    const fallbackX = p.interior ? p.interior.x : p.playerX
    const fallbackY = p.interior ? p.interior.y : p.playerY
    const pos = playerMotion.sample(peerId, this.space, fallbackX, fallbackY)
    const texture = playerTexture(p)
    if (view.body.texture.key !== texture) view.body.setTexture(texture)
    view.body.setPosition(pos.x, pos.y).setDepth(pos.y + this.style.depthDY)
    const s = this.style.shadow
    if (view.shadow && s) view.shadow.setPosition(pos.x + s.dx, pos.y + s.dy).setDepth(pos.y + s.depthDY)
  }
}
