function rleEncode(a: Uint8Array): number[] {
  const out: number[] = []
  let i = 0
  while (i < a.length) {
    const v = a[i]
    let run = 1
    while (i + run < a.length && a[i + run] === v) run++
    out.push(v, run)
    i += run
  }
  return out
}

function rleDecode(pairs: number[]): Uint8Array {
  let len = 0
  for (let i = 1; i < pairs.length; i += 2) len += pairs[i]
  const out = new Uint8Array(len)
  let p = 0
  for (let i = 0; i < pairs.length; i += 2) {
    out.fill(pairs[i], p, p + pairs[i + 1])
    p += pairs[i + 1]
  }
  return out
}

export function encodeValue(value: unknown): string {
  return JSON.stringify(value, (_k, v) => {
    if (v instanceof Set) return { __set: Array.from(v) }
    if (v instanceof Map) return { __map: Array.from(v.entries()) }
    if (v instanceof Uint8Array) return { __u8rle: rleEncode(v) }
    return v
  })
}

export function decodeValue<T>(raw: string): T {
  return JSON.parse(raw, (_k, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if ('__set' in v) return new Set((v as { __set: unknown[] }).__set)
      if ('__map' in v) return new Map((v as { __map: [unknown, unknown][] }).__map)
      if ('__u8rle' in v) return rleDecode((v as { __u8rle: number[] }).__u8rle)
    }
    return v
  })
}
