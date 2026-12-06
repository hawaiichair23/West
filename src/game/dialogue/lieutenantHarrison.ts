import type { DialogueGraph } from './types'

const SPEAKER = 'Lt. Harrison'
const NPC_KEY = 'lt_harrison'

export const lieutenantHarrison: DialogueGraph = {
  startNode: 'greeting',
  nodes: {
    greeting: {
      speaker: SPEAKER,
      text: 'Good morning, sir. Lieutenant Harrison, Second Dragoons. May I ask your business at this post?',
      options: [
        { label: 'West Pointers. I never.', goto: 'west_pointers' },
        { label: "I'm settling nearby.", goto: 'warning' },
        { label: 'Just doing business.', goto: 'warning' },
      ],
    },
    west_pointers: {
      speaker: SPEAKER,
      text: 'Both of us strange men in a strange country. What is your business?',
      options: [
        { label: "I'm settling nearby.", goto: 'warning' },
        { label: 'Just doing business.', goto: 'warning' },
      ],
    },
    warning: {
      speaker: SPEAKER,
      text: "I'd advise you to call on Major Arnold before you push any further west, sir. There was a Comanche party near the Brazos not a week ago.",
      goto: 'advice',
    },
    advice: {
      speaker: SPEAKER,
      text: "They took stock from a family on Denton Creek. If you're bound out that way I'd suggest waiting on a party going the same road.",
      options: [
        { label: 'Thanks.', goto: 'farewell' },
        { label: '...', goto: 'farewell' },
      ],
    },
    farewell: {
      speaker: SPEAKER,
      text: 'Good day to you.',
      commands: [{ kind: 'npc_end_talk', npcId: NPC_KEY }],
    },
  },
}
