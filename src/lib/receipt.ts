import { getPrintSettings } from './printSettings'
import { PARTY_DATE } from './config'
import { StripOptions, ensureFonts, renderStrip } from './render'
import { STRIP } from './strip'

// the receipt version of a strip, for the little bluetooth thermal printer
// (Crafts&Co mini pocket printer, model D1_LJ20C, a Luck Jingle printer).
// it prints 384 dots across in pure black and white, so the receipt is laid
// out for that: the names on top, the four photos dithered, the date below.

export const RECEIPT_WIDTH = 384

const PHOTO_HEIGHT = 288
const GAP = 14

function cover(ctx: CanvasRenderingContext2D, image: CanvasImageSource, iw: number, ih: number, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / iw, h / ih)
  const sw = w / scale
  const sh = h / scale
  ctx.drawImage(image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h)
}

// how the receipt is made. floyd–steinberg is the default for photos: it is
// what the open-source drivers for this printer family (luck jingle d1) use,
// and in tests on small thermal printers it kept face shadows and small text
// best. atkinson throws a quarter of the error away, so it prints lighter and
// loses shadow detail. density is the printer's own heat setting:
// 10 ff 10 00 nn with 0 light, 1 normal, 2 dark
export type ReceiptLook = { dither: 'floyd' | 'atkinson'; gamma: number }
export const DEFAULT_LOOK: ReceiptLook = { dither: 'floyd', gamma: 0.85 }
export const DEFAULT_DENSITY = 1

function floyd(gray: Float32Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x
      const old = gray[i]
      const black = old < 128
      out[i] = black ? 1 : 0
      const error = old - (black ? 0 : 255)
      if (x + 1 < width) gray[i + 1] += (error * 7) / 16
      if (y + 1 < height) {
        if (x > 0) gray[i + width - 1] += (error * 3) / 16
        gray[i + width] += (error * 5) / 16
        if (x + 1 < width) gray[i + width + 1] += error / 16
      }
    }
  }
  return out
}

function dither(gray: Float32Array, width: number, height: number, kind: ReceiptLook['dither'] = 'atkinson'): Uint8Array {
  if (kind === 'floyd') return floyd(gray, width, height)
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x
      const old = gray[i]
      const black = old < 128
      out[i] = black ? 1 : 0
      const error = (old - (black ? 0 : 255)) / 8
      const spread = [
        [1, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [0, 2],
      ]
      for (const [dx, dy] of spread) {
        const nx = x + dx
        const ny = y + dy
        if (nx >= 0 && nx < width && ny < height) gray[ny * width + nx] += error
      }
    }
  }
  return out
}

// each photo gets its own levels: the darkest and lightest few percent are
// pushed to black and white, so a dim party room still prints with contrast
function photoGray(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): Float32Array {
  const data = ctx.getImageData(x, y, w, h).data
  const gray = new Float32Array(w * h)
  const histogram = new Array(256).fill(0)
  for (let i = 0; i < w * h; i += 1) {
    const value = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
    gray[i] = value
    histogram[Math.round(value)] += 1
  }
  const percentile = (p: number) => {
    let seen = 0
    for (let v = 0; v < 256; v += 1) {
      seen += histogram[v]
      if (seen >= w * h * p) return v
    }
    return 255
  }
  const low = percentile(0.02)
  const high = Math.max(low + 1, percentile(0.98))
  for (let i = 0; i < gray.length; i += 1) {
    const stretched = ((gray[i] - low) / (high - low)) * 255
    // a little lift in the mid-tones: thermal prints come out darker than the screen
    gray[i] = 255 * Math.pow(Math.min(1, Math.max(0, stretched / 255)), 0.85)
  }
  return gray
}

export async function renderReceipt(shots: (HTMLCanvasElement | null)[], scriptFamily: string): Promise<{ canvas: HTMLCanvasElement; rows: Uint8Array[] }> {
  const headerHeight = 118
  const footerHeight = 120
  const height = headerHeight + shots.length * (PHOTO_HEIGHT + GAP) + footerHeight
  const canvas = document.createElement('canvas')
  canvas.width = RECEIPT_WIDTH
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('no 2d canvas')

  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, RECEIPT_WIDTH, height)
  ctx.fillStyle = '#000'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  // the names, big, in the same hand as the strip
  ctx.font = `700 52px ${scriptFamily}`
  ctx.fillText('Femke 26 & Tom 60', RECEIPT_WIDTH / 2, 52, RECEIPT_WIDTH - 16)
  ctx.fillRect(40, 96, RECEIPT_WIDTH - 80, 3)
  for (const x of [24, RECEIPT_WIDTH - 24]) {
    ctx.beginPath()
    ctx.arc(x, 97, 6, 0, Math.PI * 2)
    ctx.fill()
  }

  // the four photos, each dithered on its own
  shots.forEach((shot, index) => {
    const y = headerHeight + index * (PHOTO_HEIGHT + GAP)
    if (!shot) return
    cover(ctx, shot, shot.width, shot.height, 0, y, RECEIPT_WIDTH, PHOTO_HEIGHT)
    const gray = photoGray(ctx, 0, y, RECEIPT_WIDTH, PHOTO_HEIGHT)
    const bits = dither(gray, RECEIPT_WIDTH, PHOTO_HEIGHT)
    const image = ctx.createImageData(RECEIPT_WIDTH, PHOTO_HEIGHT)
    for (let i = 0; i < bits.length; i += 1) {
      const v = bits[i] ? 0 : 255
      image.data[i * 4] = v
      image.data[i * 4 + 1] = v
      image.data[i * 4 + 2] = v
      image.data[i * 4 + 3] = 255
    }
    ctx.putImageData(image, 0, y)
  })

  // the date and a little row of party marks
  const footerTop = headerHeight + shots.length * (PHOTO_HEIGHT + GAP)
  ctx.fillStyle = '#000'
  ctx.font = `700 34px ${scriptFamily}`
  ctx.fillText(PARTY_DATE, RECEIPT_WIDTH / 2, footerTop + 30, RECEIPT_WIDTH - 16)
  ctx.font = '600 20px sans-serif'
  ctx.fillText('★  feest photobooth  ★', RECEIPT_WIDTH / 2, footerTop + 72)

  // to 1-bit rows, black = 1, leftmost dot in the highest bit
  const data = ctx.getImageData(0, 0, RECEIPT_WIDTH, height).data
  const bytesPerRow = RECEIPT_WIDTH / 8
  const rows: Uint8Array[] = []
  for (let y = 0; y < height; y += 1) {
    const row = new Uint8Array(bytesPerRow)
    for (let x = 0; x < RECEIPT_WIDTH; x += 1) {
      if (data[(y * RECEIPT_WIDTH + x) * 4] < 128) row[x >> 3] |= 0x80 >> (x & 7)
    }
    rows.push(row)
  }
  return { canvas, rows }
}

function opaqueBox(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const { width, height } = canvas
  const data = ctx.getImageData(0, 0, width, height).data
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] >= 128) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return { x: 0, y: 0, w: width, h: height }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

// the strip itself on the receipt, with its frame: the frame is drawn once
// with empty windows and once with the photos, so every dot is known to be
// either frame or photo. the frame is lightened, so a dark frame does not
// turn into a slab of black on the paper, and the photos get their own levels
export async function renderReceiptStrip(
  options: StripOptions,
  look: ReceiptLook = DEFAULT_LOOK,
  layout: ReceiptLayout = 'lijst',
  // only the frame's decoration (top and bottom band), no photos: for checking
  // on paper whether its lines print too thick or too thin
  bandOnly = false,
): Promise<{ canvas: HTMLCanvasElement; rows: Uint8Array[] }> {
  if (layout !== 'lijst') return renderLayout(options, look, layout)
  const empty = options.shots.map(() => null)
  const [framed, frameOnly] = await Promise.all([renderStrip(options), renderStrip({ ...options, shots: empty })])
  // the strip without the see-through margin around it, so it is printed
  // across the full width of the paper, edge to edge
  const outer = opaqueBox(framed)
  // and cut to the width of the photo windows, so the photos run across the
  // whole printable width. the band with the decoration and names stays
  const windows = options.frame.windows ?? []
  const box = windows.length
    ? { x: windows[0].x, y: outer.y, w: windows[0].width, h: outer.h }
    : outer
  const width = RECEIPT_WIDTH
  const height = Math.round((box.h * width) / box.w)

  const scaled = (source: HTMLCanvasElement) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, box.x, box.y, box.w, box.h, 0, 0, width, height)
    return ctx.getImageData(0, 0, width, height).data
  }
  const full = scaled(framed)
  const frame = scaled(frameOnly)

  const gray = new Float32Array(width * height)
  const isPhoto = new Uint8Array(width * height)
  const histogram = new Array(256).fill(0)
  let photoCount = 0
  for (let i = 0; i < width * height; i += 1) {
    const alpha = full[i * 4 + 3]
    const luminance = 0.299 * full[i * 4] + 0.587 * full[i * 4 + 1] + 0.114 * full[i * 4 + 2]
    // what is see-through on the strip (outside its edge) prints as paper
    const value = alpha < 128 ? 255 : luminance
    gray[i] = value
    if (alpha >= 128 && frame[i * 4 + 3] < 128) {
      isPhoto[i] = 1
      histogram[Math.round(value)] += 1
      photoCount += 1
    }
  }
  const percentile = (p: number) => {
    let seen = 0
    for (let v = 0; v < 256; v += 1) {
      seen += histogram[v]
      if (seen >= photoCount * p) return v
    }
    return 255
  }
  const low = percentile(0.02)
  const high = Math.max(low + 1, percentile(0.98))
  // the frame becomes line art: lines, words and icons solid black, colour
  // fills a light dotted tint, the paper white. a dark frame (navy, black and
  // gold) is turned inside out first, so its light lines and words are the ink
  let frameSum = 0
  let frameCount = 0
  for (let i = 0; i < gray.length; i += 1) {
    if (!isPhoto[i] && full[i * 4 + 3] >= 128) {
      frameSum += gray[i]
      frameCount += 1
    }
  }
  const darkFrame = frameCount > 0 && frameSum / frameCount < 110
  // the frame's drawing is split in two: thin things (letters, numbers,
  // lines, balloon strings) print solid black with clean edges; wide shapes
  // (a hat, a balloon) get a black outline and a dotted fill, light or dark
  // by their colour. white on a shape (the 26 on a hat) stays paper white
  const colourAt = (i: number) => [frame[i * 4], frame[i * 4 + 1], frame[i * 4 + 2]]
  const toneAt = (i: number) => (darkFrame ? 255 - gray[i] : gray[i])
  const counts = new Map<number, number>()
  for (let i = 0; i < gray.length; i += 1) {
    if (isPhoto[i] || frame[i * 4 + 3] < 128) continue
    const key = ((frame[i * 4] >> 3) << 10) | ((frame[i * 4 + 1] >> 3) << 5) | (frame[i * 4 + 2] >> 3)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  let bgKey = 0
  let bgCount = -1
  for (const [key, count] of counts) if (count > bgCount) [bgKey, bgCount] = [key, count]
  const bg = [((bgKey >> 10) & 31) * 8 + 4, ((bgKey >> 5) & 31) * 8 + 4, (bgKey & 31) * 8 + 4]
  const fromBg = (i: number) => {
    const [r, g, b] = colourAt(i)
    return Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2])
  }
  const drawn = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i += 1) {
    if (!isPhoto[i] && frame[i * 4 + 3] >= 128 && fromBg(i) > 60 && toneAt(i) < 235) drawn[i] = 1
  }
  // wide = what survives an opening with an 11 px square
  const reachOpen = 5
  const minMax = (source: Uint8Array, keepMin: boolean, horizontal: boolean) => {
    const out = new Uint8Array(source.length)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let value = keepMin ? 1 : 0
        for (let d = -reachOpen; d <= reachOpen; d += 1) {
          const xx = horizontal ? x + d : x
          const yy = horizontal ? y : y + d
          const v = xx < 0 || yy < 0 || xx >= width || yy >= height ? 0 : source[yy * width + xx]
          if (keepMin ? v === 0 : v === 1) {
            value = keepMin ? 0 : 1
            break
          }
        }
        out[y * width + x] = value
      }
    }
    return out
  }
  const eroded = minMax(minMax(drawn, true, true), true, false)
  // a shape counts as wide as a whole: everything drawn that is connected
  // to a wide core (so the narrow tip of a flag stays part of the flag)
  const wide = new Uint8Array(width * height)
  const queue: number[] = []
  for (let i = 0; i < eroded.length; i += 1) {
    if (eroded[i] && drawn[i]) {
      wide[i] = 1
      queue.push(i)
    }
  }
  for (let q = 0; q < queue.length; q += 1) {
    const i = queue[q]
    const x = i % width
    for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (j < 0 || j >= wide.length || wide[j] || !drawn[j]) continue
      wide[j] = 1
      queue.push(j)
    }
  }
  const edge = new Uint8Array(width * height)
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x
      if (wide[i] && (!wide[i - 1] || !wide[i + 1] || !wide[i - width] || !wide[i + width])) edge[i] = 1
    }
  }
  // the frame's outlines around each photo would print as black lines between
  // the photos; the bits of frame right next to a photo become paper instead,
  // so the photos are separated by clean white
  const nearPhoto = new Uint8Array(width * height)
  const reach = 4
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x
      if (isPhoto[i]) continue
      let near = false
      for (let d = 1; d <= reach && !near; d += 1) {
        if ((y - d >= 0 && isPhoto[i - d * width]) || (y + d < height && isPhoto[i + d * width])) near = true
        else if ((x - d >= 0 && isPhoto[i - d]) || (x + d < width && isPhoto[i + d])) near = true
      }
      if (near) nearPhoto[i] = 1
    }
  }
  for (let i = 0; i < gray.length; i += 1) {
    if (nearPhoto[i]) {
      gray[i] = 255
    } else if (isPhoto[i]) {
      const stretched = Math.min(1, Math.max(0, (gray[i] - low) / (high - low)))
      gray[i] = 255 * Math.pow(stretched, look.gamma)
    } else if (full[i * 4 + 3] >= 128) {
      const tone = toneAt(i)
      if (!drawn[i]) gray[i] = 255
      else if (!wide[i]) gray[i] = fromBg(i) > 140 || tone < 150 ? 0 : 255
      else if (edge[i] || tone < INK) gray[i] = 0
      else if (tone < DARK_FILL) gray[i] = 80
      else gray[i] = 175 + ((tone - 120) / 115) * 50
    }
  }
  // the photos are made bigger than in the strip: the frame's top (cake,
  // balloons) and bottom (names, date) are kept, and in between the four
  // photos go in at 4:3, the shape the camera takes them in, across the whole
  // printable width. that is a quarter taller than the strip's windows
  let firstPhotoRow = -1
  let lastPhotoRow = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (isPhoto[y * width + x]) {
        if (firstPhotoRow < 0) firstPhotoRow = y
        lastPhotoRow = y
        break
      }
    }
  }
  let finalGray = gray
  let finalHeight = height
  if (firstPhotoRow >= 0 && options.shots.some(Boolean)) {
    const photoHeight = Math.round((width * 3) / 4)
    const gap = 8
    const big = await bigPhotos(options, width, photoHeight, look.gamma)
    const headerRows = firstPhotoRow
    const footerStart = lastPhotoRow + 1
    const footerRows = height - footerStart
    finalHeight = headerRows + big.length * (photoHeight + gap) - gap + footerRows
    finalGray = new Float32Array(width * finalHeight).fill(255)
    finalGray.set(gray.subarray(0, headerRows * width), 0)
    big.forEach((photo, index) => finalGray.set(photo, (headerRows + index * (photoHeight + gap)) * width))
    finalGray.set(gray.subarray(footerStart * width), (finalHeight - footerRows) * width)
  }
  if (bandOnly && firstPhotoRow >= 0) {
    const band = new Float32Array(width * (firstPhotoRow + height - lastPhotoRow - 1))
    band.set(gray.subarray(0, firstPhotoRow * width), 0)
    band.set(gray.subarray((lastPhotoRow + 1) * width), firstPhotoRow * width)
    // the empty paper above and below the decoration is left out
    const bandHeight = band.length / width
    const inked = (y: number) => band.subarray(y * width, (y + 1) * width).some((v) => v < 250)
    let top = 0
    while (top < bandHeight - 1 && !inked(top)) top += 1
    let bottom = bandHeight - 1
    while (bottom > top && !inked(bottom)) bottom -= 1
    finalHeight = bottom - top + 1
    finalGray = band.slice(top * width, (bottom + 1) * width)
  }
  const bits = dither(finalGray, width, finalHeight, look.dither)

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = finalHeight
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(width, finalHeight)
  const bytesPerRow = width / 8
  const rows: Uint8Array[] = []
  for (let y = 0; y < finalHeight; y += 1) {
    const row = new Uint8Array(bytesPerRow)
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x
      const black = bits[i] === 1
      if (black) row[x >> 3] |= 0x80 >> (x & 7)
      const v = black ? 0 : 255
      image.data[i * 4] = v
      image.data[i * 4 + 1] = v
      image.data[i * 4 + 2] = v
      image.data[i * 4 + 3] = 255
    }
    rows.push(row)
  }
  ctx.putImageData(image, 0, 0)
  return { canvas, rows }
}

// the four photos with the booth's own look (the same filter and exposure as
// the strip), each at 4:3, as greys with their own levels. they are drawn by
// the strip renderer itself, through a plain frame whose windows have that
// shape, so the look is exactly the one on screen

// more punch for thermal paper, which only knows black dots and white: local
// contrast (each pixel pushed away from the average around it, like clarity
// in a photo app) and an s-curve, so faces stand out from a grey room
function punch(grey: Float32Array, width: number, height: number, amount = getPrintSettings().contrast, radius = 10): Float32Array {
  // lighter or darker as set on the settings page: a gamma on the tones
  const exponent = 1 - getPrintSettings().brightness / 100
  const blurred = new Float32Array(grey.length)
  const row = new Float32Array(Math.max(width, height) + 1)
  const temp = new Float32Array(grey.length)
  for (let y = 0; y < height; y += 1) {
    row[0] = 0
    for (let x = 0; x < width; x += 1) row[x + 1] = row[x] + grey[y * width + x]
    for (let x = 0; x < width; x += 1) {
      const a = Math.max(0, x - radius)
      const b = Math.min(width, x + radius + 1)
      temp[y * width + x] = (row[b] - row[a]) / (b - a)
    }
  }
  for (let x = 0; x < width; x += 1) {
    row[0] = 0
    for (let y = 0; y < height; y += 1) row[y + 1] = row[y] + temp[y * width + x]
    for (let y = 0; y < height; y += 1) {
      const a = Math.max(0, y - radius)
      const b = Math.min(height, y + radius + 1)
      blurred[y * width + x] = (row[b] - row[a]) / (b - a)
    }
  }
  const out = new Float32Array(grey.length)
  for (let i = 0; i < grey.length; i += 1) {
    const local = grey[i] + amount * (grey[i] - blurred[i])
    const t = Math.min(1, Math.max(0, local / 255))
    const curved = t + 0.55 * (t * t * (3 - 2 * t) - t)
    // the deepest shadows lifted a little: thermal dots spread on the paper,
    // so a near-black area would otherwise print as a solid black patch
    out[i] = 255 * (0.08 + 0.92 * Math.pow(curved, exponent))
  }
  return out
}

async function bigPhotos(options: StripOptions, width: number, height: number, gamma: number): Promise<Float32Array[]> {
  const w = 600
  const h = 450
  const x = (STRIP.width - w) / 2
  const windows = [0, 1, 2, 3].map((index) => ({ x, y: index * h, width: w, height: h }))
  const plain = await renderStrip({
    ...options,
    stickers: [],
    caption: '',
    subcaption: '',
    frame: { id: 'receipt', name: 'receipt', kind: 'paper', background: '#ffffff', ink: '#000000', windows, caption: null },
  })
  const result: Float32Array[] = []
  options.shots.forEach((shot, index) => {
    if (!shot) return
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(plain, windows[index].x, windows[index].y, w, h, 0, 0, width, height)
    const data = ctx.getImageData(0, 0, width, height).data
    const grey = new Float32Array(width * height)
    const histogram = new Array(256).fill(0)
    for (let i = 0; i < width * height; i += 1) {
      grey[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
      histogram[Math.round(grey[i])] += 1
    }
    const percentile = (p: number) => {
      let seen = 0
      for (let v = 0; v < 256; v += 1) {
        seen += histogram[v]
        if (seen >= width * height * p) return v
      }
      return 255
    }
    const low = percentile(0.02)
    const high = Math.max(low + 1, percentile(0.98))
    for (let i = 0; i < grey.length; i += 1) {
      const stretched = Math.min(1, Math.max(0, (grey[i] - low) / (high - low)))
      grey[i] = 255 * Math.pow(stretched, gamma)
    }
    result.push(punch(grey, width, height))
  })
  return result
}

// ---------------------------------------------------------------- layouts

// other ways to lay out the receipt, drawn for the receipt itself rather than
// taken from the strip:
// kassabon - a till receipt: the names, the photos, then a bill ("4x foto's ...
//            gratis", "totaal 86 jaar")
// film     - a strip of film: black edges with sprocket holes, frame numbers
// groot    - one big photo with the other three small underneath
export type ReceiptLayout = 'lijst' | 'kassabon' | 'film' | 'groot'
export const RECEIPT_LAYOUTS: { id: ReceiptLayout; name: string }[] = [
  { id: 'lijst', name: 'lijst' },
  { id: 'kassabon', name: 'kassabon' },
  { id: 'film', name: 'filmrol' },
  { id: 'groot', name: '1 groot + 3 klein' },
]

type PhotoSlot = { index: number; x: number; y: number; w: number; h: number }
const SCRIPT = '"Norican", "Caveat", cursive'
const MONO = '"Courier New", ui-monospace, monospace'

async function renderLayout(options: StripOptions, look: ReceiptLook, layout: ReceiptLayout) {
  await ensureFonts()
  const W = RECEIPT_WIDTH
  // drawn twice: once to measure the height, once for real
  const measure = document.createElement('canvas').getContext('2d')!
  const height = drawLayout(measure, layout, options, W, false)
  const page = document.createElement('canvas')
  page.width = W
  page.height = height
  const ctx = page.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, W, height)
  const slots: PhotoSlot[] = []
  drawLayout(ctx, layout, options, W, true, slots)

  // drawn parts are made pure black and white so lines and letters stay crisp
  const data = ctx.getImageData(0, 0, W, height).data
  const gray = new Float32Array(W * height)
  for (let i = 0; i < gray.length; i += 1) gray[i] = data[i * 4] < 150 ? 0 : 255
  for (const slot of slots) {
    const photo = await layoutPhoto(options, slot.index, slot.w, slot.h, look.gamma)
    if (!photo) continue
    for (let y = 0; y < slot.h; y += 1) gray.set(photo.subarray(y * slot.w, (y + 1) * slot.w), (slot.y + y) * W + slot.x)
  }
  return finishReceipt(gray, W, height, look.dither)
}

function drawLayout(
  ctx: CanvasRenderingContext2D,
  layout: ReceiptLayout,
  options: StripOptions,
  W: number,
  draw: boolean,
  slots: PhotoSlot[] = [],
): number {
  const caption = options.caption || 'Femke 26 & Tom 60'
  const date = options.subcaption || PARTY_DATE
  const now = new Date()
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  let y = 0
  const text = (value: string, font: string, at: number, align: CanvasTextAlign = 'center', x = W / 2, colour = '#000') => {
    if (!draw) return
    ctx.font = font
    ctx.fillStyle = colour
    ctx.textAlign = align
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(value, x, at, W - 8)
  }
  const rule = (at: number, dashed = false, thickness = 2) => {
    if (!draw) return
    ctx.fillStyle = '#000'
    if (!dashed) ctx.fillRect(0, at, W, thickness)
    else for (let x = 0; x < W; x += 12) ctx.fillRect(x, at, 7, thickness)
  }
  const photo = (index: number, x: number, at: number, w: number, h: number) => {
    if (options.shots[index]) slots.push({ index, x, y: at, w, h })
    else if (draw) {
      ctx.fillStyle = '#000'
      ctx.fillRect(x, at, w, h)
    }
  }
  const count = options.shots.length || 4

  if (layout === 'kassabon') {
    y = 16
    text('★  PHOTOBOOTH  ★', `700 18px ${MONO}`, (y += 18))
    text(caption, `400 46px ${SCRIPT}`, (y += 50))
    text(date, `400 24px ${SCRIPT}`, (y += 30))
    y += 12
    rule(y, true)
    y += 12
    const ph = Math.round((W * 3) / 4)
    for (let index = 0; index < count; index += 1) {
      photo(index, 0, y, W, ph)
      y += ph + 8
    }
    y += 4
    rule(y, true)
    y += 10
    const line = (left: string, right: string, bold = false) => {
      const font = `${bold ? 700 : 400} ${bold ? 26 : 20}px ${MONO}`
      y += bold ? 32 : 26
      if (!draw) return
      ctx.font = font
      const lw = ctx.measureText(left).width
      const rw = ctx.measureText(right).width
      text(left, font, y, 'left', 6)
      text(right, font, y, 'right', W - 6)
      const dot = ctx.measureText('.').width
      let dots = ''
      while (lw + rw + 16 + dot * (dots.length + 1) < W - 12) dots += '.'
      if (!bold) text(dots, font, y, 'left', 6 + lw + 6)
    }
    line(`${count}x foto's`, 'gratis')
    line('1x feest', 'onbetaalbaar')
    line('2x jarig', 'hoera!')
    line('1x taart', 'op')
    y += 10
    rule(y, false, 3)
    y += 4
    line('TOTAAL', '86 JAAR', true)
    y += 12
    rule(y, true)
    y += 8
    text(`bon ${time}  ·  BTW 0%  ·  wisselgeld: een knuffel`, `400 14px ${MONO}`, (y += 20))
    text('bedankt & proost!', `400 36px ${SCRIPT}`, (y += 46))
    return y + 14
  }

  if (layout === 'film') {
    const edge = 30
    const inner = W - edge * 2
    const ph = Math.round((inner * 3) / 4)
    const gap = 14
    const top = 56
    const height = top + count * (ph + gap) - gap + 78
    if (draw) {
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, W, height)
      // sprocket holes down both edges
      ctx.fillStyle = '#fff'
      for (let at = 10; at < height - 14; at += 26) {
        for (const x of [9, W - edge + 9]) {
          ctx.beginPath()
          ctx.roundRect(x, at, 12, 15, 3)
          ctx.fill()
        }
      }
    }
    text(caption.toUpperCase(), `700 20px ${MONO}`, 36, 'center', W / 2, '#fff')
    y = top
    for (let index = 0; index < count; index += 1) {
      photo(index, edge, y, inner, ph)
      text(`${index + 1}A`, `700 11px ${MONO}`, y + ph + 11, 'right', W - edge - 2, '#fff')
      y += ph + gap
    }
    text(date, `400 30px ${SCRIPT}`, height - 30, 'center', W / 2, '#fff')
    text('KODAK? NEE, FEEST 400', `700 10px ${MONO}`, height - 10, 'center', W / 2, '#fff')
    return height
  }

  // groot: one big photo, three small ones beneath
  y = 10
  text(caption, `400 46px ${SCRIPT}`, (y += 46))
  y += 12
  const big = W
  photo(count - 1, 0, y, big, big)
  y += big + 6
  const small = Math.floor((W - 12) / 3)
  for (let index = 0; index < Math.min(3, count - 1); index += 1) photo(index, index * (small + 6), y, small, small)
  y += small + 10
  rule(y, true)
  text(date, `400 26px ${SCRIPT}`, (y += 38))
  return y + 14
}

// one photo with the booth's look, cut to w x h, as greys with its own levels
async function layoutPhoto(options: StripOptions, index: number, w: number, h: number, gamma: number): Promise<Float32Array | null> {
  const shot = options.shots[index]
  if (!shot) return null
  const ww = 600
  const wh = Math.round((ww * h) / w)
  const window = { x: (STRIP.width - ww) / 2, y: 0, width: ww, height: wh }
  const plain = await renderStrip({
    ...options,
    shots: [shot],
    stickers: [],
    caption: '',
    subcaption: '',
    frame: { id: 'receipt', name: 'receipt', kind: 'paper', background: '#ffffff', ink: '#000000', windows: [window], caption: null },
  })
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(plain, window.x, window.y, ww, wh, 0, 0, w, h)
  return punch(levelled(ctx.getImageData(0, 0, w, h).data, w * h, gamma), w, h)
}

function levelled(data: Uint8ClampedArray, count: number, gamma: number): Float32Array {
  const grey = new Float32Array(count)
  const histogram = new Array(256).fill(0)
  for (let i = 0; i < count; i += 1) {
    grey[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
    histogram[Math.round(grey[i])] += 1
  }
  const percentile = (p: number) => {
    let seen = 0
    for (let v = 0; v < 256; v += 1) {
      seen += histogram[v]
      if (seen >= count * p) return v
    }
    return 255
  }
  const low = percentile(0.02)
  const high = Math.max(low + 1, percentile(0.98))
  for (let i = 0; i < count; i += 1) {
    const stretched = Math.min(1, Math.max(0, (grey[i] - low) / (high - low)))
    grey[i] = 255 * Math.pow(stretched, gamma)
  }
  return grey
}

// a receipt from a finished strip image, for printing again from the gallery:
// the whole strip scaled to the printer's width, its greys levelled, dithered
const INK = 60
const DARK_FILL = 120

export async function receiptFromImage(url: string, look: ReceiptLook = DEFAULT_LOOK): Promise<{ canvas: HTMLCanvasElement; rows: Uint8Array[] }> {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = url
  await image.decode()
  const width = RECEIPT_WIDTH
  // the strip's 18 px side borders (of 600) are cut off, so the photos run
  // across the whole printable width, as on a receipt from the booth
  const border = Math.round((image.naturalWidth * 18) / 600)
  const sourceWidth = image.naturalWidth - border * 2
  const height = Math.round((image.naturalHeight * width) / sourceWidth)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, border, 0, sourceWidth, image.naturalHeight, 0, 0, width, height)
  const gray = punch(levelled(ctx.getImageData(0, 0, width, height).data, width * height, look.gamma), width, height)
  return finishReceipt(gray, width, height, look.dither)
}

// a receipt of one photo, for a test print on the settings page
export function receiptFromPhoto(photo: HTMLCanvasElement, look: ReceiptLook = DEFAULT_LOOK): { canvas: HTMLCanvasElement; rows: Uint8Array[] } {
  const width = RECEIPT_WIDTH
  const height = Math.round((width * 3) / 4)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(photo, 0, 0, width, height)
  const gray = punch(levelled(ctx.getImageData(0, 0, width, height).data, width * height, look.gamma), width, height)
  return finishReceipt(gray, width, height, look.dither)
}

function finishReceipt(gray: Float32Array, width: number, height: number, kind: ReceiptLook['dither']) {
  const bits = dither(gray, width, height, kind)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(width, height)
  const rows: Uint8Array[] = []
  for (let y = 0; y < height; y += 1) {
    const row = new Uint8Array(width / 8)
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x
      const black = bits[i] === 1
      if (black) row[x >> 3] |= 0x80 >> (x & 7)
      const v = black ? 0 : 255
      image.data[i * 4] = v
      image.data[i * 4 + 1] = v
      image.data[i * 4 + 2] = v
      image.data[i * 4 + 3] = 255
    }
    rows.push(row)
  }
  ctx.putImageData(image, 0, 0)
  return { canvas, rows }
}

// ---------------------------------------------------------------- printing

/* eslint-disable @typescript-eslint/no-explicit-any */
type Bt = any

const SERVICE = '0000ff00-0000-1000-8000-00805f9b34fb'
const WRITE = '0000ff02-0000-1000-8000-00805f9b34fb'
const NOTIFY = '0000ff01-0000-1000-8000-00805f9b34fb'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function canPrintReceipts(): boolean {
  return typeof navigator !== 'undefined' && !!(navigator as Bt).bluetooth
}

let device: Bt | null = null
let writer: Bt | null = null
// the printer says how many packets it has room for: "01 05" when you connect,
// then "01 01" each time it has finished with one. once those messages have
// been seen, a packet only goes out when there is room for it, so the printer's
// memory never overflows (which made it stop halfway through a receipt)
let credits = 0
let creditMode = false
const creditWaiters: (() => void)[] = []

function onNotify(event: Bt) {
  const value: DataView = event.target.value
  if (value.byteLength === 2 && value.getUint8(0) === 0x01) {
    creditMode = true
    credits += value.getUint8(1)
    while (credits > 0 && creditWaiters.length) creditWaiters.shift()?.()
  }
}

async function waitForRoom() {
  if (!creditMode) return
  if (credits <= 0) {
    // if the printer stays quiet for 3 seconds, carry on anyway
    await Promise.race([new Promise<void>((resolve) => creditWaiters.push(resolve)), sleep(3000)])
  }
  credits = Math.max(0, credits - 1)
}

// call this first thing after a tap: the browser only shows its list of
// bluetooth devices straight after the tap, not seconds later
// whether the printer is paired and connected, for the printer button
type PrinterState = 'none' | 'connecting' | 'ready' | 'lost'
let printerState: PrinterState = 'none'
const listeners = new Set<(state: PrinterState) => void>()
function setPrinterState(state: PrinterState) {
  printerState = state
  listeners.forEach((listen) => listen(state))
}
export function getPrinterState(): PrinterState {
  return printerState
}
export function onPrinterState(listen: (state: PrinterState) => void): () => void {
  listeners.add(listen)
  return () => listeners.delete(listen)
}

function remember(chosen: Bt) {
  device = chosen
  device.addEventListener('gattserverdisconnected', () => {
    // a printer that was swapped out on purpose stays forgotten
    if (device !== chosen) return
    writer = null
    setPrinterState('lost')
    // a printer that dozed off or was out of reach for a moment: try to get
    // it back without anyone having to choose it again
    // try every few seconds for about a minute: the printer may be busy with
    // another page for a moment, or just waking up
    let tries = 0
    const retry = () => {
      if (printerState !== 'lost' || tries >= 12) return
      tries += 1
      void connectPrinter().catch(() => {
        setPrinterState('lost')
        window.setTimeout(retry, 5000)
      })
    }
    window.setTimeout(retry, 1500)
  })
}

// after a reload: a browser that keeps bluetooth permissions (bluefy's
// "background connections" switch, chrome with persistent permissions) may
// still know the printer. this is tried once when the page opens, never on a
// tap: anything awaited before the device list makes the browser refuse to
// show the list for that tap
let restoring = false
export async function restorePrinter(): Promise<void> {
  const nav = navigator as Bt
  if (restoring || device || !nav.bluetooth || typeof nav.bluetooth.getDevices !== 'function') return
  restoring = true
  try {
    const known: Bt[] = await nav.bluetooth.getDevices()
    const printer = known.find((item) => (item.name ?? '').toUpperCase().startsWith('CRAFTS'))
    if (!printer || device) return
    remember(printer)
    setPrinterState('connecting')
    await openConnection()
    setPrinterState('ready')
  } catch {
    // not supported, or the printer is off: the button asks as usual
    forgetPrinter()
  } finally {
    restoring = false
  }
}

// forget the chosen printer, so the next connect shows the list of devices
// again. call it straight from a tap, followed by connectPrinter()
export function forgetPrinter() {
  try {
    device?.gatt?.disconnect()
  } catch {
    // already gone
  }
  device = null
  writer = null
  setPrinterState('none')
}

// the printer is chosen once. after that it is kept for as long as the page is
// open (the booth no longer reloads the page when going to the gallery), and
// it is reconnected by itself. browsers that remember allowed devices between
// visits (chrome with persistent bluetooth permissions) find it without asking
export async function connectPrinter(): Promise<void> {
  const nav = navigator as Bt
  if (!nav.bluetooth) throw new Error('deze browser kan geen bluetooth (gebruik Chrome op Android of laptop, of de Bluefy-app op iPad)')
  // no remembered device: the same list of every nearby bluetooth device as on
  // the printer test page, to pick the printer from
  if (!device) remember(await ask(nav))
  if (writer && device.gatt.connected) {
    setPrinterState('ready')
    return
  }
  setPrinterState('connecting')
  try {
    await openConnection()
  } catch (error) {
    // the printer would not answer: forget it, so the next tap shows the list
    // again instead of getting stuck on a printer that will not connect
    forgetPrinter()
    setPrinterState('lost')
    throw error
  }
  setPrinterState('ready')
}

// every nearby device, exactly as the printer test page asks for them
const TEST_PAGE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ae3a-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
]
// normally only devices whose name starts with crafts; the whole list is the
// fallback in case a browser hides the printer's name
let showAll = false
export function showAllDevicesNextTime() {
  showAll = true
}
function ask(nav: Bt): Promise<Bt> {
  const all = showAll
  showAll = false
  return nav.bluetooth.requestDevice(
    all
      ? { acceptAllDevices: true, optionalServices: TEST_PAGE_SERVICES }
      : { filters: [{ namePrefix: 'CRAFTS' }, { namePrefix: 'Crafts' }], optionalServices: TEST_PAGE_SERVICES },
  )
}

async function openConnection() {
  const server = await device.gatt.connect()
  const service = await server.getPrimaryService(SERVICE)
  writer = await service.getCharacteristic(WRITE)
  credits = 0
  creditMode = false
  for (const uuid of [NOTIFY, '0000ff03-0000-1000-8000-00805f9b34fb']) {
    try {
      const notify = await service.getCharacteristic(uuid)
      notify.addEventListener('characteristicvaluechanged', onNotify)
      await notify.startNotifications()
    } catch {
      // the acknowledgements are only nice to have
    }
  }
  await sleep(300)
}

async function writeOnce(part: Uint8Array) {
  // when the printer reports its room, there is no need to wait for each
  // packet's receipt as well: that waiting is what made sending slow
  if (creditMode && writer.properties.writeWithoutResponse) await writer.writeValueWithoutResponse(part)
  else if (writer.properties.write) await writer.writeValue(part)
  else {
    await writer.writeValueWithoutResponse(part)
    await sleep(20)
  }
}

// writes that wait for the printer's acknowledgement, in pieces of 100 bytes:
// the size that worked in the printer test. bigger pieces do not fit one
// bluetooth packet on this printer and are refused
async function send(bytes: Uint8Array, chunk = 100, onSent?: (sent: number) => void) {
  for (let at = 0; at < bytes.length; at += chunk) {
    const part = bytes.slice(at, at + chunk)
    await waitForRoom()
    try {
      await writeOnce(part)
    } catch (error) {
      // a busy printer sometimes refuses one write; give it a moment, once
      await sleep(400)
      if (!device?.gatt?.connected) throw error
      await writeOnce(part)
    }
    // report about every 4 kB, so the screen can follow along
    if (onSent && ((at / chunk) % 40 === 39 || at + chunk >= bytes.length)) onSent(Math.min(at + chunk, bytes.length))
  }
}

// the sequence that printed in the printer test (test A): wake, enable, the
// picture as GS v 0 raster blocks, feed, done
export async function printReceipt(
  rows: Uint8Array[],
  progress?: (step: string, fraction?: number) => void,
  density: number = getPrintSettings().density,
): Promise<void> {
  progress?.('printer zoeken')
  await connectPrinter()
  progress?.(creditMode ? `verbonden, printer meldt ruimte (${credits})` : 'verbonden, versturen')
  const bytesPerRow = rows[0].length
  await send(new Uint8Array(12))
  await sleep(80)
  await send(new Uint8Array([0x10, 0xff, 0xf1, 0x03]))
  await sleep(120)
  // the heat setting, in the same place as the luck jingle d1 drivers send it
  await send(new Uint8Array([0x10, 0xff, 0x10, 0x00, Math.max(0, Math.min(2, density))]))
  await sleep(120)
  // the whole picture as one raster command, sent without pauses: every pause
  // stops the print head, and each stop left a white line and a little jog
  // in the print. the printer's room messages keep its memory from overflowing
  const header = new Uint8Array([0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, rows.length & 0xff, rows.length >> 8])
  const body = new Uint8Array(header.length + rows.length * bytesPerRow)
  body.set(header, 0)
  rows.forEach((row, index) => body.set(row, header.length + index * bytesPerRow))
  const total = body.length
  await send(body, 100, (sent) => progress?.(`regels ${Math.round((sent / total) * rows.length)} van ${rows.length}`, sent / total))
  await sleep(150)
  // just enough paper after the print to tear it off past the strip: 88 dots
  // is 11 mm at 8 dots per mm (it was 20 mm, which left too much white)
  await send(new Uint8Array([0x1b, 0x4a, 0x58]))
  await sleep(300)
  await send(new Uint8Array([0x10, 0xff, 0xf1, 0x45]))
  progress?.('klaar')
}

// a line of plain text as receipt rows, to label test prints
export function textRows(text: string, height = 44): Uint8Array[] {
  const canvas = document.createElement('canvas')
  canvas.width = RECEIPT_WIDTH
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, RECEIPT_WIDTH, height)
  ctx.fillStyle = '#000'
  ctx.font = '700 26px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, RECEIPT_WIDTH / 2, height / 2, RECEIPT_WIDTH - 10)
  const data = ctx.getImageData(0, 0, RECEIPT_WIDTH, height).data
  const rows: Uint8Array[] = []
  for (let y = 0; y < height; y += 1) {
    const row = new Uint8Array(RECEIPT_WIDTH / 8)
    for (let x = 0; x < RECEIPT_WIDTH; x += 1) if (data[(y * RECEIPT_WIDTH + x) * 4] < 128) row[x >> 3] |= 0x80 >> (x & 7)
    rows.push(row)
  }
  return rows
}

// the receipt as it will look on paper, for the screen: each printed dot
// spreads a little into the paper around it, so the white next to black dots
// is shaded. without this the screen preview looks paler than the real print
export function inkPreview(receipt: HTMLCanvasElement): string {
  const { width, height } = receipt
  const source = receipt.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const out = ctx.createImageData(width, height)
  const black = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && source.data[(y * width + x) * 4] < 128 ? 1 : 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      let value = 255
      if (black(x, y)) value = 20
      else value = 255 - 38 * (black(x - 1, y) + black(x + 1, y) + black(x, y - 1) + black(x, y + 1))
      out.data[i] = out.data[i + 1] = out.data[i + 2] = value
      out.data[i + 3] = 255
    }
  }
  ctx.putImageData(out, 0, 0)
  return canvas.toDataURL()
}
