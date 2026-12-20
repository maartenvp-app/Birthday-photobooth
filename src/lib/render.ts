import { Frame, loadImage } from './assets'
import { PhotoFilter, cssFilter, developPhoto, supportsCanvasFilter, withExposure } from './filters'
import { layGrain, layHalation, laySpeckle, layVignette, stampCanvas } from './paper'
import {
  DEFAULT_CAPTION_Y,
  DEFAULT_WINDOWS,
  STRIP,
  Window,
  artScale,
  bleedTop,
  drawCover,
  stripHeight,
} from './strip'

export type CaptionFace = 'script' | 'serif'

export type PlacedSticker = {
  // unique per placement, not per sticker kind, since the same sticker can be
  // pressed onto the strip more than once
  key: string
  stickerId: string
  src?: string
  text?: string
  // centre position as a fraction of the strip, so the preview and the export
  // agree no matter what size the preview is drawn at
  x: number
  y: number
  // for a silhouette this is the width as a fraction of the strip width, for a
  // word it is the font size as a fraction of the strip width
  size: number
  rotation: number
}

export type StripOptions = {
  shots: (HTMLCanvasElement | null)[]
  frame: Frame
  filter: PhotoFilter
  // how long the print sat in the sun: deeper blue, more contrast
  exposure: number
  // how much the paper's grain and flecks come through
  paper: number
  caption: string
  subcaption: string
  captionFace: CaptionFace
  stickers: PlacedSticker[]
}

// one place for the caption's measurements, so the preview's own caption layer
// lands exactly where the exported one does
export function captionLayout(face: CaptionFace, scale = 1) {
  const base =
    face === 'script'
      ? { big: 80, small: 40, bigShift: -24, smallShift: 46, weight: 400 }
      : { big: 64, small: 34, bigShift: -26, smallShift: 44, weight: 400 }
  return {
    ...base,
    big: base.big * scale,
    small: base.small * scale,
    bigShift: base.bigShift * scale,
    smallShift: base.smallShift * scale,
  }
}

// norican: a free calligraphy script (sil open font licence), close to the
// lettering the printer's own app prints. bundled with the site, so it also
// works without the google font service
export const SCRIPT_FONT = '"Norican", "Caveat", "Brush Script MT", cursive'
export const SERIF_FONT = '"Instrument Serif", "Iowan Old Style", Georgia, serif'

export function captionFamily(face: CaptionFace): string {
  return face === 'script' ? SCRIPT_FONT : SERIF_FONT
}

export async function ensureFonts() {
  if (!document.fonts) return
  try {
    await Promise.all([
      document.fonts.load('400 96px "Norican"'),
      document.fonts.load('400 72px "Instrument Serif"'),
    ])
  } catch {
    // the caption just falls back to a system face
  }
}

// a frame brings its own windows and caption line; the paper stocks fall back
// to the shape the drawn frames share
function windowsOf(frame: Frame): Window[] {
  return frame.windows ?? DEFAULT_WINDOWS
}

function drawCaption(ctx: CanvasRenderingContext2D, options: StripOptions) {
  const { frame, caption, subcaption, captionFace } = options
  if (frame.caption === null) return
  const family = captionFamily(captionFace)
  const centerX = STRIP.width / 2
  const baseY = frame.caption ?? DEFAULT_CAPTION_Y
  const metrics = captionLayout(captionFace, frame.captionScale ?? 1)

  ctx.save()
  ctx.fillStyle = frame.ink
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  if (caption.trim()) {
    ctx.font = `${metrics.weight} ${metrics.big}px ${family}`
    ctx.fillText(caption, centerX, baseY + metrics.bigShift, STRIP.width - 120)
  }
  if (subcaption.trim()) {
    ctx.globalAlpha = 0.72
    ctx.font = `400 ${metrics.small}px ${family}`
    ctx.fillText(subcaption, centerX, baseY + metrics.smallShift, STRIP.width - 120)
  }
  ctx.restore()
}

// words are pressed in with a lighten blend like everything else, so a dark
// caption ink would vanish on a photo: those frames get a pale word ink instead
export function wordInk(frame: Frame): string {
  const hex = frame.ink.replace('#', '')
  const [red, green, blue] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16))
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue
  return luminance > 150 ? frame.ink : '#fff4f8'
}

async function drawSticker(ctx: CanvasRenderingContext2D, sticker: PlacedSticker, options: StripOptions) {
  const size = sticker.size * STRIP.width
  const centerX = sticker.x * STRIP.width
  const centerY = sticker.y * stripHeight(options.frame.art)

  ctx.save()
  // a photogram does not sit on the print, it is part of it: lighten lets the
  // shape bleach the exposure underneath instead of painting over it
  ctx.globalCompositeOperation = 'lighten'
  ctx.translate(centerX, centerY)
  ctx.rotate(sticker.rotation)

  if (sticker.text) {
    ctx.font = `400 ${size}px ${captionFamily(options.captionFace)}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = wordInk(options.frame)
    ctx.fillText(sticker.text, 0, 0)
    ctx.restore()
    return
  }

  if (!sticker.src) {
    ctx.restore()
    return
  }

  try {
    const art = await loadImage(sticker.src)
    const aspect = art.naturalWidth && art.naturalHeight ? art.naturalHeight / art.naturalWidth : 1
    const width = Math.max(1, Math.round(size))
    const height = Math.max(1, Math.round(size * aspect))

    // the shape is inked on its own first and the stamp mask eats into it,
    // then it goes down in one piece: masking it on the strip would eat the
    // photograph underneath as well
    const inked = document.createElement('canvas')
    inked.width = width
    inked.height = height
    const inkedCtx = inked.getContext('2d')
    if (!inkedCtx) throw new Error('no 2d context for the stamp')
    inkedCtx.drawImage(art, 0, 0, width, height)
    const grain = inkedCtx.createPattern(stampCanvas(), 'repeat')
    if (grain) {
      inkedCtx.globalCompositeOperation = 'destination-in'
      inkedCtx.fillStyle = grain
      inkedCtx.fillRect(0, 0, width, height)
    }

    ctx.globalAlpha = 0.9
    ctx.drawImage(inked, -size / 2, (-size * aspect) / 2, size, size * aspect)
  } catch {
    // skip a sticker whose file disappeared rather than failing the export
  }
  ctx.restore()
}

// the preview leaves the silhouettes, the frame art and the grain to the dom so
// a sticker can still be dragged, and layers them in this same order on top
export async function renderStripBase(
  ctx: CanvasRenderingContext2D,
  options: StripOptions,
  forPreview = false,
) {
  const { shots, frame } = options
  const filter = withExposure(options.filter, options.exposure)
  const nativeFilter = supportsCanvasFilter()

  const height = stripHeight(frame.art)
  // everything below sits on the strip itself; the art's overhang lives in the
  // space above it. the preview keeps the overhang in its own dom layer, so it
  // only needs the strip
  const bleed = forPreview ? 0 : bleedTop(frame.art)
  ctx.save()
  ctx.translate(0, bleed)
  if (frame.background) {
    ctx.save()
    ctx.fillStyle = frame.background
    ctx.fillRect(0, 0, STRIP.width, height)
    ctx.restore()
  }

  for (let index = 0; index < STRIP.photoCount; index += 1) {
    const shot = shots[index]
    // a window with no photo in it is left clear rather than tinted: the only
    // strip that has one is the blank sample on the first screen
    if (!shot) continue
    const rect = windowsOf(frame)[index]
    if (!rect) continue
    ctx.save()
    if (nativeFilter) ctx.filter = cssFilter(filter)
    drawCover(ctx, shot, shot.width, shot.height, rect.x, rect.y, rect.width, rect.height)
    ctx.restore()
    developPhoto(ctx, rect, filter, nativeFilter)
    layHalation(ctx, rect, options.paper)
    layVignette(ctx, rect, options.paper)
  }

  laySpeckle(ctx, STRIP.width, height, { paper: options.paper })
  if (forPreview) {
    ctx.restore()
    return
  }

  if (frame.src) {
    try {
      const art = await loadImage(frame.src)
      if (frame.kind === 'photo') {
        for (let index = 0; index < STRIP.photoCount; index += 1) {
          if (!shots[index]) continue
          const rect = windowsOf(frame)[index]
          if (rect) ctx.drawImage(art, rect.x, rect.y, rect.width, rect.height)
        }
      } else if (frame.art) {
        // a drawn frame is laid down cropped to its own bounds and scaled to
        // the strip's width, so the padding it was exported with never shows
        const scale = artScale(frame.art)
        ctx.drawImage(
          art,
          -frame.art.left * scale,
          -frame.art.top * scale,
          art.naturalWidth * scale,
          art.naturalHeight * scale,
        )
      } else {
        ctx.drawImage(art, 0, 0, STRIP.width, STRIP.height)
      }
    } catch {
      // a frame whose art went missing still prints as plain paper
    }
  }

  // pressed pieces go on top of the frame, the way a sticker would sit on a
  // printed strip rather than under its border
  for (const sticker of options.stickers) {
    await drawSticker(ctx, sticker, options)
  }

  // the caption sits on the frame's own caption band, so it goes down after
  // the art rather than under it
  drawCaption(ctx, options)

  // the grain goes on last so it runs across photos, silhouettes and paper
  // alike, which is what stops anything looking stuck on afterwards
  layGrain(ctx, STRIP.width, height, { paper: options.paper })
  ctx.restore()
}

export async function renderStrip(options: StripOptions): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas')
  canvas.width = STRIP.width
  canvas.height = stripHeight(options.frame.art) + bleedTop(options.frame.art)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('this browser will not give us a 2d canvas')

  await ensureFonts()
  await renderStripBase(ctx, options)
  return canvas
}

// the mini print: the same four photos as a 2x2 card in the shape of a small
// bluetooth photo printer's paper (5.4 x 8.2 cm), so the printer's app can
// print it edge to edge without cropping anything off
export const MINI_CARD = { width: 1080, height: 1640 } as const

type CardTheme = { paper: string; edge: string; ink: string; sub: string; confetti: string[] }

// the card takes its paper colour from the frame itself, read off the strip's
// side band, so all of the frames get a matching card without a table of colours
async function cardTheme(frame: Frame): Promise<CardTheme> {
  let paper = frame.background ?? '#ffffff'
  if (frame.src && frame.art) {
    try {
      const art = await loadImage(frame.src)
      const probe = document.createElement('canvas')
      probe.width = 1
      probe.height = 1
      const probeCtx = probe.getContext('2d')
      if (probeCtx) {
        // a few px inside the left edge, halfway down: always plain paper
        const x = frame.art.left + 12
        const y = frame.art.top + frame.art.height * 0.55
        probeCtx.drawImage(art, x, y, 1, 1, 0, 0, 1, 1)
        const [red, green, blue, alpha] = probeCtx.getImageData(0, 0, 1, 1).data
        if (alpha > 200) paper = `rgb(${red}, ${green}, ${blue})`
      }
    } catch {
      // keep the plain fallback
    }
  }
  return {
    paper,
    edge: frame.ink,
    ink: frame.ink,
    sub: frame.ink,
    confetti: [frame.ink, '#ff5c8a', '#ffc33d', '#5ab8ff', '#3fc99a'],
  }
}

export async function renderMiniCard(options: StripOptions): Promise<HTMLCanvasElement> {
  const { width, height } = MINI_CARD
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('this browser will not give us a 2d canvas')
  await ensureFonts()

  const theme = await cardTheme(options.frame)
  const filter = withExposure(options.filter, options.exposure)
  const nativeFilter = supportsCanvasFilter()

  ctx.fillStyle = theme.paper
  ctx.fillRect(0, 0, width, height)

  // confetti in the margins, in a fixed scatter so every card of a frame matches
  let seed = 2660
  const random = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  const margin = 56
  const gap = 22
  const cell = { width: (width - margin * 2 - gap) / 2, height: 560 }
  const gridBottom = margin + cell.height * 2 + gap
  for (let piece = 0; piece < 140; piece += 1) {
    const x = random() * width
    const y = random() * height
    const insideGrid = x > margin - 10 && x < width - margin + 10 && y > margin - 10 && y < gridBottom + 10
    const onWords = y > gridBottom + 40 && y < height - 60 && x > 150 && x < width - 150
    if (insideGrid || onWords) continue
    ctx.fillStyle = theme.confetti[piece % theme.confetti.length]
    const size = 8 + Math.round(random() * 2) * 4
    ctx.fillRect(Math.round(x / 4) * 4, Math.round(y / 4) * 4, size, piece % 3 === 0 ? size : 4 + (piece % 2) * 4)
  }

  // the four photos, each with a thin white border like a print on a print
  for (let index = 0; index < STRIP.photoCount; index += 1) {
    const shot = options.shots[index]
    const rect = {
      x: Math.round(margin + (index % 2) * (cell.width + gap)),
      y: Math.round(margin + Math.floor(index / 2) * (cell.height + gap)),
      width: Math.round(cell.width),
      height: cell.height,
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(rect.x - 8, rect.y - 8, rect.width + 16, rect.height + 16)
    if (!shot) continue
    ctx.save()
    if (nativeFilter) ctx.filter = cssFilter(filter)
    drawCover(ctx, shot, shot.width, shot.height, rect.x, rect.y, rect.width, rect.height)
    ctx.restore()
    developPhoto(ctx, rect, filter, nativeFilter)
    layHalation(ctx, rect, options.paper)
    layVignette(ctx, rect, options.paper)
  }
  ctx.strokeStyle = theme.edge
  ctx.lineWidth = 6
  ctx.strokeRect(3, 3, width - 6, height - 6)

  // the words under the photos, in the same hand as the strip
  const family = captionFamily(options.captionFace)
  const script = options.captionFace === 'script'
  const wordsTop = gridBottom + 8
  const wordsMiddle = wordsTop + (height - wordsTop) / 2
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = theme.ink
  ctx.font = `400 ${script ? 104 : 88}px ${family}`
  ctx.fillText(options.caption, width / 2, wordsMiddle - 34, width - margin * 2)
  ctx.fillStyle = theme.sub
  ctx.font = `400 ${script ? 50 : 44}px ${family}`
  ctx.fillText(options.subcaption, width / 2, wordsMiddle + 58, width - margin * 2)

  layGrain(ctx, width, height, { paper: options.paper })
  return canvas
}
