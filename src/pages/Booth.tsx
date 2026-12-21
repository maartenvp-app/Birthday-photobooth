import { inPage, navigate } from '../lib/navigate'
import { CSSProperties, PointerEvent as ReactPointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CameraStage } from '../booth/CameraStage'
import { FrameTray } from '../booth/Trays'
import { StripPreview } from '../booth/StripPreview'
import { useCamera } from '../booth/useCamera'
import { Frame, PAPER_FRAMES, loadFrames } from '../lib/assets'
import { BOOTH_NAME, PARTY_DATE, PARTY_NAME } from '../lib/config'
import { cssFilter, filterById, withExposure } from '../lib/filters'
import { CaptionFace, PlacedSticker, StripOptions, renderStrip } from '../lib/render'
import { CAPTURE_HEIGHT, CAPTURE_WIDTH, STRIP, bleedTop, drawCover } from '../lib/strip'
import { Handoff, HandoffError, handOff, newStripId, storeStrip } from '../lib/handoff'
import { Bulbs } from '../booth/Confetti'
import '../styles/party.css'
import { canPrintReceipts, connectPrinter, printReceipt, renderReceiptStrip } from '../lib/receipt'
import PrinterChip from '../booth/PrinterChip'
import '../styles/booth.css'

type Phase = 'intro' | 'shoot' | 'develop' | 'edit'

const COUNTDOWN_FROM = 3
const BETWEEN_SHOTS_MS = 900
const EVERY_SHOT = Array.from({ length: STRIP.photoCount }, (_item, index) => index)
const DEVELOP_MS = 5200

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// the slice of the open tray that stays usable while the strip grows, and the
// panel's own padding and gaps around it
const TRAY_FLOOR = 104
const PANEL_CHROME = 74

export function Booth() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const camera = useCamera(videoRef)
  const sequenceRef = useRef(0)

  const [phase, setPhase] = useState<Phase>('intro')
  const [shots, setShots] = useState<(HTMLCanvasElement | null)[]>(() => EVERY_SHOT.map(() => null))
  const [thumbnails, setThumbnails] = useState<(string | null)[]>(() => EVERY_SHOT.map(() => null))
  // a plain paper stands in for the second it takes the drawn frames to load
  const [frames, setFrames] = useState<Frame[]>(PAPER_FRAMES.slice(0, 1))
  const [frameId, setFrameId] = useState('klassiek')
  // one look for everyone: the guest only picks the frame
  const filterId = 'feest'
  const exposure = 0.52
  // clean photos: no paper grain or white specks over the faces
  const paper = 0
  const captionFace: CaptionFace = 'script'
  const caption = PARTY_NAME
  const subcaption = PARTY_DATE
  const [placed, setPlaced] = useState<PlacedSticker[]>([])
  const [selectedSticker, setSelectedSticker] = useState<string | null>(null)
  // on a phone the strip and the panel share one screen, so the guest can drag
  // the bar between them to get a bigger strip while placing stickers
  const [stripShare, setStripShare] = useState(1)
  const stripColumnRef = useRef<HTMLDivElement | null>(null)
  const layoutRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const resizeRef = useRef<{
    pointerId: number
    startY: number
    startHeight: number
    startShare: number
    room: number
  } | null>(null)

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const column = stripColumnRef.current
    const layout = layoutRef.current
    const panel = panelRef.current
    if (!column || !layout || !panel) return
    // the panel's own parts say how much it needs: its tabs, a usable slice of
    // whichever tray is open, and the buttons, none of which may be pushed off
    // the bottom of the screen
    const heightOf = (selector: string) => panel.querySelector(selector)?.getBoundingClientRect().height ?? 0
    const needs = heightOf('.tabs') + heightOf('.actions') + TRAY_FLOOR + PANEL_CHROME
    resizeRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: column.getBoundingClientRect().height,
      startShare: stripShare,
      room: layout.getBoundingClientRect().height - needs,
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const moveResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const resize = resizeRef.current
    if (!resize || resize.pointerId !== event.pointerId || resize.startHeight <= 0) return
    const wanted = Math.min(resize.room, resize.startHeight + (event.clientY - resize.startY))
    setStripShare(Math.max(0.6, (resize.startShare * wanted) / resize.startHeight))
  }

  const endResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (resizeRef.current?.pointerId === event.pointerId) resizeRef.current = null
  }
  const [mirrored, setMirrored] = useState(true)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [flashing, setFlashing] = useState(false)
  const [screenFlash, setScreenFlash] = useState(0)
  // the curtain on the start screen slides open before the camera appears
  const [opening, setOpening] = useState(false)
  function enterBooth() {
    if (opening) return
    setOpening(true)
    window.setTimeout(() => {
      setOpening(false)
      void openBooth()
    }, 750)
  }
  const [shooting, setShooting] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [handoff, setHandoff] = useState<Handoff | null>(null)
  // every guest's strip is stored for the gallery under one id, and the newest
  // version replaces the last whenever they change the frame or retake a photo
  const stripIdRef = useRef(newStripId())
  const storedRef = useRef<string | null>(null)
  const storeTimerRef = useRef<number | null>(null)

  useEffect(() => {
    loadFrames().then((loaded) => {
      setFrames(loaded)
      setFrameId((current) => (loaded.some((frame) => frame.id === current) ? current : loaded[0]?.id ?? current))
    })
  }, [])

  const frame = useMemo(() => frames.find((item) => item.id === frameId) ?? frames[0], [frames, frameId])
  const filter = useMemo(() => filterById(filterId), [filterId])
  const filledShots = shots.filter((shot): shot is HTMLCanvasElement => !!shot)

  const stripOptions: StripOptions = useMemo(
    () => ({ shots, frame, filter, exposure, paper, caption, subcaption, captionFace, stickers: placed }),
    [shots, frame, filter, exposure, paper, caption, subcaption, captionFace, placed],
  )

  // the blank strip on the first screen: real paper, real botanicals, no
  // pretend photographs in the three windows
  const sampleStrip: StripOptions = useMemo(() => {
    const bordered = frames.find((item) => item.windows) ?? frames.find((item) => item.src) ?? frame
    return {
      shots: EVERY_SHOT.map(() => null),
      frame: bordered,
      filter,
      exposure,
      paper,
      caption: PARTY_NAME,
      subcaption: PARTY_DATE,
      captionFace: 'script',
      stickers: [],
    }
  }, [frames, frame, filter, exposure, paper])

  const grabFrame = useCallback((): HTMLCanvasElement | null => {
    const video = videoRef.current
    if (!video || !video.videoWidth) return null
    const canvas = document.createElement('canvas')
    canvas.width = CAPTURE_WIDTH
    canvas.height = CAPTURE_HEIGHT
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    if (mirrored) {
      ctx.translate(canvas.width, 0)
      ctx.scale(-1, 1)
    }
    // photos are stored undeveloped so the look stays changeable after the
    // shoot, and the strip renderer is the only thing that bakes it in
    drawCover(ctx, video, video.videoWidth, video.videoHeight, 0, 0, canvas.width, canvas.height)
    // a stamp per photo, so the gallery can tell a retake from the photo before
    canvas.dataset.taken = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    return canvas
  }, [mirrored])

  const runSequence = useCallback(
    async (targets: number[]) => {
      const runId = sequenceRef.current + 1
      sequenceRef.current = runId
      setShooting(true)
      setNote(null)

      for (const index of targets) {
        for (let tick = COUNTDOWN_FROM; tick > 0; tick -= 1) {
          if (sequenceRef.current !== runId) return
          setCountdown(tick)
          await sleep(1000)
        }
        if (sequenceRef.current !== runId) return
        setCountdown(0)
        // the whole screen goes white just before the photo, like a real
        // flash: it lights the faces in front of the screen, and the photo is
        // taken while it is at full brightness
        setScreenFlash((count) => count + 1)
        setFlashing(true)
        await sleep(140)
        const shot = grabFrame()
        await sleep(160)
        setFlashing(false)
        setCountdown(null)
        if (!shot) {
          setNote('die foto kwam niet door, probeer het nog eens')
          continue
        }
        setShots((current) => current.map((existing, slot) => (slot === index ? shot : existing)))
        setThumbnails((current) =>
          current.map((existing, slot) => (slot === index ? shot.toDataURL('image/jpeg', 0.6) : existing)),
        )
        if (index !== targets[targets.length - 1]) await sleep(BETWEEN_SHOTS_MS)
      }

      if (sequenceRef.current !== runId) return
      setShooting(false)
      setPhase('develop')
    },
    [camera, grabFrame],
  )

  // the strip slides out of the slot and the blue comes up in it, the way a
  // sunprint darkens once it is out of the sun
  useEffect(() => {
    if (phase !== 'develop') return
    const timer = setTimeout(() => setPhase('edit'), DEVELOP_MS)
    return () => clearTimeout(timer)
  }, [phase])

  function openBooth() {
    // safari only hands over the camera when getUserMedia is reached straight
    // from the tap, so nothing may be awaited before it
    setPhase('shoot')
    camera.start()
  }

  function cancelSequence() {
    sequenceRef.current += 1
    setShooting(false)
    setCountdown(null)
    setFlashing(false)
  }

  async function retake(targets: number[]) {
    setShots((current) => current.map((shot, index) => (targets.includes(index) ? null : shot)))
    setThumbnails((current) => current.map((thumb, index) => (targets.includes(index) ? null : thumb)))
    setPhase('shoot')
    await camera.start()
    runSequence(targets)
  }

  const storeLatest = useCallback(async () => {
    if (storeTimerRef.current) window.clearTimeout(storeTimerRef.current)
    storeTimerRef.current = null
    if (!shots.every(Boolean)) return
    const version = `${stripIdRef.current}:${frameId}:${shots.map((shot) => shot?.dataset.taken).join(',')}`
    if (storedRef.current === version) return
    try {
      await storeStrip(await renderStrip(stripOptions), stripIdRef.current)
      storedRef.current = version
    } catch {
      // the gallery is a nice extra: a strip that could not be stored is
      // still saved, printed or sent to a phone the usual way
    }
  }, [shots, frameId, stripOptions])

  // after the guest has stopped changing things for a while, the current
  // version goes to the gallery (and at once when they take the QR code, open
  // the gallery or press next guest). every save counts against the storage's
  // monthly allowance, so not after every single tap
  useEffect(() => {
    if (phase !== 'edit') return
    if (storeTimerRef.current) window.clearTimeout(storeTimerRef.current)
    storeTimerRef.current = window.setTimeout(() => void storeLatest(), 20000)
    return () => {
      if (storeTimerRef.current) window.clearTimeout(storeTimerRef.current)
    }
  }, [phase, storeLatest])

  function startOver() {
    // whatever the guest ended on goes to the gallery before the next one starts
    if (phase === 'edit') void storeLatest()
    stripIdRef.current = newStripId()
    storedRef.current = null
    cancelSequence()
    setShots(EVERY_SHOT.map(() => null))
    setThumbnails(EVERY_SHOT.map(() => null))
    setPlaced([])
    setSelectedSticker(null)
    setHandoff(null)
    setNote(null)
    setPhase('intro')
    // the camera stays on for the next guest, so the browser does not ask for
    // permission again
  }

  // a receipt on the little bluetooth printer: the strip with its frame, in
  // black and white on the roll
  async function handleReceipt() {
    if (!canPrintReceipts()) {
      setNote('printen kan hier niet: deze browser heeft geen bluetooth. gebruik Chrome op Android of laptop, of de Bluefy-app op de iPad')
      return
    }
    setBusy('receipt')
    setNote(null)
    try {
      // the printer first, while the tap still counts (only the first time
      // does this ask anything)
      await connectPrinter()
      const [{ canvas: receipt, rows }, colour] = await Promise.all([renderReceiptStrip(stripOptions), renderStrip(stripOptions)])
      // the screen shows the black-and-white receipt coming out of a printer,
      // as far as it has been sent, and beside it the colour strip with a qr
      // code for the guest's phone
      setPrinting({
        preview: receipt.toDataURL(),
        colour: colour.toDataURL('image/jpeg', 0.85),
        qr: null,
        fraction: 0,
        label: 'printen…',
        done: false,
      })
      void qrForPrinting()
      await printReceipt(rows, (_step, fraction) =>
        setPrinting((current) =>
          current && {
            ...current,
            fraction: fraction ?? current.fraction,
            label: fraction !== undefined ? 'je bonnetje wordt geprint…' : 'even geduld…',
          },
        ),
      )
      lastRowsRef.current = rows
      setPrinting((current) => current && { ...current, fraction: 1, label: 'klaar! scheur je bonnetje af', done: true })
    } catch (error) {
      setPrinting(null)
      const message = String(error)
      setNote(
        message.includes('cancel') || message.includes('NotFoundError')
          ? 'geen printer gekozen'
          : `printen lukte niet (${message.slice(0, 80)}). staat de printer aan?`,
      )
    } finally {
      setBusy(null)
    }
  }

  // the same receipt once more, for a guest who wants a second one
  const lastRowsRef = useRef<Uint8Array[] | null>(null)
  async function printAgain() {
    const rows = lastRowsRef.current
    if (!rows) return
    setPrinting((current) => current && { ...current, fraction: 0, label: 'nog een keer…', done: false })
    try {
      await connectPrinter()
      await printReceipt(rows, (_step, fraction) =>
        setPrinting((current) => current && { ...current, fraction: fraction ?? current.fraction, label: 'je bonnetje wordt geprint…' }),
      )
      setPrinting((current) => current && { ...current, fraction: 1, label: 'klaar! scheur je bonnetje af', done: true })
    } catch (error) {
      setPrinting((current) => current && { ...current, label: `printen lukte niet: ${String(error).slice(0, 60)}`, done: true })
    }
  }

  // the qr code for the colour strip, shown next to the printing receipt
  async function qrForPrinting() {
    try {
      const version = `${stripIdRef.current}:${frameId}:${shots.map((shot) => shot?.dataset.taken).join(',')}`
      let result
      if (storedRef.current === version) result = await handOff(null, stripIdRef.current, true)
      else {
        result = await handOff(await renderStrip(stripOptions), stripIdRef.current)
        storedRef.current = version
        if (storeTimerRef.current) window.clearTimeout(storeTimerRef.current)
        storeTimerRef.current = null
      }
      setPrinting((current) => current && { ...current, qr: result.qr })
    } catch {
      // no qr code then; the receipt still prints
    }
  }

  // the strip is stored first, so it is already in the gallery when it opens
  async function openGallery() {
    setBusy('gallery')
    await storeLatest()
    navigate('/galerij')
  }


  const [printing, setPrinting] = useState<{
    preview: string
    colour: string
    qr: string | null
    fraction: number
    label: string
    done: boolean
  } | null>(null)

  async function handleHandoff() {
    setBusy('handoff')
    setNote(null)
    try {
      const version = `${stripIdRef.current}:${frameId}:${shots.map((shot) => shot?.dataset.taken).join(',')}`
      if (storedRef.current === version) {
        setHandoff(await handOff(null, stripIdRef.current, true))
      } else {
        const canvas = await renderStrip(stripOptions)
        setHandoff(await handOff(canvas, stripIdRef.current))
        storedRef.current = version
        if (storeTimerRef.current) window.clearTimeout(storeTimerRef.current)
        storeTimerRef.current = null
      }
    } catch (error) {
      const reason = error instanceof HandoffError ? error.reason : 'failed'
      setNote(
        reason === 'no-storage'
          ? 'de QR-code staat nog niet aan: koppel eerst opslag in vercel (zie README)'
          : reason === 'offline'
            ? 'geen internet, dus geen QR-code. opslaan en printen werken wel'
            : 'uploaden lukte niet, probeer het nog eens',
      )
    } finally {
      setBusy(null)
    }
  }


  if (phase === 'intro') {
    return (
      <div className={`booth intro party${opening ? ' opening' : ''}`}>
        <div className="corner-links">
          <PrinterChip />
          <a className="corner-link" {...inPage('/galerij')}>
            Galerij
          </a>
        </div>

        <div className="cabinet">
          <div className="marquee">
            <Bulbs count={9} />
            <span className="marquee-word">PHOTO BOOTH</span>
          </div>

          <div className="cabinet-body">
            <button className="curtain-window" onClick={enterBooth} aria-label="Tik om te beginnen">
              <span className="curtain left" />
              <span className="curtain right" />
              <span className="curtain-rail" />
              <span className="booth-sign">
                <span className="booth-sign-title">{PARTY_NAME}</span>
                <span className="booth-sign-date">{PARTY_DATE}</span>
              </span>
              <span className="start-button">
                Tik om te beginnen
              </span>
            </button>

            <div className="cabinet-side" aria-hidden="true">
              <span className="side-label">foto’s</span>
              <span className="side-slot" />
              <div className="side-strip">
                <StripPreview options={sampleStrip} selectedKey={null} onSelect={() => {}} onChange={() => {}} />
              </div>
            </div>
          </div>
          <div className="cabinet-foot" />
        </div>
      </div>
    )
  }

  if (phase === 'shoot') {
    const pending = shots.filter((shot) => !shot).length
    return (
      <div className="booth shoot party">
        {screenFlash > 0 && flashing && <div key={screenFlash} className="screen-flash" aria-hidden="true" />}
        <header className="party-bar">
          <button className="party-back" onClick={() => { cancelSequence(); startOver() }} aria-label="terug naar het begin">
            ←
          </button>
          <span className="party-step">
            {shooting
              ? `foto ${Math.min(filledShots.length + 1, STRIP.photoCount)} van ${STRIP.photoCount}`
              : pending === STRIP.photoCount
                ? 'kijk in de camera'
                : `nog ${pending} te gaan`}
          </span>
        </header>

        <CameraStage
          videoRef={videoRef}
          camera={camera.state}
          mirrored={mirrored}
          filterCss={cssFilter(withExposure(filter, exposure))}
          countdown={countdown}
          flashing={flashing}
          shotCount={filledShots.length}
          hasMultipleCameras={camera.hasMultipleCameras}
          onFlip={camera.flip}
          onToggleMirror={() => setMirrored((current) => !current)}
          onRetry={() => camera.start()}
        />

        <div className="count-lamps" aria-hidden="true">
          {Array.from({ length: COUNTDOWN_FROM }, (_, index) => (
            <span
              key={index}
              className={`count-lamp${countdown !== null && (countdown === 0 || index < COUNTDOWN_FROM - countdown + 1) ? ' lit' : ''}`}
            />
          ))}
        </div>

        <div className="shot-rail">
          {thumbnails.map((thumb, index) => (
            <div key={index} className={`shot-slot${thumb ? ' filled' : ''}`}>
              {thumb ? (
                <img src={thumb} alt={`exposure ${index + 1}`} style={{ filter: cssFilter(withExposure(filter, exposure)) }} />
              ) : (
                <span>{index + 1}</span>
              )}
            </div>
          ))}
        </div>

        {note && <p className="note">{note}</p>}

        <div className="actions">
          {shooting ? (
            <button className="button quiet" onClick={cancelSequence}>
              Stop
            </button>
          ) : (
            <button
              className="button"
              disabled={camera.state.status !== 'live'}
              onClick={() => runSequence(shots.map((shot, index) => (shot ? -1 : index)).filter((index) => index >= 0))}
            >
              {pending === STRIP.photoCount ? 'Start' : `Verder (nog ${pending})`}
            </button>
          )}
          {filledShots.length === 3 && !shooting && (
            <button className="button quiet" onClick={() => setPhase('develop')}>
              Naar de strip
            </button>
          )}
        </div>
      </div>
    )
  }

  if (phase === 'develop') {
    return (
      <div className="booth develop party" onClick={() => setPhase('edit')}>
        <header className="bar">
          <span className="mark">{BOOTH_NAME}</span>
        </header>

        <div className="slot-housing">
          <div className="slot-mouth" aria-hidden="true" />
          <div
            className="dropping"
            // room for whatever the frame hangs above the strip, so the bow is
            // not shaved off by the slot as the print comes out
            style={{ paddingTop: `${(bleedTop(frame.art) / STRIP.width) * 100}%` }}
          >
            <StripPreview options={stripOptions} selectedKey={null} onSelect={() => {}} onChange={() => {}} />
          </div>
        </div>
        <p className="develop-note">ontwikkelen…</p>
      </div>
    )
  }

  return (
    <div className="booth edit party">
      <header className="party-bar">
        <span className="party-step">kies je lijst</span>
        <div className="corner-links in-bar">
          <PrinterChip />
        </div>
      </header>

      <div className="edit-layout" ref={layoutRef} style={{ '--strip-share': stripShare } as CSSProperties}>
        <div className="strip-column" ref={stripColumnRef}>
          <StripPreview
            options={stripOptions}
            selectedKey={selectedSticker}
            onSelect={setSelectedSticker}
            onChange={setPlaced}
          />
        </div>

        <div
          className="split-handle"
          role="separator"
          aria-label="sleep om de strip groter of kleiner te maken"
          onPointerDown={startResize}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onDoubleClick={() => setStripShare(1)}
        />

        <div className="panel" ref={panelRef}>
          <div className="panel-body">
          <FrameTray frames={frames} activeId={frameId} onPick={setFrameId} />

          {note && <p className="note">{note}</p>}
          </div>

          <div className="actions stacked">
            <button className="button print-button" disabled={!!busy} onClick={handleReceipt}>
              {busy === 'receipt' ? 'Printen…' : 'Printen'}
            </button>
            <button className="button quiet" disabled={!!busy} onClick={handleHandoff}>
              {busy === 'handoff' ? 'QR-code maken…' : 'Naar je telefoon'}
            </button>
            <button className="button quiet" disabled={!!busy} onClick={openGallery}>
              {busy === 'gallery' ? 'Even bewaren…' : 'Galerij'}
            </button>
            <p className="retake-label">foto opnieuw?</p>
            <div className="retake-row">
              {EVERY_SHOT.map((index) => (
                <button
                  key={index}
                  className="button quiet small"
                  aria-label={`foto ${index + 1} opnieuw`}
                  onClick={() => retake([index])}
                >
                  ↻ {index + 1}
                </button>
              ))}
            </div>
            <button className="button next-guest" onClick={startOver}>
              Klaar · volgende gast
            </button>
          </div>
        </div>
      </div>

      {screenFlash > 0 && flashing && <div key={screenFlash} className="screen-flash" aria-hidden="true" />}

      {printing && (
        <div className="printing" role="status" aria-live="polite" onClick={() => printing.done && setPrinting(null)}>
          <div className="printing-columns">
            <div className="printing-side">
              <div className="printing-machine">
                <div className="printing-slot">
                  <span className="printing-led" />
                </div>
                <div className="printing-paper">
                  <img
                    src={printing.preview}
                    alt="jouw bonnetje"
                    style={{ transform: `translateY(${-100 + Math.max(4, printing.fraction * 100)}%)` }}
                  />
                </div>
              </div>
              <p className={`printing-label${printing.done ? ' done' : ''}`}>{printing.label}</p>
            </div>

            <div className="printing-side colour">
              <p className="printing-caption">en in kleur op je telefoon</p>
              <div className="printing-colour">
                <img src={printing.colour} alt="jouw strip in kleur" />
                <div className="printing-qr">
                  {printing.qr ? <img src={printing.qr} alt="QR-code naar jouw strip in kleur" /> : <span>QR-code…</span>}
                  <span>scan & bewaar</span>
                </div>
              </div>
            </div>
          </div>

          {printing.done && (
            <div className="printing-actions" onClick={(event) => event.stopPropagation()}>
              <button className="button quiet" onClick={() => setPrinting(null)}>
                Terug
              </button>
              <button className="button quiet" onClick={() => void printAgain()}>
                Opnieuw printen
              </button>
              <button className="button next-guest" onClick={() => { setPrinting(null); startOver() }}>
                Klaar · volgende gast
              </button>
            </div>
          )}
        </div>
      )}

      {handoff && (
        <div className="handoff" role="dialog" aria-label="QR-code voor je telefoon" onClick={() => setHandoff(null)}>
          <div className="handoff-card" onClick={(event) => event.stopPropagation()}>
            <p className="handoff-title">Scan met je telefoon</p>
            <img className="handoff-qr" src={handoff.qr} alt="QR-code naar jouw fotostrip" />
            <p className="handoff-copy">
              Open de camera, richt op de code en tik op de link. Daar kun je de strip in je foto’s
              bewaren.
            </p>
            <div className="retake-row">
              <button className="button quiet" onClick={() => setHandoff(null)}>
                Sluiten
              </button>
              <button className="button" onClick={startOver}>
                Volgende gast
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
