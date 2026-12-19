import { useState } from 'react'
import { Booth } from './pages/Booth'
import { Invite } from './pages/Invite'
import { Photo } from './pages/Photo'
import { Gallery, Slideshow } from './pages/Gallery'

// a guest who scanned the qr code lands on their own strip, nothing else
const ON_PHOTO_PAGE = window.location.pathname.startsWith('/foto')
// every strip of the night, behind a code, and the same as a slideshow
const ON_GALLERY = window.location.pathname.startsWith('/galerij')
const ON_SLIDESHOW = window.location.pathname.startsWith('/dia')

// one screen, two parts: the cake is the way in, and the booth fades up
// underneath it as the characters come apart. nothing navigates, so there is no
// reload between them
export function App() {
  if (ON_PHOTO_PAGE) return <Photo />
  if (ON_GALLERY) return <Gallery />
  if (ON_SLIDESHOW) return <Slideshow />
  return <Party />
}

function Party() {
  const [opening, setOpening] = useState(false)
  const [settled, setSettled] = useState(false)

  function openBooth() {
    // the finished strip holds for a beat, then the booth comes up over it
    window.setTimeout(() => setOpening(true), 260)
    window.setTimeout(() => setSettled(true), 980)
  }

  return (
    <>
      {!settled && (
        <div className="layer cake-layer" aria-hidden={opening}>
          <Invite onEnter={openBooth} />
        </div>
      )}
      {opening && (
        <div className={`layer booth-layer${settled ? ' settled' : ''}`}>
          <Booth />
        </div>
      )}
    </>
  )
}
