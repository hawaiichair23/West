import { sharedState } from './sharedState'
import { localState } from './localState'
import { rngAt, cellHash } from '../world/gen'

export const SEED_SALT = {
  worldRoll: 2718,
  localRoll: 3141,
  herdSpawn: 3737,
  bisonSpawn: 6161,
  longhouseTint: 1031,
  longhouseWalls: 1049,
  houseColors: 1071,
  frontierHouses: 4001,
  grove: 9999,
  groveTrees: 9998,
  grassBand: 5555,
  trail: 7313,
  houseCount: 2203,
  southTowns: 8210,
  northTowns: 9120,
  loneHouses: 5417,
  caravan: 6660,
  preston: 8888,
  junction: 5252,
  herd: 9191,
  rockClusters: 6464,
  rockHeaps: 6827,
  trailTrees: 4519,
  treeField: 9433,
  bushField: 5333,
  siteTint: 1103,
  sitePath: 1129,
  siteGrass: 1151,
  siteTrees: 1187,
  regionDecor: 1213,
  regionBuried: 1237,
  buriedLockbox: 1259,
  elevation: 1301,
  longhornSpawn: 1327,
  bigTree: 1361,
} as const

export function seedFor(salt: number): number {
  return (sharedState.worldSeed + salt) >>> 0
}

export function positionSeed(salt: number, x: number, y: number): number {
  return cellHash(seedFor(salt), Math.floor(x), Math.floor(y))
}

export function worldRoll(): number {
  return rngAt(seedFor(SEED_SALT.worldRoll), sharedState.rollSeq++)
}

export function localRoll(): number {
  return rngAt(seedFor(SEED_SALT.localRoll), localState.rollSeq++)
}
