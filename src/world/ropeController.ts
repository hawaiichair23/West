import Phaser from 'phaser'
import { state } from '../game/state'
import { sharedState, type EntityId } from '../game/sharedState'
import { getPlayer, LOCAL_PEER_ID, type PeerId } from '../game/playerState'
import { CONTAINER_PHYSICS, DEFAULT_CONTAINER_PHYSICS } from '../items/types'
import { allTrees } from './trees'
import { localRoll } from '../game/rng'
import { getHonseNeckAnchor } from './honse'
import { getCoyoteNeckAnchor } from './coyote'
import { getBanditNeckAnchor } from './bandit'
import { consumeRope, ropeEndPos, ropesIn, type RopeEnd, type RopeLaunch, type RopeState } from './ropes'
import { isSimulating } from '../game/net/session'

const ROPE_SEGMENTS = 20
const ROPE_SEGMENT_COLLISION_RADIUS = 3
const ROPE_SEGMENT_SPACING = 6

export const CAT_WORLD = 0x0001
export const CAT_HONSE = 0x0002
export const CAT_CRATE = 0x0004
export const CAT_WATER = 0x0008
const ROPE_THROW_SPEED = 60
const ROPE_TRANSITION_THROW_SPEED = 40
const ROPE_THROW_MOUNTED_MULT = 2.3
const ROPE_LIFETIME_MS = 2000
const ROPE_COLOR = 0x8B5A2B
const ROPE_THICKNESS = 3
const ROPE_CATCH_RADIUS = 16
const ROPE_CATCH_RADIUS_HONSE = 28
const TREE_ROPE_ANCHOR_DY = 11
const ROPE_ATTACHED_FRICTION_AIR = 0.1
const MATTER_STEPS_PER_SEC = 60

interface RopePhysics {
    bodies: MatterJS.BodyType[]
    constraints: MatterJS.ConstraintType[]
    graphics: Phaser.GameObjects.Graphics
    cleanupTimer: Phaser.Time.TimerEvent | null
    crateConstraint: MatterJS.ConstraintType | null
    crateConstraintA: MatterJS.ConstraintType | null
}

export class RopeController {
    private scene: Phaser.Scene
    private player: Phaser.GameObjects.Sprite | null
    private physics: Map<EntityId, RopePhysics> = new Map()
    private replicatedLines: Map<EntityId, Phaser.GameObjects.Graphics> = new Map()
    private playerVX = 0
    private playerVY = 0
    private lastPlayerX = 0
    private lastPlayerY = 0
    private hasLastPlayerPos = false

    private ropeColor: number
    private interiorKey: string | undefined
    private space: string | null
    private getCrateBody: (id: EntityId) => MatterJS.BodyType | null

    constructor(scene: Phaser.Scene, player: Phaser.GameObjects.Sprite | null, interiorKey: string | undefined, getCrateBody: (id: EntityId) => MatterJS.BodyType | null, ropeColor: number = ROPE_COLOR) {
        this.scene = scene
        this.player = player
        this.interiorKey = interiorKey
        this.space = interiorKey ?? null
        this.getCrateBody = getCrateBody
        this.ropeColor = ropeColor
    }

    setPlayer(player: Phaser.GameObjects.Sprite | null) {
        this.player = player
        this.hasLastPlayerPos = false
        this.playerVX = 0
        this.playerVY = 0
    }

    private endPos(end: RopeEnd): { x: number; y: number } | null {
        if (end.kind === 'player' && end.peerId === LOCAL_PEER_ID && this.player) return { x: this.player.x, y: this.player.y }
        return ropeEndPos(end)
    }

    private inheritedVelocity(peerId: PeerId): { x: number; y: number } {
        if (peerId === LOCAL_PEER_ID && this.player) return { x: this.playerVX, y: this.playerVY }
        const p = getPlayer(peerId)
        return p ? { x: p.vx / MATTER_STEPS_PER_SEC, y: p.vy / MATTER_STEPS_PER_SEC } : { x: 0, y: 0 }
    }

    private expiryTimer(id: EntityId): Phaser.Time.TimerEvent {
        return this.scene.time.delayedCall(ROPE_LIFETIME_MS, () => {
            const rope = sharedState.ropes.get(id)
            if (rope) consumeRope(rope.owner)
            this.removeRope(id)
        })
    }

    private spawnParticle(x: number, y: number) {
        const size = 2
        const rect = this.scene.add.rectangle(x, y, size, size, this.ropeColor).setDepth(10000)
        const angle = localRoll() * Math.PI * 2
        const speed = 10 + localRoll() * 15
        const dx = Math.cos(angle) * speed
        const dy = Math.sin(angle) * speed
        const life = 400 + localRoll() * 150
        this.scene.tweens.add({
            targets: rect,
            x: x + dx,
            y: y + dy,
            alpha: 0,
            duration: life,
            ease: 'Cubic.easeOut',
            onComplete: () => rect.destroy(),
        })
    }

    private spawnFreshRope(rope: RopeState, launch: RopeLaunch): RopePhysics | null {
        const from = this.endPos(rope.endA)
        if (!from) return null
        let dx = launch.tx - from.x
        let dy = launch.ty - from.y
        const len = Math.sqrt(dx * dx + dy * dy)
        if (len < 1) return null
        dx /= len
        dy /= len

        const matter = (this.scene as any).matter as Phaser.Physics.Matter.MatterPhysics
        const bodies: MatterJS.BodyType[] = []
        for (let i = 0; i < ROPE_SEGMENTS; i++) {
            const body = matter.add.circle(from.x, from.y, ROPE_SEGMENT_COLLISION_RADIUS, {
                frictionAir: 0.02,
                density: 0.001,
                label: 'rope-flight',
            })
            bodies.push(body)
        }
        const constraints: MatterJS.ConstraintType[] = []
        for (let i = 0; i < bodies.length - 1; i++) {
            const c = matter.add.constraint(bodies[i] as any, bodies[i + 1] as any, ROPE_SEGMENT_SPACING, 0.9)
            constraints.push(c as any)
        }
        const tip = bodies[bodies.length - 1]
        const mounted = getPlayer(rope.owner)?.mounted ?? null
        const throwSpeed = ROPE_THROW_SPEED * (mounted !== null ? ROPE_THROW_MOUNTED_MULT : 1)
        const inherit = this.inheritedVelocity(rope.owner)
        matter.body.setVelocity(tip, {
            x: dx * throwSpeed + inherit.x,
            y: dy * throwSpeed + inherit.y,
        })

        return {
            bodies,
            constraints,
            graphics: this.scene.add.graphics().setDepth(10000),
            cleanupTimer: this.expiryTimer(rope.id),
            crateConstraint: null,
            crateConstraintA: null,
        }
    }

    private applyTransition(rope: RopeState, ph: RopePhysics, launch: RopeLaunch): boolean {
        const matter = (this.scene as any).matter as Phaser.Physics.Matter.MatterPhysics
        const anchorEnd = rope.endA
        const anchorPos = this.endPos(anchorEnd)
        if (!anchorPos) return false

        let dx = launch.tx - anchorPos.x
        let dy = launch.ty - anchorPos.y
        const len = Math.sqrt(dx * dx + dy * dy)
        if (len < 1) return false
        dx /= len
        dy /= len

        if (launch.playerWasEndA) ph.bodies.reverse()

        if (ph.crateConstraint) {
            matter.world.removeConstraint(ph.crateConstraint as any)
            ph.crateConstraint = null
        }
        if (ph.crateConstraintA) {
            matter.world.removeConstraint(ph.crateConstraintA as any)
            ph.crateConstraintA = null
        }
        if (anchorEnd.kind === 'crate') {
            const crateBody = this.getCrateBody(anchorEnd.id)
            if (crateBody) {
                ph.crateConstraintA = matter.add.constraint(
                    ph.bodies[0] as any, crateBody as any, 0, 0.2,
                    { pointB: { x: anchorEnd.offX, y: anchorEnd.offY } } as any
                ) as any
            }
        }
        for (const b of ph.bodies) (b as any).frictionAir = 0.02

        const tip = ph.bodies[ph.bodies.length - 1]
        const inherit = this.inheritedVelocity(rope.owner)
        matter.body.setVelocity(tip, {
            x: dx * ROPE_TRANSITION_THROW_SPEED + inherit.x,
            y: dy * ROPE_TRANSITION_THROW_SPEED + inherit.y,
        })

        if (ph.cleanupTimer) { ph.cleanupTimer.remove(false); ph.cleanupTimer = null }
        ph.cleanupTimer = this.expiryTimer(rope.id)
        return true
    }

    update() {
        if (!isSimulating()) {
            this.drawReplicated()
            return
        }
        if (this.player) {
            if (this.hasLastPlayerPos) {
                this.playerVX = this.player.x - this.lastPlayerX
                this.playerVY = this.player.y - this.lastPlayerY
            }
            this.lastPlayerX = this.player.x
            this.lastPlayerY = this.player.y
            this.hasLastPlayerPos = true
        }

        const matter = (this.scene as any).matter as Phaser.Physics.Matter.MatterPhysics
        for (const rope of ropesIn(this.space)) {
            let ph = this.physics.get(rope.id) ?? null
            if (rope.untied) {
                if (ph) for (const b of ph.bodies) this.spawnParticle(b.position.x, b.position.y)
                this.removeRope(rope.id)
                continue
            }
            const launch = rope.launch
            if (launch) {
                rope.launch = null
                if (ph === null) {
                    ph = this.spawnFreshRope(rope, launch)
                    if (ph) this.physics.set(rope.id, ph)
                } else if (!this.applyTransition(rope, ph, launch)) {
                    this.removeRope(rope.id)
                    continue
                }
            }
            if (ph === null) {
                sharedState.ropes.delete(rope.id)
                continue
            }
            if (this.endPos(rope.endA) === null || (rope.endB !== null && this.endPos(rope.endB) === null)) {
                this.removeRope(rope.id)
                continue
            }
            const isFixedEnd = (e: RopeEnd | null): boolean => e !== null && e.kind === 'post'
            const strung = isFixedEnd(rope.endA) && isFixedEnd(rope.endB)
            const segLabel = strung ? 'rope-segment' : 'rope-flight'
            const mask = strung ? (CAT_WORLD | CAT_HONSE) : CAT_WORLD
            for (const b of ph.bodies) {
                b.label = segLabel
                b.collisionFilter.mask = mask
            }
            const stiffness = strung ? 1 : 0.9
            for (const c of ph.constraints) (c as any).stiffness = stiffness
            const wantDensity = strung ? 0.7 : 0.001
            for (const b of ph.bodies) {
                if ((b as any).density !== wantDensity) matter.body.setDensity(b, wantDensity)
                ;(b as any).restitution = strung ? 0.9 : 0
            }
            if (strung) {
                const la = this.endPos(rope.endA)
                const lb = this.endPos(rope.endB!)
                if (la && lb) {
                    for (const b of ph.bodies) {
                        ;(b as any).ropeLineAx = la.x; (b as any).ropeLineAy = la.y
                        ;(b as any).ropeLineBx = lb.x; (b as any).ropeLineBy = lb.y
                    }
                }
            }
            const aPos = this.endPos(rope.endA)
            if (aPos && rope.endA.kind !== 'crate') {
                matter.body.setPosition(ph.bodies[0], aPos, false)
                matter.body.setVelocity(ph.bodies[0], { x: 0, y: 0 })
            }

            const tip = ph.bodies[ph.bodies.length - 1]
            if (rope.endB === null) {
                const newEnd = this.detectCatch(tip.position.x, tip.position.y, rope.endA, rope.owner)
                if (newEnd) {
                    rope.endB = newEnd
                    if (ph.cleanupTimer) { ph.cleanupTimer.remove(false); ph.cleanupTimer = null }
                    for (const b of ph.bodies) (b as any).frictionAir = ROPE_ATTACHED_FRICTION_AIR
                    if (newEnd.kind === 'crate') {
                        const crateBody = this.getCrateBody(newEnd.id)
                        if (crateBody) {
                            const crateItem = state.placedCrates.get(newEnd.id)?.item ?? 'crate'
                            const phys = CONTAINER_PHYSICS[crateItem] ?? DEFAULT_CONTAINER_PHYSICS
                            ph.crateConstraint = matter.add.constraint(
                                tip as any, crateBody as any, 0, phys.ropeStiffness,
                                { pointB: { x: newEnd.offX, y: newEnd.offY } } as any
                            ) as any
                        }
                    }
                }
            }

            if (rope.endB !== null && rope.endB.kind !== 'crate') {
                const bPos = this.endPos(rope.endB)
                if (bPos) {
                    matter.body.setPosition(tip, bPos, false)
                    matter.body.setVelocity(tip, { x: 0, y: 0 })
                }
            }

            const g = ph.graphics
            g.clear()
            g.lineStyle(ROPE_THICKNESS, this.ropeColor, 1)
            g.beginPath()
            const first = ph.bodies[0]
            g.moveTo(first.position.x, first.position.y)
            for (let i = 1; i < ph.bodies.length; i++) {
                const b = ph.bodies[i]
                g.lineTo(b.position.x, b.position.y)
            }
            g.strokePath()
            rope.points = ph.bodies.map(b => ({ x: b.position.x, y: b.position.y }))
        }

        for (const id of [...this.physics.keys()]) {
            const rope = sharedState.ropes.get(id)
            if (!rope || rope.space !== this.space) this.removePhysics(id)
        }
    }

    private drawReplicated() {
        const live = new Set<EntityId>()
        for (const rope of ropesIn(this.space)) {
            live.add(rope.id)
            let g = this.replicatedLines.get(rope.id)
            if (!g) {
                g = this.scene.add.graphics().setDepth(10000)
                this.replicatedLines.set(rope.id, g)
            }
            g.clear()
            if (rope.points.length < 2) continue
            g.lineStyle(ROPE_THICKNESS, this.ropeColor, 1)
            g.beginPath()
            g.moveTo(rope.points[0].x, rope.points[0].y)
            for (let i = 1; i < rope.points.length; i++) g.lineTo(rope.points[i].x, rope.points[i].y)
            g.strokePath()
        }
        for (const [id, g] of this.replicatedLines) {
            if (live.has(id)) continue
            g.destroy()
            this.replicatedLines.delete(id)
        }
    }

    private detectCatch(x: number, y: number, fromEnd: RopeEnd, owner: PeerId): RopeEnd | null {
        const postR2 = ROPE_CATCH_RADIUS * ROPE_CATCH_RADIUS
        const inWorld = this.interiorKey === undefined
        if (inWorld) {
            for (const p of state.placedPosts) {
                if (fromEnd.kind === 'post' && fromEnd.x === p.x && fromEnd.y === p.y) continue
                const dx = x - p.x
                const dy = y - p.y
                if (dx * dx + dy * dy <= postR2) return { kind: 'post', x: p.x, y: p.y }
            }
        }
        for (const c of state.placedCrates.values()) {
            if (fromEnd.kind === 'crate' && fromEnd.id === c.id) continue
            const body = this.getCrateBody(c.id)
            if (!body) continue
            const boxHalfW = (body.bounds.max.x - body.bounds.min.x) / 2
            const boxHalfH = (body.bounds.max.y - body.bounds.min.y) / 2
            const halfW = boxHalfW + ROPE_CATCH_RADIUS
            const halfH = boxHalfH + ROPE_CATCH_RADIUS
            if (Math.abs(x - c.x) <= halfW && Math.abs(y - c.y) <= halfH) {
                const wx = x - c.x
                const wy = y - c.y
                const offX = Math.max(-boxHalfW, Math.min(boxHalfW, wx))
                const offY = Math.max(-boxHalfH, Math.min(boxHalfH, wy))
                return { kind: 'crate', id: c.id, offX, offY }
            }
        }
        const honseR2 = ROPE_CATCH_RADIUS_HONSE * ROPE_CATCH_RADIUS_HONSE
        if (inWorld) {
            for (const t of allTrees()) {
                if (t.stage === 'sapling') continue
                const ax = t.x
                const ay = t.y + TREE_ROPE_ANCHOR_DY
                if (fromEnd.kind === 'post' && fromEnd.x === ax && fromEnd.y === ay) continue
                const dx = x - ax
                const dy = y - ay
                if (dx * dx + dy * dy <= postR2) return { kind: 'post', x: ax, y: ay }
            }
            const ownerMount = getPlayer(owner)?.mounted ?? null
            for (const h of state.honses.values()) {
                if (fromEnd.kind === 'honse' && fromEnd.id === h.id) continue
                if (ownerMount === h.id) continue
                const neck = getHonseNeckAnchor(h)
                const dx = x - neck.x
                const dy = y - neck.y
                if (dx * dx + dy * dy <= honseR2) return { kind: 'honse', id: h.id }
            }
            for (const cy of state.coyotes.values()) {
                if (fromEnd.kind === 'coyote' && fromEnd.id === cy.id) continue
                const a = getCoyoteNeckAnchor(cy)
                const dx = x - a.x
                const dy = y - a.y
                if (dx * dx + dy * dy <= honseR2) return { kind: 'coyote', id: cy.id }
            }
        }
        for (const ba of state.bandits.values()) {
            if (ba.interiorKey !== this.interiorKey) continue
            if (fromEnd.kind === 'bandit' && fromEnd.id === ba.id) continue
            if (ba.dying) continue
            const a = getBanditNeckAnchor(ba)
            const dx = x - a.x
            const dy = y - a.y
            if (dx * dx + dy * dy <= honseR2) return { kind: 'bandit', id: ba.id }
        }
        return null
    }

    private removePhysics(id: EntityId) {
        const ph = this.physics.get(id)
        if (!ph) return
        const matter = (this.scene as any).matter as Phaser.Physics.Matter.MatterPhysics
        if (ph.crateConstraint) { matter.world.remove(ph.crateConstraint); ph.crateConstraint = null }
        if (ph.crateConstraintA) { matter.world.remove(ph.crateConstraintA); ph.crateConstraintA = null }
        for (const b of ph.bodies) matter.world.remove(b)
        ph.graphics.destroy()
        if (ph.cleanupTimer) { ph.cleanupTimer.remove(false); ph.cleanupTimer = null }
        this.physics.delete(id)
    }

    private removeRope(id: EntityId) {
        this.removePhysics(id)
        sharedState.ropes.delete(id)
    }

    clearAll() {
        if (isSimulating()) for (const rope of ropesIn(this.space)) this.removeRope(rope.id)
        for (const id of [...this.physics.keys()]) this.removePhysics(id)
        for (const g of this.replicatedLines.values()) g.destroy()
        this.replicatedLines.clear()
    }
}
