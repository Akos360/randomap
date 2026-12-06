// Readable random seeds ("misty-harbour") so a shared link is easy to say out loud.
import { rngFromSeed } from '../gen/random'
const FIRST = [
  'amber', 'ashen', 'briny', 'calm', 'cobalt', 'coral', 'dusky', 'emerald', 'fabled', 'foggy',
  'gilded', 'golden', 'hidden', 'hollow', 'iron', 'jade', 'lonely', 'lost', 'misty', 'mossy',
  'northern', 'old', 'pale', 'quiet', 'rusty', 'salty', 'silver', 'stormy', 'sunken', 'sunny',
  'tidal', 'velvet', 'wild', 'windy', 'winter', 'yonder',
]
const SECOND = [
  'anchor', 'atoll', 'bay', 'beacon', 'cove', 'crown', 'delta', 'drift', 'dune', 'fjord',
  'grove', 'gull', 'harbour', 'haven', 'isle', 'keep', 'lagoon', 'lantern', 'marsh', 'meadow',
  'orchard', 'pearl', 'reef', 'ridge', 'sail', 'shoal', 'spire', 'tide', 'valley', 'wharf',
]

const pick = (list: string[], rand: () => number) => list[Math.floor(rand() * list.length)]

export function randomSeed(rand: () => number = Math.random): string {
  return `${pick(FIRST, rand)}-${pick(SECOND, rand)}`
}

/** Today's date in UTC as YYYY-MM-DD, so everyone shares the same island of the day. */
export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10)

/** The island of the day: the same readable seed for everyone on a given UTC date. */
export function dailySeed(day = utcDay()): string {
  return randomSeed(rngFromSeed(`daily:${day}`))
}
