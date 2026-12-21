import { useEffect, useState } from 'react'
import { canPrintReceipts, connectPrinter, getPrinterState, onPrinterState } from '../lib/receipt'

// a small button for whoever sets up the booth: pair the printer once at the
// start of the evening, and see whether it is still connected
export default function PrinterChip() {
  const [state, setState] = useState(getPrinterState())
  const [error, setError] = useState(false)
  useEffect(() => onPrinterState(setState), [])
  if (!canPrintReceipts()) return null

  const label =
    state === 'ready'
      ? '● printer klaar'
      : state === 'connecting'
        ? 'printer verbinden…'
        : state === 'lost'
          ? 'printer kwijt · tik'
          : error
            ? 'niet gelukt · tik'
            : 'printer koppelen'

  return (
    <button
      className={`corner-link printer-chip ${state}`}
      onClick={async () => {
        setError(false)
        try {
          await connectPrinter()
        } catch {
          setError(true)
        }
      }}
    >
      {label}
    </button>
  )
}
