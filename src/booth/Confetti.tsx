// slow falling confetti behind the start screen. the pieces are fixed (not
// random on each render), so the screen looks the same every time
const COLOURS = ['#ff4f8b', '#f4d27a', '#7fd3ff', '#b6f09c', '#ffffff', '#c38bff']

const PIECES = Array.from({ length: 42 }, (_, index) => {
  const seed = (index * 9301 + 49297) % 233280
  const r = (n: number) => ((seed * (n + 3)) % 1000) / 1000
  return {
    left: `${Math.round(r(1) * 100)}%`,
    delay: `${-(r(2) * 14).toFixed(2)}s`,
    duration: `${(9 + r(3) * 9).toFixed(2)}s`,
    size: 6 + Math.round(r(4) * 8),
    colour: COLOURS[index % COLOURS.length],
    round: index % 3 === 0,
    drift: `${Math.round((r(5) - 0.5) * 120)}px`,
  }
})

export default function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {PIECES.map((piece, index) => (
        <span
          key={index}
          style={{
            left: piece.left,
            width: piece.size,
            height: piece.round ? piece.size : piece.size * 0.45,
            background: piece.colour,
            borderRadius: piece.round ? '50%' : 2,
            animationDelay: piece.delay,
            animationDuration: piece.duration,
            ['--drift' as string]: piece.drift,
          }}
        />
      ))}
    </div>
  )
}

// the light bulbs round a photo booth's sign, lighting up one after another
export function Bulbs({ count }: { count: number }) {
  return (
    <span className="bulbs">
      {Array.from({ length: count }, (_, index) => (
        <span key={index} className="bulb" style={{ animationDelay: `${(index % 3) * 0.4}s` }} />
      ))}
    </span>
  )
}
