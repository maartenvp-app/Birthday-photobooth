import { Booth } from './pages/Booth'
import { Photo } from './pages/Photo'
import { Gallery, Slideshow } from './pages/Gallery'

// a guest who scanned the qr code lands on their own strip, nothing else
const ON_PHOTO_PAGE = window.location.pathname.startsWith('/foto')
// every strip of the night, behind a code, and the same as a slideshow
const ON_GALLERY = window.location.pathname.startsWith('/galerij')
const ON_SLIDESHOW = window.location.pathname.startsWith('/dia')

export function App() {
  if (ON_PHOTO_PAGE) return <Photo />
  if (ON_GALLERY) return <Gallery />
  if (ON_SLIDESHOW) return <Slideshow />
  return <Party />
}

// the booth opens straight onto its own start screen
function Party() {
  return (
    <div className="layer booth-layer settled">
      <Booth />
    </div>
  )
}
