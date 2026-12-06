/** Binary min-heap of cell indices keyed by a number (height, path cost…). */
export class MinHeap {
  private keys: Float64Array
  private vals: Int32Array
  size = 0
  constructor(capacity: number) {
    this.keys = new Float64Array(capacity)
    this.vals = new Int32Array(capacity)
  }
  push(key: number, val: number) {
    let i = this.size++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.keys[p] <= key) break
      this.keys[i] = this.keys[p]; this.vals[i] = this.vals[p]; i = p
    }
    this.keys[i] = key; this.vals[i] = val
  }
  pop(): number {
    const top = this.vals[0]
    const key = this.keys[--this.size], val = this.vals[this.size]
    let i = 0
    for (;;) {
      let c = 2 * i + 1
      if (c >= this.size) break
      if (c + 1 < this.size && this.keys[c + 1] < this.keys[c]) c++
      if (this.keys[c] >= key) break
      this.keys[i] = this.keys[c]; this.vals[i] = this.vals[c]; i = c
    }
    this.keys[i] = key; this.vals[i] = val
    return top
  }
}
