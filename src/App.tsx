import { useEffect, useState } from 'react'
import { Booth } from './pages/Booth'
import { Photo } from './pages/Photo'
import { Gallery, Slideshow } from './pages/Gallery'
import { PrinterTest } from './pages/PrinterTest'
import { Settings } from './pages/Settings'
import { onNavigate } from './lib/navigate'

export function App() {
  const [path, setPath] = useState(window.location.pathname)
  useEffect(() => onNavigate(setPath), [])

  // a guest who scanned the qr code lands on their own strip, nothing else
  if (path.startsWith('/foto')) return <Photo />
  // every strip of the night, behind a code, and the same as a slideshow
  if (path.startsWith('/galerij')) return <Gallery />
  if (path.startsWith('/dia')) return <Slideshow />
  // print lighter or darker, behind the same code
  if (path.startsWith('/instellingen')) return <Settings />
  // a bench for finding out which protocol the bluetooth thermal printer speaks
  if (path.startsWith('/printertest')) return <PrinterTest />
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
