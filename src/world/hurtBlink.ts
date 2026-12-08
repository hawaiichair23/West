import Phaser from 'phaser'
import type { PeerId } from '../game/playerState'

const HURT_BLINK_DELAY = 100
const HURT_BLINK_COUNT = 9
const HURT_TEXTURE = 'player_hurt'

const seenHurts = new Map<PeerId, number>()

export function consumeHurt(peerId: PeerId, hurtCount: number): boolean {
  const seen = seenHurts.get(peerId)
  seenHurts.set(peerId, hurtCount)
  return seen !== undefined && seen !== hurtCount
}

export function playHurtBlink(
  scene: Phaser.Scene,
  sprite: Phaser.GameObjects.Sprite,
  restoreTexture: () => string,
  onDone?: () => void,
): Phaser.Time.TimerEvent {
  sprite.setTexture(HURT_TEXTURE)
  sprite.setVisible(false)
  const event = scene.time.addEvent({
    delay: HURT_BLINK_DELAY,
    repeat: HURT_BLINK_COUNT,
    callback: () => {
      if (event.repeatCount === 0) {
        sprite.setVisible(true)
        sprite.setTexture(restoreTexture())
        onDone?.()
      } else {
        sprite.setVisible(!sprite.visible)
      }
    },
  })
  return event
}
