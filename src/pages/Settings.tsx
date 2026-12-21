import { useEffect, useRef, useState } from 'react'
import { CodeGate, useCode } from './Gallery'
import { inPage } from '../lib/navigate'
import { stripImageUrl } from '../lib/handoff'
import { DEFAULT_PRINT, getPrintSettings, PrintSettings, setPrintSettings } from '../lib/printSettings'
import { canPrintReceipts, connectPrinter, inkPreview, printReceipt, receiptFromImage, receiptFromPhoto } from '../lib/receipt'
import { useCamera } from '../booth/useCamera'
import PrinterChip from '../booth/PrinterChip'
import '../styles/gallery.css'

const DENSITIES: { value: PrintSettings['density']; label: string }[] = [
  { value: 0, label: 'licht' },
  { value: 1, label: 'normaal' },
  { value: 2, label: 'donker' },
]

// for whoever runs the booth: how light or dark the receipts print, behind
// the gallery code. the settings stay on this device, so set them on the ipad
export function Settings() {
  const { code, setCode, strips, error } = useCode(true)
  const [settings, setSettings] = useState<PrintSettings>(getPrintSettings)
  const [preview, setPreview] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const rowsRef = useRef<Uint8Array[] | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const camera = useCamera(videoRef)
  // a test photo taken here, used instead of the newest strip
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null)
  const [shooting, setShooting] = useState(false)

  async function openCamera() {
    setShooting(true)
    await camera.start()
  }

  async function takePhoto() {
    const video = videoRef.current
    if (!video) return
    // the picture may need a moment after the camera was attached again
    for (let tries = 0; !video.videoWidth && tries < 30; tries += 1) {
      await video.play().catch(() => undefined)
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    if (!video.videoWidth) return
    // 4:3 from the middle of the picture, the right way round like the booth
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 900
    const ctx = canvas.getContext('2d')!
    const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight)
    const w = canvas.width / scale
    const h = canvas.height / scale
    ctx.drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height)
    setPhoto(canvas)
    setShooting(false)
  }

  // the receipt for the preview and the test print: the photo taken here, or
  // else the newest strip of the night
  async function makeReceipt() {
    if (photo) return receiptFromPhoto(photo)
    return receiptFromImage(stripImageUrl(newest!.id))
  }

  // the newest strip of the night is the test picture
  const newest = strips && strips.length ? [...strips].sort((a, b) => b.at - a.at)[0] : null

  function change(next: PrintSettings) {
    setSettings(next)
    setPrintSettings(next)
  }

  // the preview is drawn again a moment after a change
  useEffect(() => {
    if (!newest && !photo) return
    let alive = true
    const timer = window.setTimeout(async () => {
      try {
        const { canvas, rows } = await makeReceipt()
        if (!alive) return
        rowsRef.current = rows
        setPreview(inkPreview(canvas))
      } catch {
        if (alive) setPreview(null)
      }
    }, 250)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [newest?.id, settings, photo])

  async function testPrint() {
    if (!canPrintReceipts()) {
      setStatus('Printen kan in deze browser niet (geen bluetooth).')
      return
    }
    setStatus('printer zoeken…')
    try {
      await connectPrinter()
      const rows = rowsRef.current ?? (await makeReceipt()).rows
      await printReceipt(rows, (_step, fraction) => {
        if (fraction !== undefined) setStatus(`printen ${Math.round(fraction * 100)}%`)
      })
      setStatus('klaar!')
    } catch (problem) {
      setStatus(`printen lukte niet: ${String(problem).slice(0, 60)}`)
    }
  }

  if (!code || strips === null) return <CodeGate onCode={setCode} error={error} />

  return (
    <div className="gallery settings-page">
      <header className="gallery-bar">
        <div>
          <p className="gallery-title">Instellingen</p>
          <p className="gallery-sub">hoe de bonnetjes printen · alleen op dit apparaat</p>
        </div>
        <div className="gallery-actions">
          <PrinterChip />
          <a className="button quiet" {...inPage('/galerij')}>
            Galerij
          </a>
          <a className="button" {...inPage('/')}>
            ← Photobooth
          </a>
        </div>
      </header>

      <div className="settings-body">
        <div className="settings-controls">
          <section>
            <h2>Printer</h2>
            <p className="settings-hint">Hoe heet de printkop wordt. Donker maakt alles zwaarder, ook de tekst.</p>
            <div className="settings-choice">
              {DENSITIES.map((option) => (
                <button
                  key={option.value}
                  className={`button ${settings.density === option.value ? '' : 'quiet'}`}
                  onClick={() => change({ ...settings, density: option.value })}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </section>

          <section>
            <h2>Foto's lichter of donkerder</h2>
            <input
              type="range"
              min={-40}
              max={40}
              step={5}
              value={settings.brightness}
              onChange={(event) => change({ ...settings, brightness: Number(event.target.value) })}
              aria-label="foto's lichter of donkerder"
            />
            <div className="settings-scale">
              <span>donkerder</span>
              <span>{settings.brightness === 0 ? 'standaard' : settings.brightness > 0 ? `+${settings.brightness}` : settings.brightness}</span>
              <span>lichter</span>
            </div>
          </section>

          <section>
            <h2>Contrast</h2>
            <input
              type="range"
              min={0}
              max={1.2}
              step={0.1}
              value={settings.contrast}
              onChange={(event) => change({ ...settings, contrast: Number(event.target.value) })}
              aria-label="contrast"
            />
            <div className="settings-scale">
              <span>zacht</span>
              <span>{settings.contrast === DEFAULT_PRINT.contrast ? 'standaard' : settings.contrast.toFixed(1)}</span>
              <span>veel</span>
            </div>
          </section>

          <div className="settings-buttons">
            <button className="button" disabled={!newest && !photo} onClick={() => void testPrint()}>
              Proefbonnetje printen
            </button>
            <button className="button quiet" onClick={() => change(DEFAULT_PRINT)}>
              Standaard herstellen
            </button>
          </div>
          {status && <p className="settings-hint">{status}</p>}
          <p className="settings-hint">
            Wijzigingen gelden meteen voor de volgende bonnetjes. Ze blijven bewaard, ook na herladen.
          </p>
        </div>

        <div className="settings-preview">
          {shooting ? (
            <div className="settings-camera">
              <video ref={videoRef} playsInline muted autoPlay />
              {camera.state.status === 'error' && <p className="settings-hint">{camera.state.message}</p>}
              <div className="settings-buttons">
                <button className="button" disabled={camera.state.status !== 'live'} onClick={() => void takePhoto()}>
                  Foto maken
                </button>
                <button className="button quiet" onClick={() => setShooting(false)}>
                  Annuleren
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="settings-buttons settings-source">
                <button className="button quiet" onClick={() => void openCamera()}>
                  {photo ? 'Nieuwe testfoto' : 'Testfoto maken'}
                </button>
                {photo && newest && (
                  <button className="button quiet" onClick={() => setPhoto(null)}>
                    Laatste strip gebruiken
                  </button>
                )}
              </div>
              <p className="settings-hint">
                {photo ? 'voorbeeld met je testfoto' : newest ? 'voorbeeld met de laatste strip' : ''}
              </p>
              {newest || photo ? (
                preview ? <img src={preview} alt="voorbeeld van het bonnetje" /> : <p className="settings-hint">voorbeeld maken…</p>
              ) : (
                <p className="settings-hint">Maak een testfoto of eerst een strip in de photobooth.</p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
