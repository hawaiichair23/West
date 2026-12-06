import Phaser from 'phaser'
import { state } from '../state'
import { getLocalPlayer } from '../playerState'
import { submitIntent } from '../intents'
import { DIALOGUE_GRAPHS } from './index'
import type { DialogueContext } from './types'

interface DialogueLine {
  text: string
  speaker?: string
  options?: { label: string; act: () => void }[]
}

export function runDialogue(
  events: Phaser.Events.EventEmitter,
  graphId: string,
  npc: { npcX?: number; npcY?: number } = {},
) {
  const graph = DIALOGUE_GRAPHS[graphId]
  if (!graph) throw new Error(`runDialogue: no dialogue graph "${graphId}"`)
  const ctx: DialogueContext = { state, player: getLocalPlayer(), ...npc }
  const send = (nodeId: string, phase: 'enter' | 'option' | 'close', optionIndex?: number) => {
    submitIntent({ kind: 'dialogue', graphId, nodeId, phase, optionIndex, npcX: npc.npcX, npcY: npc.npcY })
  }
  let currentId: string | null = typeof graph.startNode === 'function' ? graph.startNode(ctx) : graph.startNode
  let running = false

  const step = () => {
    running = true
    while (currentId !== null) {
      const nodeId: string = currentId
      const node = graph.nodes[nodeId]
      if (!node) { currentId = null; break }
      if (node.onEnter) send(nodeId, 'enter')

      const line: DialogueLine = { text: node.text, speaker: node.speaker }
      const options = node.options ?? []

      if (options.length > 0) {
        line.options = []
        options.forEach((o, index) => {
          if (o.require && !o.require(ctx)) return
          line.options!.push({
            label: o.label,
            act: () => {
              send(nodeId, 'option', index)
              currentId = o.goto ?? null
              if (currentId !== null && !running) step()
            },
          })
        })
        currentId = null
        events.emit('open-dialogue', [line])
        break
      }

      currentId = node.goto ?? null
      events.once('dialogue-closed', () => {
        send(nodeId, 'close')
        if (currentId !== null && !running) step()
      })
      events.emit('open-dialogue', [line])
      break
    }
    running = false
  }

  step()
}
