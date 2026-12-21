import QRCode from 'qrcode'
import { canPrintReceipts, connectPrinter, printReceipt, receiptFromImage } from '../lib/receipt'
import { inPage } from '../lib/navigate'
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { zip } from 'fflate'
import { PARTY_DATE, PARTY_NAME } from '../lib/config'
import { stripImageUrl } from '../lib/handoff'
import '../styles/gallery.css'

type Strip = { id: string; at: number }

// the gallery remembers its code only while the page is open: leaving it (back
// to the booth, or a reload) asks for the code again, so the next guest at the
// booth cannot wander in. the slideshow keeps it for its own tab, so a screen
// that reloads at the party keeps running
const CODE_KEY = 'dia-code'

function forgetOldCode() {
  try {
    localStorage.removeItem('galerij-code')
  } catch {
    // nothing kept, nothing to forget
  }
}

function rememberedCode(keep: boolean): string {
  forgetOldCode()
  if (!keep) return ''
  try {
    return sessionStorage.getItem(CODE_KEY) ?? ''
  } catch {
    return ''
  }
}

function remember(code: string, keep: boolean) {
  if (!keep) return
  try {
    sessionStorage.setItem(CODE_KEY, code)
  } catch {
    // a browser that keeps nothing just asks for the code again next time
  }
}

async function fetchStrips(code: string, fresh = false): Promise<Strip[] | 'wrong-code'> {
  // the list is cached for a few seconds; right after a wipe the gallery asks
  // past that cache
  const response = await fetch(`/api/gallery?code=${encodeURIComponent(code)}${fresh ? `&t=${Date.now()}` : ''}`)
  if (response.status === 401) return 'wrong-code'
  if (!response.ok) throw new Error('gallery not available')
  const { strips } = (await response.json()) as { strips: Strip[] }
  return strips
}

function timeLabel(at: number): string {
  return new Date(at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
}

// the way in to both the gallery and the slideshow: one code, asked once
// the gallery always asks for the newest list; only the slideshow, which asks
// every few seconds, is happy with a list the cdn kept for a moment
export function useCode(alwaysFresh = false, keep = false) {
  const [code, setCode] = useState(() => rememberedCode(keep))
  const [strips, setStrips] = useState<Strip[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // the code that has already been checked and loaded, so entering it does
  // not make the page ask the storage a second time right after
  const loadedRef = useRef<string | null>(null)

  const load = useCallback(
    async (attempt: string, fresh = false) => {
    try {
      const result = await fetchStrips(attempt, fresh || alwaysFresh)
      if (result === 'wrong-code') {
        setError('Die code klopt niet.')
        setStrips(null)
        return false
      }
      remember(attempt, keep)
      loadedRef.current = attempt
      setError(null)
      setStrips(result)
      return true
    } catch {
      setError('De galerij is nu niet bereikbaar. Probeer het zo nog eens.')
      return false
    }
    },
    [alwaysFresh, keep],
  )

  useEffect(() => {
    if (code && loadedRef.current !== code) void load(code)
  }, [code, load])

  return { code, setCode, strips, error, load }
}

export function CodeGate({ onCode, error }: { onCode: (code: string) => void; error: string | null }) {
  const [value, setValue] = useState('')
  function submit(event: FormEvent) {
    event.preventDefault()
    onCode(value.trim())
  }
  return (
    <div className="gallery-gate">
      <p className="gallery-title">{PARTY_NAME}</p>
      <form onSubmit={submit} className="gallery-form">
        <label>
          Code
          <input
            inputMode="numeric"
            autoFocus
            value={value}
            onChange={(event) => setValue(event.target.value)}
            aria-label="code van de galerij"
          />
        </label>
        <button className="button" type="submit">
          Openen
        </button>
      </form>
      {error && <p className="gallery-error">{error}</p>}
      <a className="gallery-back" {...inPage('/')}>
        ← terug naar de photobooth
      </a>
    </div>
  )
}

export function Gallery() {
  const { code, setCode, strips, error, load } = useCode(true)
  const [open, setOpen] = useState<Strip | null>(null)
  const [printing, setPrinting] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)

  // the guest's qr code for the strip that is open, so it can be found again
  useEffect(() => {
    setQr(null)
    if (!open) return
    let alive = true
    const page = `${window.location.origin}/foto?id=${encodeURIComponent(open.id)}`
    void QRCode.toDataURL(page, { margin: 1, width: 440, errorCorrectionLevel: 'M', color: { dark: '#2a1424', light: '#ffffff' } }).then(
      (url) => alive && setQr(url),
    )
    return () => {
      alive = false
    }
  }, [open])

  // print a strip again on the receipt printer (the printer stays paired when
  // coming here from the booth, because the page does not reload)
  async function printAgain(strip: Strip) {
    if (!canPrintReceipts()) {
      window.alert('Printen kan in deze browser niet (geen bluetooth). Gebruik de Bluefy-app op de iPad of Chrome op Android.')
      return
    }
    setPrinting('printer zoeken…')
    try {
      await connectPrinter()
      setPrinting('voorbereiden…')
      const { rows } = await receiptFromImage(stripImageUrl(strip.id))
      await printReceipt(rows, (_step, fraction) => {
        if (fraction !== undefined) setPrinting(`printen ${Math.round(fraction * 100)}%`)
      })
      setPrinting('klaar!')
      window.setTimeout(() => setPrinting(null), 2000)
    } catch (error) {
      setPrinting(null)
      const message = String(error)
      if (!message.includes('cancel') && !message.includes('NotFoundError')) window.alert(`Printen lukte niet (${message.slice(0, 80)}). Staat de printer aan?`)
    }
  }
  const [zipping, setZipping] = useState<string | null>(null)
  const [wiping, setWiping] = useState(false)

  if (!strips) {
    return <CodeGate error={error} onCode={(attempt) => void load(attempt).then((ok) => ok && setCode(attempt))} />
  }

  async function downloadAll() {
    if (!strips || strips.length === 0) return
    const files: Record<string, Uint8Array> = {}
    let done = 0
    for (const strip of strips) {
      setZipping(`${done} van ${strips.length}`)
      const response = await fetch(stripImageUrl(strip.id))
      if (response.ok) {
        const stamp = new Date(strip.at).toTimeString().slice(0, 8).replace(/:/g, '')
        files[`strip-${stamp}-${strip.id.slice(-6)}.jpg`] = new Uint8Array(await response.arrayBuffer())
      }
      done += 1
    }
    setZipping('inpakken…')
    // jpegs are already compressed, so they go in stored rather than squeezed
    zip(files, { level: 0 }, (failure, data) => {
      setZipping(null)
      if (failure) return
      const url = URL.createObjectURL(new Blob([data], { type: 'application/zip' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'femke26-tom60-alle-strips.zip'
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    })
  }

  async function removeOne(strip: Strip) {
    if (!window.confirm('Deze strip definitief verwijderen? Zijn QR-link werkt daarna ook niet meer.')) return
    setWiping(true)
    try {
      const response = await fetch(
        `/api/gallery?code=${encodeURIComponent(code)}&id=${encodeURIComponent(strip.id)}`,
        { method: 'DELETE' },
      )
      if (!response.ok) throw new Error('delete failed')
      setOpen(null)
      await load(code, true)
    } catch {
      window.alert('Verwijderen lukte niet. Probeer het nog eens.')
    } finally {
      setWiping(false)
    }
  }

  async function wipeAll() {
    if (!strips) return
    const sure = window.confirm(
      `Alle ${strips.length} strips definitief wissen? Dit kan niet ongedaan worden gemaakt. ` +
        'Ook de QR-links van gasten werken daarna niet meer.',
    )
    if (!sure) return
    setWiping(true)
    try {
      const response = await fetch(`/api/gallery?code=${encodeURIComponent(code)}`, { method: 'DELETE' })
      if (!response.ok) throw new Error('wipe failed')
      await load(code, true)
    } catch {
      window.alert('Wissen lukte niet. Probeer het nog eens.')
    } finally {
      setWiping(false)
    }
  }

  return (
    <div className="gallery">
      <header className="gallery-bar">
        <div>
          <p className="gallery-title">{PARTY_NAME}</p>
          <p className="gallery-sub">
            {PARTY_DATE} · {strips.length} {strips.length === 1 ? 'strip' : 'strips'}
          </p>
        </div>
        <div className="gallery-actions">
          <a className="button quiet" {...inPage('/')}>
            ← Photobooth
          </a>
          <a className="button quiet" {...inPage('/dia')}>
            Diavoorstelling
          </a>
          <a className="button quiet" {...inPage('/instellingen')}>
            Instellingen
          </a>
          <button className="button" disabled={!!zipping || strips.length === 0} onClick={downloadAll}>
            {zipping ? `Downloaden ${zipping}` : 'Alles downloaden'}
          </button>
        </div>
      </header>

      {strips.length === 0 ? (
        <p className="gallery-empty">Nog geen strips. Die verschijnen hier zodra de eerste gast klaar is.</p>
      ) : (
        <div className="gallery-grid">
          {strips.map((strip) => (
            <button key={strip.id} className="gallery-item" onClick={() => setOpen(strip)}>
              <img src={stripImageUrl(strip.id)} alt={`strip van ${timeLabel(strip.at)}`} loading="lazy" />
              <span>{timeLabel(strip.at)}</span>
            </button>
          ))}
        </div>
      )}

      {open && (
        <div className="gallery-overlay" onClick={() => setOpen(null)} role="dialog" aria-label="strip groot">
          <img src={stripImageUrl(open.id)} alt="" onClick={(event) => event.stopPropagation()} />
          <div className="gallery-overlay-side" onClick={(event) => event.stopPropagation()}>
            <div className="gallery-qr">
              {qr ? <img src={qr} alt="qr-code naar deze strip" /> : <span className="gallery-qr-wait" />}
              <span>scan &amp; bewaar</span>
            </div>
            <div className="gallery-overlay-actions">
              <button className="button gallery-print" disabled={!!printing} onClick={() => void printAgain(open)}>
                {printing ?? 'Printen'}
              </button>
              <a className="button gallery-light" href={stripImageUrl(open.id, window.location.origin, true)} download>
                Downloaden
              </a>
              <button className="button gallery-light" onClick={() => setOpen(null)}>
                Sluiten
              </button>
              <button className="button gallery-light gallery-remove" disabled={wiping} onClick={() => void removeOne(open)}>
                {wiping ? 'Verwijderen…' : 'Verwijderen'}
              </button>
            </div>
          </div>
        </div>
      )}
      {strips.length > 0 && (
        <button className="button quiet gallery-wipe" disabled={wiping} onClick={wipeAll}>
          {wiping ? 'Wissen…' : 'Alles wissen (reset)'}
        </button>
      )}
    </div>
  )
}

// a screen at the party that keeps showing the strips: the newest ones first,
// and a fresh strip jumps to the front the moment it comes in
export function Slideshow() {
  const { code, setCode, strips, error, load } = useCode(false, true)
  const [start, setStart] = useState(0)
  const [fresh, setFresh] = useState<string | null>(null)
  const seenRef = useRef<Set<string> | null>(null)
  const perScreen = typeof window !== 'undefined' && window.innerWidth > window.innerHeight ? 3 : 1

  // look for new strips every minute. every look lists the storage, and the
  // free vercel plan allows 2,000 of those writes and lists a month, so the
  // slideshow must not use them up during the party
  useEffect(() => {
    if (!code || !strips) return
    const timer = window.setInterval(() => void load(code), 60000)
    return () => window.clearInterval(timer)
  }, [code, strips, load])

  // a new strip goes to the front, with a "nieuw" tag on it for a little while
  useEffect(() => {
    if (!strips) return
    const ids = new Set(strips.map((strip) => strip.id))
    if (seenRef.current) {
      const newest = strips.find((strip) => !seenRef.current?.has(strip.id))
      if (newest) {
        setFresh(newest.id)
        setStart(0)
      }
    }
    seenRef.current = ids
  }, [strips])

  // and otherwise the screen moves along one set at a time
  useEffect(() => {
    if (!strips || strips.length <= perScreen) return
    const timer = window.setInterval(() => {
      setFresh(null)
      setStart((current) => (current + perScreen >= strips.length ? 0 : current + perScreen))
    }, 7000)
    return () => window.clearInterval(timer)
  }, [strips, perScreen])

  if (!strips) {
    return <CodeGate error={error} onCode={(attempt) => void load(attempt).then((ok) => ok && setCode(attempt))} />
  }

  const showing = strips.slice(start, start + perScreen)

  function fullscreen() {
    document.documentElement.requestFullscreen?.().catch(() => undefined)
  }

  return (
    <div className="slideshow" onClick={fullscreen}>
      <p className="slideshow-title">
        {PARTY_NAME} <span>· {PARTY_DATE}</span>
      </p>
      {showing.length === 0 ? (
        <p className="slideshow-empty">De eerste strips komen er zo aan…</p>
      ) : (
        <div className="slideshow-row" key={`${start}-${showing.map((strip) => strip.id).join()}`}>
          {showing.map((strip) => (
            <figure key={strip.id} className="slideshow-strip">
              {strip.id === fresh && <span className="slideshow-new">nieuw!</span>}
              <img src={stripImageUrl(strip.id)} alt="" />
            </figure>
          ))}
        </div>
      )}
      <p className="slideshow-foot">Ook op de foto? De photobooth staat hiernaast.</p>
    </div>
  )
}
