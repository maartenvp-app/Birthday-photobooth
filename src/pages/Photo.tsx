import { useState } from 'react'
import { isOurStrip } from '../lib/handoff'
import { PARTY_NAME } from '../lib/config'
import '../styles/photo.css'

// what a guest's phone opens after scanning the booth's qr code: their strip,
// and the quickest way into their own photos
export function Photo() {
  const url = new URLSearchParams(window.location.search).get('u')
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!isOurStrip(url)) {
    return (
      <div className="photo-page">
        <p className="photo-title">{PARTY_NAME}</p>
        <p className="photo-note">Deze link klopt niet. Scan de QR-code bij de photobooth nog een keer.</p>
      </div>
    )
  }

  const canShareFiles = typeof navigator.share === 'function' && typeof navigator.canShare === 'function'

  async function save() {
    setBusy(true)
    setNote(null)
    try {
      const response = await fetch(url as string)
      const blob = await response.blob()
      const file = new File([blob], 'femke26-tom60.jpg', { type: 'image/jpeg' })
      if (canShareFiles && navigator.canShare({ files: [file] })) {
        // on a phone the share sheet is the way to "bewaar afbeelding"
        await navigator.share({ files: [file] })
      } else {
        window.location.href = `${url}?download=1`
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        setNote('Dat lukte niet. Houd de foto ingedrukt en kies "Bewaar".')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="photo-page">
      <p className="photo-title">{PARTY_NAME}</p>
      <img className="photo-strip" src={url} alt="jouw fotostrip" />
      <button className="button" disabled={busy} onClick={save}>
        {busy ? 'Even geduld…' : 'Bewaar in mijn foto’s'}
      </button>
      <a className="photo-link" href={`${url}?download=1`}>
        of download het bestand
      </a>
      <p className="photo-note">{note ?? 'Lukt de knop niet? Houd de foto ingedrukt en kies "Bewaar in Foto’s".'}</p>
    </div>
  )
}
