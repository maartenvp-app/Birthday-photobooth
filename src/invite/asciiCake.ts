// a character-grid renderer: the cake is a lit 3d surface rasterised into cells
// of a fixed monospace grid, where the character stands for how much light the
// surface caught. that is what makes it read as a solid object rather than a
// cloud of glyphs

export const PALETTE = {
  flame: '#ffd24a',
  flameCore: '#fff6cc',
  plateDark: '#4a4352',
  plateLit: '#e6e1ee',
  number26: '#ff6f9c',
  number60: '#ffcf4a',
  confetti: '#ffd9ea',
  field: '#f6dceb',
  rule: '#2a1a2a',
  ink: '#241420',
  night: '#120814',
  paper: '#fff3dc',
} as const

const CONFETTI_COLORS = ['#ff5c8a', '#ffc33d', '#5ab8ff', '#8a6cff', '#3fc99a', '#ffffff']
const SPRINKLE_COLORS = ['#ff5c8a', '#ffc33d', '#5ab8ff', '#8a6cff', '#3fc99a']
const CANDLE_COLORS = ['#7fc8ff', '#ff7aa2', '#ffd24a', '#a98cff', '#7fe0b0']
const GIFT_COLORS = ['#e02a6a', '#2f7fd8', '#e8b23c', '#8a3ac4']
const RIBBON_COLORS = ['#fff4e2', '#ffd45e', '#fff4e2', '#ffd45e']

// dark to bright. the ramp is what draws the shading, so it has to climb in
// ink coverage evenly rather than alphabetically
const RAMP = ` .'\`^",:;~-=+*vcoxswXVW%&#@$`

export type Sample = {
  x: number
  y: number
  z: number
  // surface normal, for the lambert term
  nx: number
  ny: number
  nz: number
  kind: 'sponge' | 'icing' | 'bead' | 'sprinkle' | 'candle' | 'flame' | 'plate' | 'number' | 'gift' | 'ribbon'
  color?: string
  phase: number
  // nudges this sample's character off the ramp so neighbours never agree
  jitter: number
}

export type Cell = {
  column: number
  row: number
  glyph: string
  color: string
}

function makeRandom(seed: number) {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

function mixHex(from: string, to: string, amount: number): [number, number, number] {
  const parse = (hex: string) => [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16))
  const [fromRed, fromGreen, fromBlue] = parse(from)
  const [toRed, toGreen, toBlue] = parse(to)
  const level = amount < 0 ? 0 : amount > 1 ? 1 : amount
  return [
    Math.round(fromRed + (toRed - fromRed) * level),
    Math.round(fromGreen + (toGreen - fromGreen) * level),
    Math.round(fromBlue + (toBlue - fromBlue) * level),
  ]
}

export type CakeModel = {
  samples: Sample[]
  height: number
  radius: number
  // the numbers on top are flat, so they are drawn as a billboard around this
  // point rather than turned with the cake, or they go edge on twice a turn
  numberAnchorY: number
  // the real bounds of everything, so the view can be fitted to the cake
  topY: number
  bottomY: number
  reach: number
  // a coarse grid draws the piped beads thinner, or they smother the sponge
  slim: boolean
}

// the two numbers on top, as a 5x7 bitmap each. "26" for one, "60" for the
// other, with a heart between them
const DIGITS: Record<string, string[]> = {
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '♥': ['.....', '##.##', '#####', '#####', '.###.', '..#..', '.....'],
}

// `spread` pulls the pile of presents in or out, and `girth` sets how wide the
// cake is against its height. a phone gets a slimmer cake so it can be drawn
// bigger on a tall narrow screen
export function buildCake(height: number, density = 1, spread = 1, girth = 0.46): CakeModel {
  const random = makeRandom(20261218)
  const slim = density < 0.8
  const samples: Sample[] = []
  const baseRadius = height * girth

  const push = (sample: Omit<Sample, 'phase' | 'jitter'> & Partial<Pick<Sample, 'phase' | 'jitter'>>) =>
    samples.push({ phase: 0, jitter: 0, ...sample })

  // a cylinder's side, with a band of icing round the top that drips down it
  const tier = (radius: number, top: number, bottom: number, sponge: string[], icing: string) => {
    const rings = Math.round(((bottom - top) / height) * 260 * density)
    const around = Math.max(36, Math.round(radius * 3.4 * density))
    const drips = Array.from({ length: 14 }, () => 0.12 + random() * 0.4)
    for (let ring = 0; ring <= rings; ring += 1) {
      const down = ring / rings
      const y = top + (bottom - top) * down
      for (let step = 0; step < around; step += 1) {
        const theta = (step / around) * Math.PI * 2 + ring * 0.13
        const drip = drips[Math.floor((theta / (Math.PI * 2)) * drips.length) % drips.length]
        // the drip's own shape: longest in the middle of each lobe
        const lobe = Math.sin(((theta / (Math.PI * 2)) * drips.length * Math.PI) % Math.PI)
        const iced = down < 0.1 + drip * lobe
        // a stripe of jam through the middle of the sponge
        const band = Math.floor(down * 6) % 3 === 1
        push({
          x: Math.cos(theta) * radius,
          y,
          z: Math.sin(theta) * radius,
          nx: Math.cos(theta),
          ny: 0,
          nz: Math.sin(theta),
          kind: iced ? 'icing' : 'sponge',
          color: iced ? icing : sponge[band ? 1 : 0],
          jitter: Math.round(random() * 4) - 2,
        })
      }
    }
    // the flat top, iced all over and sprinkled
    const discs = Math.round(radius / (height * 0.012))
    for (let disc = 0; disc <= discs; disc += 1) {
      const reach = (disc / discs) * radius
      const steps = Math.max(6, Math.round(reach * 3.2 * density))
      for (let step = 0; step < steps; step += 1) {
        const theta = (step / steps) * Math.PI * 2 + disc
        const sprinkle = random() < 0.07
        push({
          x: Math.cos(theta) * reach,
          y: top,
          z: Math.sin(theta) * reach,
          nx: 0,
          ny: -1,
          nz: 0,
          kind: sprinkle ? 'sprinkle' : 'icing',
          color: sprinkle ? SPRINKLE_COLORS[Math.floor(random() * SPRINKLE_COLORS.length)] : icing,
          phase: random() * Math.PI * 2,
        })
      }
    }
    // a piped bead round the foot of the tier
    const beads = Math.round(radius * 0.9 * density)
    for (let bead = 0; bead < beads; bead += 1) {
      const theta = (bead / beads) * Math.PI * 2
      push({
        x: Math.cos(theta) * radius * 1.04,
        y: bottom - height * 0.008,
        z: Math.sin(theta) * radius * 1.04,
        nx: Math.cos(theta),
        ny: -0.3,
        nz: Math.sin(theta),
        kind: 'bead',
        color: icing,
        phase: bead * 0.7,
      })
    }
  }

  const lowerTop = height * 0.08
  const lowerBottom = height * 0.4
  const upperRadius = baseRadius * 0.66
  const upperTop = -height * 0.18
  tier(baseRadius, lowerTop, lowerBottom, ['#ffc2d4', '#e5517f'], '#fff4f8')
  tier(upperRadius, upperTop, lowerTop, ['#fff1d6', '#f0a63a'], '#ff9ec0')

  // candles round the edge of the top tier, each with its own flame
  const candleCount = slim ? 6 : 8
  const candleHeight = height * 0.11
  const candleRadius = height * 0.011
  for (let candle = 0; candle < candleCount; candle += 1) {
    const theta = (candle / candleCount) * Math.PI * 2 + 0.3
    const standX = Math.cos(theta) * upperRadius * 0.74
    const standZ = Math.sin(theta) * upperRadius * 0.74
    const color = CANDLE_COLORS[candle % CANDLE_COLORS.length]
    const phase = random() * Math.PI * 2
    for (let ring = 0; ring <= 10; ring += 1) {
      const y = upperTop - (ring / 10) * candleHeight
      for (let step = 0; step < 6; step += 1) {
        const around = (step / 6) * Math.PI * 2
        push({
          x: standX + Math.cos(around) * candleRadius,
          y,
          z: standZ + Math.sin(around) * candleRadius,
          nx: Math.cos(around),
          ny: 0,
          nz: Math.sin(around),
          kind: 'candle',
          // a white spiral stripe up each one
          color: (ring + step) % 4 === 0 ? '#ffffff' : color,
        })
      }
    }
    for (let lick = 0; lick < 5; lick += 1) {
      push({
        x: standX,
        y: upperTop - candleHeight - height * (0.012 + lick * 0.011),
        z: standZ,
        nx: 0,
        ny: 0,
        nz: 1,
        kind: 'flame',
        phase: phase + lick * 0.6,
        jitter: lick,
      })
    }
  }

  // "26 ♥ 60" on top, stood up like number candles
  const label = ['2', '6', '♥', '6', '0']
  const cellSize = height * (slim ? 0.027 : 0.024)
  const numberHeight = cellSize * 7
  // a cake topper: the numbers ride on two sticks, clear above the flames
  const numberAnchorY = upperTop - candleHeight - height * 0.09 - numberHeight * 0.5
  const gap = cellSize
  const totalWidth = label.length * 5 * cellSize + (label.length - 1) * gap
  const sub = slim ? 2 : 3
  label.forEach((character, slot) => {
    const bitmap = DIGITS[character]
    const left = -totalWidth / 2 + slot * (5 * cellSize + gap)
    const color = character === '♥' ? '#ffffff' : slot < 2 ? PALETTE.number26 : PALETTE.number60
    bitmap.forEach((line, row) => {
      ;[...line].forEach((mark, column) => {
        if (mark !== '#') return
        for (let across = 0; across < sub; across += 1) {
          for (let down = 0; down < sub; down += 1) {
            push({
              x: left + (column + (across + 0.5) / sub) * cellSize,
              y: numberAnchorY - numberHeight / 2 + (row + (down + 0.5) / sub) * cellSize,
              z: 0,
              nx: 0,
              ny: 0,
              nz: 1,
              kind: 'number',
              color,
              // the top-left of every stroke catches the light like foil
              jitter: row < 2 || column < 1 ? 1 : 0,
            })
          }
        }
      })
    })
  })

  // the topper's two sticks, down into the icing
  for (const side of [-0.28, 0.28]) {
    const stickTop = numberAnchorY + numberHeight / 2
    for (let y = stickTop; y < upperTop; y += height * 0.008) {
      push({ x: totalWidth * side, y, z: 0, nx: 0, ny: 0, nz: 1, kind: 'number', color: '#e8d2a0' })
    }
  }

  // the cake stand: a plate and a short pedestal down to the table
  const plateY = lowerBottom + height * 0.01
  for (let disc = 0; disc <= 14; disc += 1) {
    const reach = baseRadius * 1.2 * (disc / 14)
    const steps = Math.max(8, Math.round(reach * 3 * density))
    for (let step = 0; step < steps; step += 1) {
      const theta = (step / steps) * Math.PI * 2
      push({ x: Math.cos(theta) * reach, y: plateY, z: Math.sin(theta) * reach, nx: 0, ny: -1, nz: 0, kind: 'plate' })
    }
  }
  for (let ring = 0; ring < 12; ring += 1) {
    const y = plateY + (ring / 11) * height * 0.13
    const reach = baseRadius * (0.22 + (ring / 11) ** 2 * 0.4)
    for (let step = 0; step < 24; step += 1) {
      const theta = (step / 24) * Math.PI * 2
      push({ x: Math.cos(theta) * reach, y, z: Math.sin(theta) * reach, nx: Math.cos(theta), ny: 0.2, nz: Math.sin(theta), kind: 'plate' })
    }
  }

  // presents round the foot of the stand. each one is a whole box with five
  // faces and its own ribbon, so it still reads as a present from any angle
  for (let box = 0; box < 6; box += 1) {
    const angle = (box / 6) * Math.PI * 2 + 0.6
    const away = baseRadius * (1.05 + random() * 0.3) * spread
    const wide = height * (0.085 + random() * 0.05) * spread
    const tall = wide * (0.62 + random() * 0.4)
    const deep = wide * (0.72 + random() * 0.35)
    const yaw = random() * Math.PI
    const yawCos = Math.cos(yaw)
    const yawSin = Math.sin(yaw)
    const standX = Math.cos(angle) * away
    const standZ = Math.sin(angle) * away
    const floor = plateY + height * 0.13
    const paper = GIFT_COLORS[box % GIFT_COLORS.length]
    const ribbon = RIBBON_COLORS[box % RIBBON_COLORS.length]
    const step = Math.max(3, Math.round(wide / 7))

    const put = (localX: number, localY: number, localZ: number, normalX: number, normalZ: number, normalY: number, onRibbon: boolean) => {
      push({
        x: standX + localX * yawCos - localZ * yawSin,
        y: floor - tall + localY,
        z: standZ + localX * yawSin + localZ * yawCos,
        nx: normalX * yawCos - normalZ * yawSin,
        ny: normalY,
        nz: normalX * yawSin + normalZ * yawCos,
        kind: onRibbon ? 'ribbon' : 'gift',
        color: onRibbon ? ribbon : paper,
      })
    }

    const ribbonWidth = wide * 0.11
    for (let across = -wide / 2; across <= wide / 2; across += step) {
      for (let through = -deep / 2; through <= deep / 2; through += step) {
        put(across, 0, through, 0, 0, -1, Math.abs(across) < ribbonWidth || Math.abs(through) < ribbonWidth)
      }
      for (let up = 0; up <= tall; up += step) {
        put(across, up, -deep / 2, 0, -1, 0, Math.abs(across) < ribbonWidth)
        put(across, up, deep / 2, 0, 1, 0, Math.abs(across) < ribbonWidth)
      }
    }
    for (let through = -deep / 2; through <= deep / 2; through += step) {
      for (let up = 0; up <= tall; up += step) {
        put(-wide / 2, up, through, -1, 0, 0, Math.abs(through) < ribbonWidth)
        put(wide / 2, up, through, 1, 0, 0, Math.abs(through) < ribbonWidth)
      }
    }
  }

  let topY = Infinity
  let bottomY = -Infinity
  let reach = totalWidth / 2
  for (const sample of samples) {
    if (sample.y < topY) topY = sample.y
    if (sample.y > bottomY) bottomY = sample.y
    const radial = Math.hypot(sample.x, sample.z)
    if (radial > reach) reach = radial
  }

  return { samples, height, radius: baseRadius, numberAnchorY, topY, bottomY, reach, slim }
}

const LIGHT_DIR = (() => {
  // over the viewer's left shoulder: the lit side of the cone faces us, the
  // right side falls away into the dark characters of the ramp
  const vector = [-0.5, -0.45, 0.74]
  const length = Math.hypot(...vector)
  return vector.map((part) => part / length) as [number, number, number]
})()

export type RasterOptions = {
  columns: number
  rows: number
  cellWidth: number
  cellHeight: number
  angle: number
  // 0 looks at the cake head on, 1 looks straight down on it
  pitch: number
  // how much of the cake has been built up, from the foot upward
  reveal: number
  scale: number
  centerX: number
  centerY: number
  focal: number
  time: number
}

/**
 * walks every sample, lights it, projects it and keeps whichever one is nearest
 * in each cell of the character grid. one pass, one z-buffer, no allocation per
 * frame beyond the two typed arrays this is handed.
 */
export function rasterise(
  model: CakeModel,
  options: RasterOptions,
  depthBuffer: Float32Array,
  glyphBuffer: Int16Array,
  colorBuffer: Int32Array,
): number {
  const { columns, rows, cellWidth, cellHeight, angle, pitch, reveal, scale, centerX, centerY, focal, time } = options
  depthBuffer.fill(-Infinity)
  glyphBuffer.fill(0)

  const angleCos = Math.cos(angle)
  const angleSin = Math.sin(angle)
  const pitchCos = Math.cos(pitch)
  const pitchSin = Math.sin(pitch)
  let filled = 0

  const front = 1 - reveal
  // where the numbers stand, carried through the same rotation as everything else
  const anchorY = model.numberAnchorY * pitchCos
  const anchorZ = -model.numberAnchorY * pitchSin

  // measured over everything the model actually occupies, presents to flame tip,
  // so the growing front passes through the numbers at the same rate it passed
  // through the branches instead of switching it on at the end
  const fullSpan = model.bottomY - model.topY || 1

  for (const sample of model.samples) {
    // the cake builds up from the table, so anything above the front has not
    // been printed yet
    const down = (sample.y - model.topY) / fullSpan
    if (down < front) continue
    const onFront = down - front < 0.035 && reveal < 1

    const flat = sample.kind === 'number'
    let spunX: number
    let spunY: number
    let spunZ: number
    if (flat) {
      // the numbers keep their face to the viewer: only its anchor travels
      spunX = sample.x
      spunY = anchorY + (sample.y - model.numberAnchorY)
      spunZ = anchorZ
    } else {
      spunX = sample.x * angleCos - sample.z * angleSin
      const turnedZ = sample.x * angleSin + sample.z * angleCos
      // tipping the camera up swaps height for depth, so looking straight down
      // flattens the cone into rings
      spunY = sample.y * pitchCos + turnedZ * pitchSin
      spunZ = turnedZ * pitchCos - sample.y * pitchSin
    }
    const perspective = focal / (focal - spunZ * scale)
    const screenX = centerX + spunX * scale * perspective
    const screenY = centerY + spunY * scale * perspective
    const column = Math.round(screenX / cellWidth)
    const row = Math.round(screenY / cellHeight)
    if (column < 0 || column >= columns || row < 0 || row >= rows) continue

    const index = row * columns + column
    // nearer samples win the cell, which is the whole depth test
    if (spunZ <= depthBuffer[index]) continue

    const normalX = sample.nx * angleCos - sample.nz * angleSin
    const turnedNormalZ = sample.nx * angleSin + sample.nz * angleCos
    const normalY = sample.ny * pitchCos + turnedNormalZ * pitchSin
    const normalZ = turnedNormalZ * pitchCos - sample.ny * pitchSin
    const lambert = flat ? 1 : normalX * LIGHT_DIR[0] + normalY * LIGHT_DIR[1] + normalZ * LIGHT_DIR[2]
    const facing = lambert > 0 ? lambert : 0
    const depthLift = 0.72 + 0.28 * ((spunZ / model.radius + 1) / 2)
    let level = (0.2 + 0.8 * facing) * depthLift

    let red: number
    let green: number
    let blue: number
    let glyph = ''

    if (sample.kind === 'flame') {
      // each lick flickers on its own beat, brightest at the root
      const flicker = 0.55 + 0.45 * Math.sin(time * 0.012 + sample.phase) * Math.sin(time * 0.0071 + sample.phase * 2)
      level = 1
      const glyphs = ['@', '*', '^', "'", '.']
      glyph = glyphs[Math.min(glyphs.length - 1, sample.jitter + (flicker < 0.35 ? 1 : 0))]
      ;[red, green, blue] = mixHex('#ff7a1a', sample.jitter < 2 ? PALETTE.flameCore : PALETTE.flame, 0.4 + flicker * 0.6)
    } else if (sample.kind === 'number') {
      level = 1
      glyph = sample.jitter ? '@' : '#'
      ;[red, green, blue] = mixHex(sample.color ?? PALETTE.number26, '#ffffff', sample.jitter ? 0.35 : 0)
    } else if (sample.kind === 'candle') {
      glyph = level > 0.55 ? '|' : '!'
      ;[red, green, blue] = mixHex('#1c1020', sample.color ?? '#ffffff', 0.35 + level * 0.75)
    } else if (sample.kind === 'sprinkle') {
      glyph = ':'
      ;[red, green, blue] = mixHex('#1c1020', sample.color ?? '#ff5c8a', 0.6 + level * 0.5)
    } else if (sample.kind === 'bead') {
      const shimmer = 0.8 + 0.2 * Math.sin(time * 0.002 + sample.phase)
      glyph = model.slim ? 'o' : level > 0.5 ? '@' : 'O'
      ;[red, green, blue] = mixHex('#3a2030', sample.color ?? '#ffffff', 0.45 + level * 0.55 * shimmer)
    } else if (sample.kind === 'plate') {
      ;[red, green, blue] = mixHex(PALETTE.plateDark, PALETTE.plateLit, level)
    } else if (sample.kind === 'gift' || sample.kind === 'ribbon') {
      // wrapping paper is flat colour, so the glyph carries the shading rather
      // than the hue: that is what keeps a box looking like a box
      glyph = sample.kind === 'ribbon' ? '=' : level > 0.62 ? '#' : level > 0.38 ? '%' : '+'
      ;[red, green, blue] = mixHex('#1a0d12', sample.color ?? '#d8323f', 0.3 + level * 0.8)
    } else {
      // sponge and icing keep their own colour and the light decides how much
      // of it shows
      const tint = sample.color ?? '#ffc2d4'
      ;[red, green, blue] = mixHex('#140810', tint, 0.2 + level * 0.9)
    }

    if (onFront) {
      // a bright line rides the top of whatever has grown in so far
      level = 1
      glyph = '='
      ;[red, green, blue] = [255, 246, 214]
    }

    const ramp = Math.min(
      RAMP.length - 1,
      Math.max(1, Math.round(level * (RAMP.length - 1)) + sample.jitter),
    )
    const packed = (red << 16) | (green << 8) | blue
    depthBuffer[index] = spunZ
    glyphBuffer[index] = (glyph || RAMP[ramp]).charCodeAt(0)
    colorBuffer[index] = packed
    filled += 1

  }

  return filled
}

export function glyphAt(code: number): string {
  return String.fromCharCode(code)
}

export type Flake = { x: number; y: number; fall: number; size: number; drift: number; color: string; glyph: string }

// confetti drifting down past the cake, each piece its own colour and shape
export function buildConfetti(count: number): Flake[] {
  const random = makeRandom(77001)
  const shapes = ['▪', '•', '~', '*', '-', '◆']
  return Array.from({ length: count }, () => ({
    x: random(),
    y: random(),
    fall: 0.018 + random() * 0.04,
    size: 0.6 + random() * 1.5,
    drift: 0.2 + random() * 0.8,
    color: CONFETTI_COLORS[Math.floor(random() * CONFETTI_COLORS.length)],
    glyph: shapes[Math.floor(random() * shapes.length)],
  }))
}

export type TrailMark = { column: number; row: number; litAt: number }

export type ShootingStar = {
  // the head's position in grid cells, carried as a fraction between them
  headColumn: number
  headRow: number
  stepColumn: number
  stepRow: number
  // cells crossed per second
  pace: number
  trail: TrailMark[]
  flyingUntil: number
  waitingUntil: number
}

// how a lit cell cools down once the head has passed it
const SHOOTING_DECAY = ['*', '+', '=', '-', '~', '·', '.']
export const SHOOTING_LIFE = 0.85

export function buildShootingStars(count: number): ShootingStar[] {
  return Array.from({ length: count }, (_item, index) => ({
    headColumn: 0,
    headRow: 0,
    stepColumn: 1,
    stepRow: 0.4,
    pace: 60,
    trail: [],
    flyingUntil: 0,
    waitingUntil: index * 3.5 + 2,
  }))
}

export function launchShootingStar(
  star: ShootingStar,
  columns: number,
  rows: number,
  now: number,
  random: () => number,
) {
  // they all run the same way across the sky, which reads as weather rather
  // than as separate objects going about their own business
  const slope = 0.3 + random() * 0.45
  star.headColumn = -4
  star.headRow = random() * rows * 0.45
  star.stepColumn = 1
  star.stepRow = slope
  star.pace = 45 + random() * 45
  star.trail = []
  star.flyingUntil = now + (columns / star.pace) * (0.7 + random() * 0.5)
  star.waitingUntil = 0
}

/**
 * walks the head forward and lights up every whole cell it crosses. nothing
 * slides: the streak is made of cells that were switched on at different
 * moments and are cooling down through the decay ramp at their own pace.
 */
export function advanceShootingStar(star: ShootingStar, delta: number, now: number) {
  const beforeColumn = Math.round(star.headColumn)
  const beforeRow = Math.round(star.headRow)
  const travel = star.pace * delta
  const length = Math.hypot(star.stepColumn, star.stepRow) || 1
  star.headColumn += (star.stepColumn / length) * travel
  star.headRow += (star.stepRow / length) * travel

  const afterColumn = Math.round(star.headColumn)
  const afterRow = Math.round(star.headRow)
  const acrossSteps = Math.abs(afterColumn - beforeColumn)
  const downSteps = Math.abs(afterRow - beforeRow)
  const steps = Math.max(acrossSteps, downSteps)
  for (let step = 1; step <= steps; step += 1) {
    star.trail.push({
      column: beforeColumn + Math.round(((afterColumn - beforeColumn) * step) / steps),
      row: beforeRow + Math.round(((afterRow - beforeRow) * step) / steps),
      litAt: now - (delta * (steps - step)) / steps,
    })
  }

  while (star.trail.length && now - star.trail[0].litAt > SHOOTING_LIFE) star.trail.shift()
}

export function shootingGlyph(age: number): string {
  const step = Math.min(SHOOTING_DECAY.length - 1, Math.floor((age / SHOOTING_LIFE) * SHOOTING_DECAY.length))
  return SHOOTING_DECAY[step]
}

export type FieldMark = { x: number; y: number; glyph: string; dim: number }

// the sparse punctuation that fills the night behind the cake
export function buildField(count: number): FieldMark[] {
  const random = makeRandom(31337)
  const glyphs = ['.', '+', '*', '·', "'", '-']
  return Array.from({ length: count }, () => ({
    x: random(),
    y: random(),
    glyph: glyphs[Math.floor(random() * glyphs.length)],
    dim: 0.12 + random() * 0.4,
  }))
}
