export const HOURGLASS_SPRITE = 'hourglass'
export const HOURGLASS_WHITE_SPRITE = 'hourglass_white'
export const HOURGLASS_SCALE = 2.5
export const HOURGLASS_STEPS = 3
export const HOURGLASS_STEP_MS = 300
export const HOURGLASS_START_STEP = 1


export function hourglassRotation(elapsedMs: number): number {
  const step = (HOURGLASS_START_STEP + Math.floor(elapsedMs / HOURGLASS_STEP_MS)) % HOURGLASS_STEPS
  return (step * Math.PI) / HOURGLASS_STEPS
}
