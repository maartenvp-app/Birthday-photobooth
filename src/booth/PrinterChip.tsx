import { useEffect, useState } from 'react'
import { canPrintReceipts, connectPrinter, forgetPrinter, getPrinterState, onPrinterState, restorePrinter, showAllDevicesNextTime } from '../lib/receipt'

// a small button for whoever sets up the booth: pair the printer once at the
// start of the evening, see whether it is still connected, and pick another
// printer if need be
export default function PrinterChip() {
  const [state, setState] = useState(getPrinterState())
  const [error, setError] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => onPrinterState(setState), [])
  // a printer this browser already knows is looked up when the page opens
  useEffect(() => {
    void restorePrinter()
  }, [])
  if (!canPrintReceipts()) return null

  const label =
    state === 'ready'
      ? '● printer klaar'
      : state === 'connecting'
        ? 'printer verbinden…'
        : state === 'lost'
          ? 'printer kwijt'
          : error
            ? 'niet gelukt · tik'
            : 'printer koppelen'

  async function connect(choose: boolean, all = false) {
    setOpen(false)
    setError(false)
    try {
      if (choose) forgetPrinter()
      if (all) showAllDevicesNextTime()
      await connectPrinter()
    } catch {
      setError(true)
    }
  }

  return (
    <div className="printer-menu-wrap">
      <button
        className={`corner-link printer-chip ${state}`}
        aria-expanded={open}
        onClick={() => (state === 'none' && !open && !error ? void connect(false) : setOpen((value) => !value))}
      >
        {label}
        {(state !== 'none' || error) && <span aria-hidden="true"> ▾</span>}
      </button>
      {open && (
        <div className="printer-menu" role="menu">
          {state !== 'ready' && (
            <button role="menuitem" onClick={() => void connect(false)}>
              opnieuw verbinden
            </button>
          )}
          <button role="menuitem" onClick={() => void connect(true)}>
            andere printer kiezen
          </button>
          <button role="menuitem" onClick={() => void connect(true, true)}>
            alle apparaten tonen
          </button>
        </div>
      )}
    </div>
  )
}
