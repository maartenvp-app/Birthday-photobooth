import { useState } from 'react'
import { isStripId, stripImageUrl } from '../lib/handoff'
import { PARTY_NAME } from '../lib/config'
import '../styles/photo.css'

// what a guest's phone opens after scanning the booth's qr code: their strip,
// and the quickest way into their own photos
export function Photo() {
  const id = new URLSearchParams(window.location.search).get('id')
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!isStripId(id)) {
    return (
      <div className="photo-page">
        <p className="photo-title">{PARTY_NAME}</p>
        <p className="photo-note">Deze link klopt niet. Scan de QR-code bij de photobooth nog een keer.</p>
      </div>
    )
  }

  const url = stripImageUrl(id)
  const download = stripImageUrl(id, window.location.origin, true)
  // an iphone's share sheet has "bewaar afbeelding" in it, so that is the way
  // in there. android's share sheet has no save option at all, so everyone
  // else gets a plain download, which lands in the gallery
  const isApple =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

  async function save() {
    setBusy(true)
    setNote(null)
    try {
      const response = await fetch(url)
      const blob = await response.blob()
      const file = new File([blob], 'femke26-tom60.jpg', { type: 'image/jpeg' })
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] })
      } else {
        window.location.href = download
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        setNote('Dat lukte niet. Houd de foto ingedrukt en kies "Bewaar in Foto’s".')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="photo-page">
      <p className="photo-title">{PARTY_NAME}</p>
      <img className="photo-strip" src={url} alt="jouw fotostrip" />
      {isApple ? (
        <>
          <button className="button" disabled={busy} onClick={save}>
            {busy ? 'Even geduld…' : 'Bewaar in mijn foto’s'}
          </button>
          <a className="photo-link" href={download} download="femke26-tom60.jpg">
            of download het bestand
          </a>
        </>
      ) : (
        <a className="button" href={download} download="femke26-tom60.jpg">
          Opslaan op mijn telefoon
        </a>
      )}
      <p className="photo-note">
        {note ??
          (isApple
            ? 'Kies in het menu dat opent "Bewaar afbeelding". Lukt dat niet? Houd de foto ingedrukt en kies "Bewaar in Foto’s".'
            : 'De foto komt in je Downloads en staat daarna ook in je Galerij of Google Foto’s. Of houd de foto ingedrukt en kies "Afbeelding downloaden".')}
      </p>
    </div>
  )
}
