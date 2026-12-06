export class KeyedViews<T, V> {
  private views: Map<string, { view: V; stamp: number }> = new Map()
  private stamp = 0
  private keyOf: (item: T) => string
  private create: (item: T) => V
  private destroy: (view: V) => void
  private update: ((view: V, item: T) => void) | null

  constructor(keyOf: (item: T) => string, create: (item: T) => V, destroy: (view: V) => void, update: ((view: V, item: T) => void) | null = null) {
    this.keyOf = keyOf
    this.create = create
    this.destroy = destroy
    this.update = update
  }

  sync(items: Iterable<T>) {
    const stamp = ++this.stamp
    for (const item of items) {
      const key = this.keyOf(item)
      const entry = this.views.get(key)
      if (entry) {
        entry.stamp = stamp
        this.update?.(entry.view, item)
      } else {
        this.views.set(key, { view: this.create(item), stamp })
      }
    }
    for (const [key, entry] of this.views) {
      if (entry.stamp === stamp) continue
      this.destroy(entry.view)
      this.views.delete(key)
    }
  }
}
