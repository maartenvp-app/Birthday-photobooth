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
        <button onClick={copyLog}>Log kopiëren</button>
      </div>
      <pre style={{ background: '#111', color: '#9f9', padding: 12, fontSize: 12, whiteSpace: 'pre-wrap', minHeight: 200 }}>
        {log.join('\n') || 'Nog niets…'}
      </pre>
      {preview && <img src={preview} alt="voorbeeld van het bonnetje" style={{ width: 192, border: '1px solid #ccc' }} />}
    </div>
  )
}
