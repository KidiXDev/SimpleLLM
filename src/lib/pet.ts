export type PetMood = 'idle' | 'thinking' | 'happy' | 'sad' | 'sleep'

export const PET_WIDTH = 22
export const PET_HEIGHT = 18
const OFFSET_X = 3
const OFFSET_Y = 2

type Sprite = readonly string[]

const BODY: Sprite = [
  '................',
  '...##......##...',
  '..#..#....#..#..',
  '..#...####...#..',
  '.#............#.',
  '#..............#',
  '#..............#',
  '#..............#',
  '#..............#',
  '#..............#',
  '.#............#.',
  '..##........##..',
  '....########....',
  '....##....##....',
]

const EYES_OPEN: Sprite = ['', '', '', '', '', '', '....##....##....', '....##....##....']
const EYES_CLOSED: Sprite = ['', '', '', '', '', '', '', '....##....##....']
const EYES_DOWN: Sprite = ['', '', '', '', '', '', '', '...##....##.....', '...##....##.....']
const EYES_UP: Sprite = ['', '', '', '', '', '.....##....##...', '.....##....##...']
const EYES_HAPPY: Sprite = ['', '', '', '', '', '', '.....#....#.....', '....#.#..#.#....']
const EYES_X: Sprite = [
  '',
  '',
  '',
  '',
  '',
  '',
  '....#.#..#.#....',
  '.....#....#.....',
  '....#.#..#.#....',
]
const MASK: Sprite = [
  '',
  '',
  '',
  '',
  '',
  '..############..',
  '..##..####..##..',
  '..##..####..##..',
  '..############..',
]

const MOUTH_SMILE: Sprite = [
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '......#..#......',
  '.......##.......',
]
const MOUTH_OPEN: Sprite = [
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '......####......',
  '.......##.......',
]
const MOUTH_FLAT: Sprite = ['', '', '', '', '', '', '', '', '', '', '.......##.......']
const MOUTH_FROWN: Sprite = [
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '.......##.......',
  '......#..#......',
]
const MOUTH_O: Sprite = ['', '', '', '', '', '', '', '', '', '', '.......#........']
const CHEEKS: Sprite = ['', '', '', '', '', '', '', '', '', '..#..........#..']

export const SPRITES = {
  BODY,
  EYES_OPEN,
  EYES_CLOSED,
  EYES_UP,
  EYES_DOWN,
  EYES_HAPPY,
  EYES_X,
  MASK,
  MOUTH_SMILE,
  MOUTH_OPEN,
  MOUTH_FLAT,
  MOUTH_FROWN,
  MOUTH_O,
  CHEEKS,
}

function toPath(sprite: Sprite, dx = OFFSET_X, dy = OFFSET_Y): string {
  let d = ''
  sprite.forEach((row, y) => {
    for (const run of row.matchAll(/#+/g)) {
      d += `M${run.index + dx} ${y + dy}h${run[0].length}v1h-${run[0].length}z`
    }
  })
  return d
}

const pixel = (x: number, y: number) => `M${x} ${y}h1v1h-1z`

export interface PetLayer {
  name: string
  d: string
}

const FACES: Record<PetMood, Sprite[]> = {
  idle: [EYES_OPEN, MOUTH_SMILE],
  thinking: [EYES_UP, MOUTH_FLAT],
  happy: [EYES_HAPPY, MOUTH_OPEN, CHEEKS],
  sad: [EYES_X, MOUTH_FROWN],
  sleep: [EYES_CLOSED, MOUTH_O],
}

export function petLayers(mood: PetMood, masked = false, typing = false): PetLayer[] {
  const watching = typing && mood === 'idle'
  const [faceEyes, ...rest] = FACES[mood]
  const eyes = watching ? EYES_DOWN : faceEyes
  const layers: PetLayer[] = [{ name: 'body', d: toPath(BODY) }]
  if (masked && mood !== 'sleep') {
    layers.push({ name: 'mask', d: toPath(MASK) })
  } else if (eyes) {
    const blinks = mood === 'idle' && !watching
    layers.push({ name: blinks ? 'eyes-blink' : 'eyes', d: toPath(eyes) })
    if (blinks) layers.push({ name: 'eyes-shut', d: toPath(EYES_CLOSED) })
  }
  layers.push(...rest.map((s, i) => ({ name: `face-${i}`, d: toPath(s) })))
  if (mood === 'thinking') {
    layers.push(
      { name: 'dot-1', d: pixel(17, 0) },
      { name: 'dot-2', d: pixel(19, 0) },
      { name: 'dot-3', d: pixel(21, 0) },
    )
  }
  if (mood === 'sleep') layers.push({ name: 'zzz', d: toPath(['###', '.#.', '###'], 18, 0) })
  if (mood === 'happy') layers.push({ name: 'spark', d: toPath(['.#.', '#.#', '.#.'], 18, 0) })
  return layers
}
