import QRCode from 'qrcode'
import { boothUrl } from './config'

// handing a strip to a guest's own phone: the booth uploads one jpeg, and the
// qr code it shows opens a small page on the guest's phone with that strip on
// it and a way to save it to their photos

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('could not encode the strip'))), 'image/jpeg', 0.9)
  })
}

export type Handoff = { imageUrl: string; pageUrl: string; qr: string }

export class HandoffError extends Error {
  constructor(public reason: 'no-storage' | 'offline' | 'failed') {
    super(reason)
  }
}

export async function handOff(canvas: HTMLCanvasElement): Promise<Handoff> {
  const body = await toJpeg(canvas)
  let response: Response
  try {
    response = await fetch('/api/upload', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body })
  } catch {
    throw new HandoffError('offline')
  }
  if (response.status === 503 || response.status === 404) throw new HandoffError('no-storage')
  if (!response.ok) throw new HandoffError('failed')
  const { id } = (await response.json()) as { id?: string }
  if (!isStripId(id ?? null)) throw new HandoffError('failed')

  const origin = new URL(boothUrl()).origin
  const imageUrl = stripImageUrl(id as string, origin)
  const pageUrl = `${origin}/foto?id=${encodeURIComponent(id as string)}`
  const qr = await QRCode.toDataURL(pageUrl, {
    margin: 1,
    width: 520,
    errorCorrectionLevel: 'M',
    color: { dark: '#2a1424', light: '#ffffff' },
  })
  return { imageUrl, pageUrl, qr }
}

// only strips this booth stored are shown on the guest page: the id must have
// the shape the upload gives it, and the picture always comes from our own api
export function isStripId(id: string | null): id is string {
  return !!id && /^femke26-tom60-[A-Za-z0-9_-]{8,64}$/.test(id)
}

export function stripImageUrl(id: string, origin = window.location.origin, download = false): string {
  return `${origin}/api/strip?id=${encodeURIComponent(id)}${download ? '&download=1' : ''}`
}

// a 10x15 cm (4x6 in) sheet with the strip twice side by side, the way a real
// booth prints: cut down the middle and there is one for each person in it
export async function printStrip(canvas: HTMLCanvasElement): Promise<void> {
  const src = canvas.toDataURL('image/png')
  document.querySelector('.print-sheet')?.remove()
  const sheet = document.createElement('div')
  sheet.className = 'print-sheet'
  for (let copy = 0; copy < 2; copy += 1) {
    const half = document.createElement('div')
    half.className = 'print-half'
    const image = new Image()
    image.src = src
    image.alt = ''
    half.appendChild(image)
    sheet.appendChild(half)
  }
  const cut = document.createElement('div')
  cut.className = 'print-cut'
  sheet.appendChild(cut)
  document.body.appendChild(sheet)
  await Promise.all(Array.from(sheet.querySelectorAll('img')).map((image) => image.decode().catch(() => undefined)))
  const cleanUp = () => {
    sheet.remove()
    window.removeEventListener('afterprint', cleanUp)
  }
  window.addEventListener('afterprint', cleanUp)
  window.print()
}

