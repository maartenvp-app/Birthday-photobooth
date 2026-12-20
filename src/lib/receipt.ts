import { PARTY_DATE } from './config'
import { StripOptions, renderStrip } from './render'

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

// thermal paper only does black or nothing, so the greys become a pattern of
// dots. atkinson dithering keeps faces lighter and crisper than the usual
// floyd–steinberg, which matters on a print this small
function dither(gray: Float32Array, width: number, height: number): Uint8Array {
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

// the strip itself on the receipt, with its frame: the frame is drawn once
// with empty windows and once with the photos, so every dot is known to be
// either frame or photo. the frame is lightened, so a dark frame does not
// turn into a slab of black on the paper, and the photos get their own levels
export async function renderReceiptStrip(options: StripOptions): Promise<{ canvas: HTMLCanvasElement; rows: Uint8Array[] }> {
  const empty = options.shots.map(() => null)
  const [framed, frameOnly] = await Promise.all([renderStrip(options), renderStrip({ ...options, shots: empty })])
  const width = RECEIPT_WIDTH
  const height = Math.round((framed.height * width) / framed.width)

  const scaled = (source: HTMLCanvasElement) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, 0, 0, width, height)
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
  // the outlines of every coloured shape (a pink balloon, a blue present) are
  // found from the colour edges, so light shapes keep a crisp outline too
  const colourAt = (i: number) => [frame[i * 4], frame[i * 4 + 1], frame[i * 4 + 2]]
  const edge = new Uint8Array(width * height)
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x
      if (isPhoto[i] || frame[i * 4 + 3] < 128) continue
      const [r, g, b] = colourAt(i)
      let strongest = 0
      for (const j of [i + 1, i + width]) {
        if (frame[j * 4 + 3] < 128 || isPhoto[j]) continue
        const [r2, g2, b2] = colourAt(j)
        strongest = Math.max(strongest, Math.abs(r - r2) + Math.abs(g - g2) + Math.abs(b - b2))
      }
      if (strongest > 90) edge[i] = 1
    }
  }
  for (let i = 0; i < gray.length; i += 1) {
    if (isPhoto[i]) {
      const stretched = Math.min(1, Math.max(0, (gray[i] - low) / (high - low)))
      gray[i] = 255 * Math.pow(stretched, 0.85)
    } else if (full[i * 4 + 3] >= 128) {
      const tone = darkFrame ? 255 - gray[i] : gray[i]
      if (tone < 120 || edge[i]) gray[i] = 0
      else if (tone > 235) gray[i] = 255
      else gray[i] = 215 + ((tone - 120) / 115) * 40
    }
  }
  const bits = dither(gray, width, height)

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(width, height)
  const bytesPerRow = width / 8
  const rows: Uint8Array[] = []
  for (let y = 0; y < height; y += 1) {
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

async function connectPrinter(): Promise<void> {
  const nav = navigator as Bt
  if (!device) {
    device = await nav.bluetooth.requestDevice({
      filters: [{ namePrefix: 'CRAFTS' }, { services: [SERVICE] }],
      optionalServices: [SERVICE],
    })
    device.addEventListener('gattserverdisconnected', () => {
      writer = null
    })
  }
  if (!writer || !device.gatt.connected) {
    const server = await device.gatt.connect()
    const service = await server.getPrimaryService(SERVICE)
    writer = await service.getCharacteristic(WRITE)
    try {
      const notify = await service.getCharacteristic(NOTIFY)
      await notify.startNotifications()
    } catch {
      // the acknowledgements are only nice to have
    }
  }
}

export function forgetPrinter() {
  try {
    device?.gatt?.disconnect()
  } catch {
    // already gone
  }
  device = null
  writer = null
}

// writes that wait for the printer's acknowledgement, in pieces of 100 bytes:
// the size that worked in the printer test. bigger pieces do not fit one
// bluetooth packet on this printer and are refused
async function send(bytes: Uint8Array, chunk = 100) {
  for (let at = 0; at < bytes.length; at += chunk) {
    const part = bytes.slice(at, at + chunk)
    if (writer.properties.write) await writer.writeValue(part)
    else {
      await writer.writeValueWithoutResponse(part)
      await sleep(20)
    }
  }
}

// the sequence that printed in the printer test (test A): wake, enable, the
// picture as GS v 0 raster blocks, feed, done
export async function printReceipt(rows: Uint8Array[], progress?: (step: string) => void): Promise<void> {
  progress?.('printer zoeken')
  await connectPrinter()
  progress?.('verbonden, versturen')
  const bytesPerRow = rows[0].length
  await send(new Uint8Array(12))
  await sleep(80)
  await send(new Uint8Array([0x10, 0xff, 0xf1, 0x03]))
  await sleep(120)
  // a few hundred rows at a time, so a long receipt never fills the printer's buffer
  const block = 200
  for (let start = 0; start < rows.length; start += block) {
    const part = rows.slice(start, start + block)
    const header = new Uint8Array([0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, part.length & 0xff, part.length >> 8])
    const body = new Uint8Array(header.length + part.length * bytesPerRow)
    body.set(header, 0)
    part.forEach((row, index) => body.set(row, header.length + index * bytesPerRow))
    await send(body)
    progress?.(`regels ${Math.min(start + block, rows.length)} van ${rows.length}`)
    await sleep(150)
  }
  await send(new Uint8Array([0x1b, 0x4a, 0xa0]))
  await sleep(300)
  await send(new Uint8Array([0x10, 0xff, 0xf1, 0x45]))
  progress?.('klaar')
}
