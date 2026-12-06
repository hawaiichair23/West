export interface LocalState {
  menuPreview: boolean
  pausedSlotId: string | null
  currentSlotId: string | null
  rollSeq: number
}

export const localState: LocalState = {
  menuPreview: false,
  pausedSlotId: null,
  currentSlotId: null,
  rollSeq: 0,
}
