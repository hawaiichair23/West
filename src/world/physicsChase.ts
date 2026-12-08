import Phaser from 'phaser'

export function chaseVelocity(scene: Phaser.Scene, body: MatterJS.BodyType, targetX: number, targetY: number, dt: number): void {
  const stepMs: number = (scene.matter.world as unknown as { runner: { delta: number } }).runner.delta
  const perStep = Math.min(1, stepMs / dt)
  scene.matter.body.setVelocity(body, { x: (targetX - body.position.x) * perStep, y: (targetY - body.position.y) * perStep })
}
