import { useRef, useState } from 'react'
import { DEFAULT_DENSITY, RECEIPT_LAYOUTS, RECEIPT_WIDTH, ReceiptLayout, ReceiptLook, connectPrinter, printReceipt, renderReceiptStrip, textRows } from '../lib/receipt'
import { loadFrames } from '../lib/assets'
import { FILTERS } from '../lib/filters'

// a test bench for the little bluetooth thermal printer: it tries the few
// protocols these printers are known to speak and logs what the printer says
// back, so we can find out which one this printer understands.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Bt = any

const SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ae3a-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
]

// the write characteristic we prefer for each service, best first
const WRITE_PREFERENCE = [
  '00002af1-0000-1000-8000-00805f9b34fb',
  '0000ff02-0000-1000-8000-00805f9b34fb',
  '0000ae01-0000-1000-8000-00805f9b34fb',
  '0000ae3b-0000-1000-8000-00805f9b34fb',
]

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ')

// a test picture: a border, a big "26 ♥ 60" and some stripes, as 1-bit rows
function testBitmap(widthPx: number, heightPx = 220): { rows: Uint8Array[]; width: number } {
  const canvas = document.createElement('canvas')
  canvas.width = widthPx
  canvas.height = heightPx
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, widthPx, heightPx)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, widthPx, 6)
  ctx.fillRect(0, heightPx - 6, widthPx, 6)
  ctx.fillRect(0, 0, 6, heightPx)
  ctx.fillRect(widthPx - 6, 0, 6, heightPx)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `bold ${Math.round(widthPx / 5)}px sans-serif`
  ctx.fillText('26 ♥ 60', widthPx / 2, heightPx * 0.42)
  ctx.font = `bold ${Math.round(widthPx / 14)}px sans-serif`
  ctx.fillText('Femke & Tom', widthPx / 2, heightPx * 0.78)
  const data = ctx.getImageData(0, 0, widthPx, heightPx).data
  const bytesPerRow = widthPx / 8
  const rows: Uint8Array[] = []
  for (let y = 0; y < heightPx; y += 1) {
    const row = new Uint8Array(bytesPerRow)
    for (let x = 0; x < widthPx; x += 1) {
      const i = (y * widthPx + x) * 4
      if (data[i] < 128) row[x >> 3] |= 0x80 >> (x & 7)
    }
    rows.push(row)
  }
  return { rows, width: widthPx }
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

function rasterGsv0(rows: Uint8Array[], bytesPerRow: number): Uint8Array {
  const header = new Uint8Array([0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, rows.length & 0xff, rows.length >> 8])
  return concat([header, ...rows])
}

// --- the "cat printer" protocol (51 78 ... crc ff) -----------------------
const CRC8 = (() => {
  const table = new Uint8Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let j = 0; j < 8; j += 1) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff
    table[i] = c
  }
  return table
})()

function catCommand(cmd: number, data: number[] | Uint8Array): Uint8Array {
  const body = Array.from(data)
  let crc = 0
  for (const b of body) crc = CRC8[(crc ^ b) & 0xff]
  return new Uint8Array([0x51, 0x78, cmd, 0x00, body.length & 0xff, body.length >> 8, ...body, crc, 0xff])
}

function reverseBits(b: number): number {
  let r = 0
  for (let i = 0; i < 8; i += 1) r |= ((b >> i) & 1) << (7 - i)
  return r
}

// printer rows as a picture, for the preview on this page
function rowsToImage(rows: Uint8Array[]): string {
  const width = rows[0].length * 8
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = rows.length
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(width, rows.length)
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x += 1) {
      const v = row[x >> 3] & (0x80 >> (x & 7)) ? 0 : 255
      const i = (y * width + x) * 4
      image.data[i] = image.data[i + 1] = image.data[i + 2] = v
      image.data[i + 3] = 255
    }
  })
  ctx.putImageData(image, 0, 0)
  return canvas.toDataURL()
}


// ---- decorations to stick on the photobooth box, printed on receipt paper ----

type DecorationKind = 'banner' | 'zijkant' | 'zowerkthet' | 'kijkhier_rechts' | 'kijkhier_links' | 'film' | 'lampjes'

export const DECORATIONS: { id: DecorationKind; label: string; length: number }[] = [
  { id: 'banner', label: 'Banner onder het venster (PHOTOBOOTH)', length: 20 },
  { id: 'zijkant', label: 'Zijkant van de doos (over het logo, 2× printen)', length: 28 },
  { id: 'kijkhier_rechts', label: 'Kijk hier, pijl naar rechts (links van de camera)', length: 7 },
  { id: 'kijkhier_links', label: 'Kijk hier, pijl naar links (rechts van de camera)', length: 7 },
  { id: 'zowerkthet', label: 'Zo werkt het (rechts van de camera)', length: 8 },
  { id: 'film', label: 'Filmstroken voor de zijkanten (2 naast elkaar)', length: 24 },
  { id: 'lampjes', label: 'Lampjesranden voor de zijkanten (2 naast elkaar)', length: 24 },
]

// a canvas the receipt's width, so many cm long (8 dots per mm)
function decorationCanvas(lengthCm: number) {
  const canvas = document.createElement('canvas')
  canvas.width = RECEIPT_WIDTH
  canvas.height = Math.round(lengthCm * 80)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  return { canvas, ctx }
}

// draw lying down: x along the paper, y across it (0..384), so the paper is
// stuck on sideways and reads left to right
function lyingDown(ctx: CanvasRenderingContext2D, draw: (c: CanvasRenderingContext2D, length: number) => void) {
  const length = ctx.canvas.height
  ctx.save()
  ctx.translate(RECEIPT_WIDTH, 0)
  ctx.rotate(Math.PI / 2)
  draw(ctx, length)
  ctx.restore()
}

function bulb(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.lineWidth = Math.max(3, r * 0.3); c.strokeStyle = '#000'; c.stroke()
  c.beginPath(); c.arc(x, y, r * 0.38, 0, Math.PI * 2); c.fillStyle = '#000'; c.fill()
}

function fitFont(c: CanvasRenderingContext2D, text: string, font: (size: number) => string, start: number, maxWidth: number) {
  let size = start
  c.font = font(size)
  while (c.measureText(text).width > maxWidth && size > 10) { size -= 2; c.font = font(size) }
  return size
}

function arrow(c: CanvasRenderingContext2D, x0: number, x1: number, y: number, width: number) {
  const dir = Math.sign(x1 - x0)
  c.lineWidth = width; c.lineCap = 'round'; c.strokeStyle = '#000'
  c.beginPath(); c.moveTo(x0, y); c.lineTo(x1 - dir * width, y); c.stroke()
  c.beginPath(); c.moveTo(x1, y); c.lineTo(x1 - dir * width * 3.2, y - width * 2.4); c.lineTo(x1 - dir * width * 3.2, y + width * 2.4); c.closePath(); c.fillStyle = '#000'; c.fill()
}

export async function decorationRows(kind: DecorationKind, lengthCm: number): Promise<Uint8Array[]> {
  await document.fonts.load('64px Norican').catch(() => undefined)
  const { canvas, ctx } = decorationCanvas(lengthCm)
  const bold = (size: number) => `900 ${size}px "Arial Black", system-ui, sans-serif`
  const script = (size: number) => `${size}px Norican, cursive`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  if (kind === 'banner') {
    lyingDown(ctx, (c, L) => {
      // a marquee: a frame with light bulbs, the word and the names
      c.lineWidth = 5; c.strokeStyle = '#000'
      c.beginPath(); c.roundRect(14, 14, L - 28, 356, 26); c.stroke()
      const count = Math.max(4, Math.floor((L - 80) / 46))
      for (let i = 0; i <= count; i += 1) {
        const x = 40 + ((L - 80) * i) / count
        bulb(c, x, 40, 11); bulb(c, x, 344, 11)
      }
      c.fillStyle = '#000'
      const size = fitFont(c, 'PHOTOBOOTH', bold, 120, L - 140)
      c.fillText('PHOTOBOOTH', L / 2, 172 - (120 - size) * 0.15)
      fitFont(c, 'Femke 26 & Tom 60', script, 72, L - 160)
      c.fillText('Femke 26 & Tom 60', L / 2, 270)
    })
  } else if (kind === 'zijkant') {
    lyingDown(ctx, (c, L) => {
      // a long marquee for the side, over the shoebox's logo: bulbs along both
      // edges, the word, and the names with the date
      c.lineWidth = 5; c.strokeStyle = '#000'
      c.beginPath(); c.roundRect(14, 14, L - 28, 356, 26); c.stroke()
      const count = Math.max(4, Math.floor((L - 80) / 46))
      for (let i = 0; i <= count; i += 1) {
        const x = 40 + ((L - 80) * i) / count
        bulb(c, x, 40, 11); bulb(c, x, 344, 11)
      }
      c.fillStyle = '#000'
      const size = fitFont(c, '★ PHOTOBOOTH ★', bold, 110, L - 120)
      c.fillText('★ PHOTOBOOTH ★', L / 2, 165 - (110 - size) * 0.15)
      fitFont(c, 'Femke 26 & Tom 60 · 2 januari 2027', script, 64, L - 140)
      c.fillText('Femke 26 & Tom 60 · 2 januari 2027', L / 2, 268)
    })
  } else if (kind === 'zowerkthet') {
    // the five steps for guests, small enough for the margin above the window:
    // within the middle 3.2 cm, trimmed along the dashed lines
    lyingDown(ctx, (c, L) => {
      const sans = (size: number, weight = 700) => `${weight} ${size}px system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif`
      c.fillStyle = '#000'
      c.font = sans(34, 900)
      c.fillText('ZO WERKT HET', L / 2, 98)
      const steps = ['Tik op het scherm', 'Kijk in de camera', 'Poseer 4 keer', 'Kies je lijst', 'Scheur je bonnetje af', 'Scan de QR-code\nen bewaar hem op je telefoon']
      const column = (L - 40) / 2
      steps.forEach((step, i) => {
        const col = i < 3 ? 0 : 1
        const row = i < 3 ? i : i - 3
        const x = 20 + col * column
        const y = 152 + row * 54
        c.beginPath(); c.arc(x + 18, y, 17, 0, Math.PI * 2); c.lineWidth = 3; c.strokeStyle = '#000'; c.stroke()
        c.textAlign = 'center'; c.font = sans(22, 800); c.fillText(String(i + 1), x + 18, y + 1)
        c.textAlign = 'left'
        const lines = step.split('\n')
        const size = Math.min(...lines.map((line) => fitFont(c, line, (z) => sans(z, 700), lines.length > 1 ? 22 : 26, column - 52)))
        c.font = sans(size, 700)
        lines.forEach((line, k) => c.fillText(line, x + 44, y + 1 + (k - (lines.length - 1) / 2) * (size + 3)))
      })
      c.textAlign = 'center'
      c.setLineDash([12, 12]); c.lineWidth = 2
      c.beginPath(); c.moveTo(0, 64); c.lineTo(L, 64); c.moveTo(0, 320); c.lineTo(L, 320); c.stroke()
      c.setLineDash([])
    })
  } else if (kind === 'kijkhier_rechts' || kind === 'kijkhier_links') {
    // fits the margin above the window: keep it within the middle 3.2 cm
    lyingDown(ctx, (c, L) => {
      const right = kind === 'kijkhier_rechts'
      c.fillStyle = '#000'
      const textX = right ? L * 0.4 : L * 0.6
      fitFont(c, 'kijk hier!', script, 96, L * 0.62)
      c.fillText('kijk hier!', textX, 170)
      const a0 = right ? L * 0.6 : L * 0.4
      const a1 = right ? L * 0.6 + Math.min(L * 0.32, 180) : L * 0.4 - Math.min(L * 0.32, 180)
      const tip = right ? Math.max(a0, a1) : Math.min(a0, a1)
      arrow(c, right ? L * 0.66 : L * 0.34, right ? Math.min(tip, L - 30) : Math.max(tip, 30), 250, 10)
      c.setLineDash([12, 12]); c.lineWidth = 2
      c.beginPath(); c.moveTo(0, 64); c.lineTo(L, 64); c.moveTo(0, 320); c.lineTo(L, 320); c.stroke()
      c.setLineDash([])
    })
  } else if (kind === 'film') {
    // two film strips side by side: cut along the dashed line in the middle
    const H = canvas.height
    for (const [x0, holesX] of [[16, 22], [208, 346]] as const) {
      ctx.fillStyle = '#000'
      ctx.fillRect(x0, 0, 160, H)
      ctx.fillStyle = '#fff'
      for (let y = 18; y < H - 30; y += 56) { ctx.beginPath(); ctx.roundRect(holesX, y, 16, 26, 4); ctx.fill() }
      const frameX = x0 === 16 ? 52 : 222
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3
      for (let y = 20; y < H - 150; y += 170) { ctx.beginPath(); ctx.roundRect(frameX, y, 110, 150, 6); ctx.stroke() }
    }
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.setLineDash([10, 10])
    ctx.beginPath(); ctx.moveTo(192, 0); ctx.lineTo(192, H); ctx.stroke(); ctx.setLineDash([])
  } else if (kind === 'lampjes') {
    // two columns of marquee bulbs, like the app's start screen
    const H = canvas.height
    for (const x of [96, 288]) {
      ctx.lineWidth = 4; ctx.strokeStyle = '#000'
      ctx.beginPath(); ctx.moveTo(x - 46, 10); ctx.lineTo(x - 46, H - 10); ctx.moveTo(x + 46, 10); ctx.lineTo(x + 46, H - 10); ctx.stroke()
      for (let y = 50; y < H - 30; y += 80) bulb(ctx, x, y, 24)
    }
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.setLineDash([10, 10])
    ctx.beginPath(); ctx.moveTo(192, 0); ctx.lineTo(192, H); ctx.stroke(); ctx.setLineDash([])
  }

  const data = ctx.getImageData(0, 0, RECEIPT_WIDTH, canvas.height).data
  const rows: Uint8Array[] = []
  for (let y = 0; y < canvas.height; y += 1) {
    const row = new Uint8Array(RECEIPT_WIDTH / 8)
    for (let x = 0; x < RECEIPT_WIDTH; x += 1) if (data[(y * RECEIPT_WIDTH + x) * 4] < 128) row[x >> 3] |= 0x80 >> (x & 7)
    rows.push(row)
  }
  return rows
}

export function PrinterTest() {
  const [log, setLog] = useState<string[]>([])
  const [width, setWidth] = useState(384)
  const [busy, setBusy] = useState(false)
  const [small, setSmall] = useState(true)
  const deviceRef = useRef<Bt | null>(null)
  const writeRef = useRef<Bt | null>(null)
  const repliesRef = useRef<Uint8Array[]>([])

  const say = (line: string) => setLog((current) => [...current, line])

  async function connect() {
    setLog([])
    const nav = navigator as Bt
    if (!nav.bluetooth) {
      say('Deze browser kan geen bluetooth. Gebruik Chrome op een laptop of Android-telefoon.')
      return
    }
    try {
      const device = await nav.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES })
      deviceRef.current = device
      say(`Gekozen: ${device.name ?? '(geen naam)'}`)
      device.addEventListener('gattserverdisconnected', () => say('!! verbinding met de printer is weg (printer uit?)'))
      const server = await device.gatt.connect()
      const services = await server.getPrimaryServices()
      let best: Bt | null = null
      let bestRank = 99
      for (const service of services) {
        say(`service ${service.uuid}`)
        const chars = await service.getCharacteristics()
        for (const ch of chars) {
          const p = ch.properties
          const flags = [p.write && 'write', p.writeWithoutResponse && 'writeNR', p.notify && 'notify'].filter(Boolean).join(',')
          say(`   char ${ch.uuid} [${flags}]`)
          if (p.notify) {
            try {
              await ch.startNotifications()
              ch.addEventListener('characteristicvaluechanged', (event: Bt) => {
                const value = new Uint8Array(event.target.value.buffer)
                repliesRef.current.push(value)
                const text = new TextDecoder().decode(value).replace(/[^\x20-\x7e|]/g, '.')
                say(`   ← ${hex(value)}   "${text}"`)
              })
            } catch {
              // some notify characteristics refuse; that is fine
            }
          }
          if (p.write || p.writeWithoutResponse) {
            const rank = WRITE_PREFERENCE.indexOf(ch.uuid)
            const score = rank === -1 ? 50 : rank
            if (score < bestRank) {
              best = ch
              bestRank = score
            }
          }
        }
      }
      writeRef.current = best
      say(best ? `Schrijven via ${best.uuid}` : 'Geen schrijfbaar kanaal gevonden.')
    } catch (error) {
      say(`Verbinden mislukt: ${String(error)}`)
    }
  }

  // small chunks with a pause and, where the printer allows it, a write that
  // waits for the printer's acknowledgement: a cheap printer that is flooded
  // faster than it prints tends to reset itself, which looks like switching off
  async function send(bytes: Uint8Array, step = '', chunk = 100, pause = 40) {
    const ch = writeRef.current
    if (!ch) throw new Error('niet verbonden')
    if (step) say(`→ ${step} (${bytes.length} bytes${bytes.length <= 16 ? `: ${hex(bytes)}` : ''})`)
    for (let at = 0; at < bytes.length; at += chunk) {
      const part = bytes.slice(at, at + chunk)
      if (ch.properties.write) await ch.writeValue(part)
      else await ch.writeValueWithoutResponse(part)
      if (pause) await sleep(pause)
    }
  }

  async function run(label: string, steps: () => Promise<void>) {
    setBusy(true)
    say(`— ${label} —`)
    try {
      await steps()
      say(`${label}: verstuurd. Kwam er iets uit de printer?`)
    } catch (error) {
      say(`${label}: fout ${String(error)}`)
    } finally {
      setBusy(false)
    }
  }

  const info = () =>
    run('Info', async () => {
      await send(new Uint8Array([0x10, 0xff, 0x70]), 'alle info')
      await sleep(800)
      await send(new Uint8Array([0x10, 0xff, 0x20, 0xf0]), 'model')
      await sleep(800)
      await send(new Uint8Array([0x10, 0xff, 0x40]), 'status')
      await sleep(800)
    })

  // the luck jingle / lujiang family: enable 10 ff f1 03, stop 10 ff f1 45
  const lujiang = (enable: number[], stop: number[], name: string) =>
    run(name, async () => {
      const { rows } = testBitmap(width, small ? 48 : 220)
      await send(new Uint8Array(12), 'wakker maken')
      await sleep(100)
      await send(new Uint8Array(enable), 'printen aan')
      await sleep(150)
      await send(rasterGsv0(rows, width / 8), 'plaatje')
      await sleep(800)
      await send(new Uint8Array([0x1b, 0x4a, 0x60]), 'papier door')
      await sleep(500)
      await send(new Uint8Array(stop), 'printen klaar')
      await sleep(2000)
    })

  // the smallest possible thing: just feed some blank paper
  const feed = () =>
    run('Papier doorvoeren', async () => {
      await send(new Uint8Array([0x1b, 0x4a, 0x60]), 'ESC J (papier door)')
      await sleep(1500)
      await send(new Uint8Array([0x10, 0x0c]), '10 0C (papier door, variant)')
      await sleep(1500)
    })

  // plain esc/pos: init, raster, feed
  const escpos = () =>
    run('Test C (ESC/POS)', async () => {
      const { rows } = testBitmap(width, small ? 48 : 220)
      await send(new Uint8Array([0x1b, 0x40]), 'ESC @ (reset)')
      await send(rasterGsv0(rows, width / 8), 'plaatje')
      await send(new Uint8Array([0x1b, 0x64, 0x04]), 'papier door')
      await sleep(1500)
    })

  // the "cat printer" family
  const cat = () =>
    run('Test D (cat printer)', async () => {
      const { rows } = testBitmap(width, small ? 48 : 220)
      say('→ cat printer: start')
      await send(catCommand(0xa3, [0x00]))
      await send(catCommand(0xa4, [0x33]))
      await send(catCommand(0xaf, [0x10, 0x2e]))
      await send(catCommand(0xbe, [0x00]))
      await send(catCommand(0xbd, [0x23]))
      await send(catCommand(0xa6, [0xaa, 0x55, 0x17, 0x38, 0x44, 0x5f, 0x5f, 0x5f, 0x44, 0x38, 0x2c]))
      for (const row of rows) {
        await send(catCommand(0xa2, Array.from(row, reverseBits)), '', 100, 8)
      }
      await send(catCommand(0xa1, [0x60, 0x00]))
      await send(catCommand(0xa6, [0xaa, 0x55, 0x17, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x17]))
      await sleep(1500)
    })

  // the real receipt from the booth, with four made-up photos, through the same
  // code the booth button uses
  const [preview, setPreview] = useState<string | null>(null)
  const [frameChoice, setFrameChoice] = useState('confetti')
  const [ditherChoice, setDitherChoice] = useState<ReceiptLook['dither']>('floyd')
  const [useCamera, setUseCamera] = useState(true)
  const [layoutChoice, setLayoutChoice] = useState<ReceiptLayout>('lijst')
  const [decoration, setDecoration] = useState<DecorationKind>('banner')
  const [decorationLength, setDecorationLength] = useState(20)

  // print one decoration for the box; connect first, on the tap itself
  async function printDecoration(printIt: boolean) {
    setBusy(true)
    let connected = false
    if (printIt) {
      try {
        await connectPrinter()
        connected = true
      } catch (error) {
        say(`→ geen printer: ${String(error)}`)
      }
    }
    try {
      const rows = await decorationRows(decoration, decorationLength)
      setPreview(rowsToImage(rows))
      say(`Versiering: ${decorationLength} cm, ${rows.length} regels`)
      if (connected) {
        await printReceipt(rows, (step) => say(`→ ${step}`))
        say('Versiering verstuurd.')
      }
    } catch (error) {
      say(`Versiering: fout ${String(error)}`)
    } finally {
      setBusy(false)
    }
  }

  // four photos for the test: from the camera if it works (a real face shows
  // far better how the print looks), otherwise made-up pictures
  async function testShots(): Promise<HTMLCanvasElement[]> {
    if (useCamera && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 1280, height: 960 } })
        const video = document.createElement('video')
        video.muted = true
        video.playsInline = true
        video.srcObject = stream
        await video.play()
        await new Promise((resolve) => setTimeout(resolve, 1200))
        const shots: HTMLCanvasElement[] = []
        for (let index = 0; index < 4; index += 1) {
          const canvas = document.createElement('canvas')
          canvas.width = video.videoWidth || 640
          canvas.height = video.videoHeight || 480
          canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
          shots.push(canvas)
          await new Promise((resolve) => setTimeout(resolve, 700))
        }
        stream.getTracks().forEach((track) => track.stop())
        say('→ foto’s van de camera')
        return shots
      } catch (error) {
        say(`→ camera lukte niet (${String(error)}), nepfoto’s`)
      }
    }
    return [0, 1, 2, 3].map((index) => {
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const ctx = canvas.getContext('2d')!
      const gradient = ctx.createLinearGradient(0, 0, 640, 480)
      gradient.addColorStop(0, ['#f4b', '#4bf', '#fb4', '#4f8'][index])
      gradient.addColorStop(1, '#222')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, 640, 480)
      ctx.fillStyle = '#fde'
      ctx.beginPath()
      ctx.arc(320, 230, 120, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#222'
      ctx.font = 'bold 90px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(String(index + 1), 320, 262)
      return canvas
    })
  }

  async function buildReceipt() {
    const frames = await loadFrames()
    const shots = await testShots()
    const frame = frames.find((item) => item.id === frameChoice) ?? frames[0]
    const { canvas, rows } = await renderReceiptStrip(
      {
        shots,
        frame,
        filter: FILTERS.find((item) => item.id === 'feest') ?? FILTERS[0],
        exposure: 0.52,
        paper: 0,
        stickers: [],
        caption: 'Femke 26 & Tom 60',
        subcaption: 'zaterdag 2 januari 2027',
        captionFace: 'script',
      },
      { dither: ditherChoice, gamma: 0.85 },
      layoutChoice,
    )
    setPreview(canvas.toDataURL())
    say(`→ ${rows.length} regels van ${rows[0].length} bytes`)
    return rows
  }

  async function sampleReceipt() {
    setBusy(true)
    say('— Proefbonnetje —')
    try {
      // the printer first, while the tap still counts; the photos after.
      // without a printer the preview is still made
      let connected = true
      try {
        await connectPrinter()
      } catch (error) {
        connected = false
        say(`→ geen printer: ${String(error)}`)
      }
      const rows = await buildReceipt()
      if (!connected) return
      const started = performance.now()
      await printReceipt(rows, (step) => say(`→ ${step}`), DEFAULT_DENSITY)
      say(`Proefbonnetje verstuurd in ${((performance.now() - started) / 1000).toFixed(1)} s.`)
    } catch (error) {
      say(`Proefbonnetje: fout ${String(error)}`)
    } finally {
      setBusy(false)
    }
  }

  // the decoration of every frame, without photos, one under the other with
  // its name above it: one short receipt to see which lines print too thick
  // or too thin
  async function allDecorations() {
    setBusy(true)
    say('— Alle versieringen —')
    try {
      let connected = true
      try {
        await connectPrinter()
      } catch (error) {
        connected = false
        say(`→ geen printer: ${String(error)}`)
      }
      const frames = await loadFrames()
      const shots = await testShots()
      const all: Uint8Array[] = []
      const blank = () => new Uint8Array(RECEIPT_WIDTH / 8)
      for (const frame of frames) {
        const { rows } = await renderReceiptStrip(
          {
            shots,
            frame,
            filter: FILTERS.find((item) => item.id === 'feest') ?? FILTERS[0],
            exposure: 0.52,
            paper: 0,
            stickers: [],
            caption: 'Femke 26 & Tom 60',
            subcaption: 'zaterdag 2 januari 2027',
            captionFace: 'script',
          },
          { dither: ditherChoice, gamma: 0.85 },
          'lijst',
          true,
        )
        all.push(...textRows(frame.name ?? frame.id, 36), ...rows)
        for (let i = 0; i < 40; i += 1) all.push(blank())
        say(`→ ${frame.name ?? frame.id}: ${rows.length} regels`)
      }
      setPreview(rowsToImage(all))
      say(`→ samen ${all.length} regels, ongeveer ${Math.round(all.length / 80)} cm`)
      if (!connected) return
      await printReceipt(all, (step) => say(`→ ${step}`))
      say('Alle versieringen verstuurd.')
    } catch (error) {
      say(`Alle versieringen: fout ${String(error)}`)
    } finally {
      setBusy(false)
    }
  }

  // the same receipt three times, at the printer's three heat settings, each
  // with its name printed on top, so they can be laid side by side
  async function densityRow() {
    setBusy(true)
    say('— Drie dichtheden —')
    try {
      // the printer first, while the tap still counts; the photos after
      await connectPrinter()
      const rows = await buildReceipt()
      const names = ['1 licht', '2 normaal', '3 donker']
      for (let density = 0; density <= 2; density += 1) {
        const started = performance.now()
        await printReceipt([...textRows(names[density]), ...rows], (step) => say(`→ ${names[density]}: ${step}`), density)
        say(`${names[density]} verstuurd in ${((performance.now() - started) / 1000).toFixed(1)} s.`)
        await new Promise((resolve) => setTimeout(resolve, 1500))
      }
    } catch (error) {
      say(`Drie dichtheden: fout ${String(error)}`)
    } finally {
      setBusy(false)
    }
  }

  function copyLog() {
    void navigator.clipboard?.writeText(log.join('\n'))
  }

  return (
    <div style={{ padding: 20, fontFamily: 'system-ui, sans-serif', maxWidth: 720, margin: '0 auto', overflowY: 'auto', height: '100%' }}>
      <h2 style={{ marginTop: 0 }}>Printertest</h2>
      <p>
        Zet de printer aan (niet verbonden met de app op je telefoon). Tik op <b>Verbinden</b>, kies de printer,
        tik op <b>Info</b>, dan <b>Papier door</b>, en daarna één voor één op de tests. Gaat de printer uit,
        zet hem weer aan en tik opnieuw op <b>Verbinden</b> voor de volgende test. Stuur daarna het log.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <button onClick={connect} disabled={busy}>Verbinden</button>
        <button onClick={info} disabled={busy}>Info</button>
        <button onClick={feed} disabled={busy}>Papier door</button>
        <button onClick={() => lujiang([0x10, 0xff, 0xf1, 0x03], [0x10, 0xff, 0xf1, 0x45], 'Test A (Luck)')} disabled={busy}>
          Test A
        </button>
        <button onClick={() => lujiang([0x10, 0xff, 0xfe, 0x01], [0x10, 0xff, 0xfe, 0x45], 'Test B (AiYin)')} disabled={busy}>
          Test B
        </button>
        <button onClick={escpos} disabled={busy}>Test C</button>
        <button onClick={cat} disabled={busy}>Test D</button>
        <label>
          breedte{' '}
          <select value={width} onChange={(event) => setWidth(Number(event.target.value))}>
            <option value={384}>384 px (58 mm)</option>
            <option value={576}>576 px (80 mm)</option>
            <option value={96}>96 px (labels)</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={small} onChange={(event) => setSmall(event.target.checked)} /> klein plaatje
        </label>
        <select value={frameChoice} onChange={(event) => setFrameChoice(event.target.value)}>
          {['confetti', 'taart', 'cijferballonnen', 'vlaggenlijn', 'bubbels', 'ballonnen', 'feesthoedjes', 'cijferkaarsen'].map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
        <select value={ditherChoice} onChange={(event) => setDitherChoice(event.target.value as ReceiptLook['dither'])}>
          <option value="floyd">Floyd–Steinberg</option>
          <option value="atkinson">Atkinson</option>
        </select>
        <select value={layoutChoice} onChange={(event) => setLayoutChoice(event.target.value as ReceiptLayout)}>
          {RECEIPT_LAYOUTS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={useCamera} onChange={(event) => setUseCamera(event.target.checked)} /> camera
        </label>
        <button onClick={sampleReceipt} disabled={busy}>Proefbonnetje</button>
        <button onClick={densityRow} disabled={busy}>Drie dichtheden</button>
        <button onClick={allDecorations} disabled={busy}>Alle versieringen</button>
      </div>
      <h2>Versiering voor de doos</h2>
      <div>
        <select
          value={decoration}
          onChange={(event) => {
            const choice = DECORATIONS.find((item) => item.id === event.target.value)!
            setDecoration(choice.id)
            setDecorationLength(choice.length)
          }}
        >
          {DECORATIONS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>{' '}
        <label>
          lengte{' '}
          <input type="number" min={4} max={60} step={1} value={decorationLength} style={{ width: 60 }} onChange={(event) => setDecorationLength(Math.max(4, Math.min(60, Number(event.target.value) || 4)))} /> cm
        </label>{' '}
        <button onClick={() => void printDecoration(false)} disabled={busy}>Voorbeeld</button>
        <button onClick={() => void printDecoration(true)} disabled={busy}>Versiering printen</button>
        <button onClick={copyLog}>Log kopiëren</button>
      </div>
      <pre style={{ background: '#111', color: '#9f9', padding: 12, fontSize: 12, whiteSpace: 'pre-wrap', minHeight: 200 }}>
        {log.join('\n') || 'Nog niets…'}
      </pre>
      {preview && <img src={preview} alt="voorbeeld van het bonnetje" style={{ width: 192, border: '1px solid #ccc' }} />}
    </div>
  )
}
