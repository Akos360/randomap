// Place names from a tiny Markov chain: it learns which letter tends to follow
// each pair of letters in a hand-written word list, then strings new words
// together from those odds. The output sounds like the list without copying it.

// Invented, coastal-sounding training words, written for this project.
const TRAINING = `
  aldermere brannock caldris dunmora elvaro falkirra galen harrowmere isvel jorund
  kestrel lanmora marrow nessaly oberine pellamar quillon raskeld sorrowen talvary
  ulmara velloran wexmoor yarrow zennor ardholm belcaro corrin dravel estmere
  fennick gollan hesper inverra kaldon lorrin merrow norhaven oskarra pentaro
  ravenna saltren tirrow umbray varrel wendomar ashby brisca coldmere dellin
  eskara fairholm greywater halloran ilbury kirrin lowen moravel nythe ostrell
  porthaven rillow sennick tamsin valdora whitlow ambrel calloway dorran eldmoor
`.trim().split(/\s+/)

const ORDER = 2

export class NameGen {
  private table = new Map<string, string[]>()
  private used = new Set<string>()
  private rng: () => number

  constructor(rng: () => number) {
    this.rng = rng
    for (const w of TRAINING) {
      const word = '^'.repeat(ORDER) + w + '$'
      for (let i = 0; i + ORDER < word.length; i++) {
        const key = word.slice(i, i + ORDER)
        const list = this.table.get(key) ?? []
        list.push(word[i + ORDER])
        this.table.set(key, list)
      }
    }
    for (const w of TRAINING) this.used.add(w) // never hand back a training word
  }

  /** A new, unused name, capitalised, between `min` and `max` letters. */
  next(min = 4, max = 9): string {
    for (let attempt = 0; attempt < 200; attempt++) {
      let word = '^'.repeat(ORDER)
      for (;;) {
        const options = this.table.get(word.slice(-ORDER))!
        const c = options[Math.floor(this.rng() * options.length)]
        if (c === '$' || word.length - ORDER > max) break
        word += c
      }
      const name = word.slice(ORDER)
      if (name.length < min || name.length > max || this.used.has(name)) continue
      this.used.add(name)
      return name[0].toUpperCase() + name.slice(1)
    }
    // Practically unreachable; keeps the generator total.
    const fallback = `Isle${this.used.size}`
    this.used.add(fallback.toLowerCase())
    return fallback
  }
}

export const isTrainingWord = (name: string) => TRAINING.includes(name.toLowerCase())
