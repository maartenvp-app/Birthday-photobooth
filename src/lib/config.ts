// the url the invite qr code points at. set VITE_BOOTH_URL in vercel so the
// invite encodes the real deployment, or pass ?url= when testing locally.
// the public production address: the per-deploy vercel urls sit behind a
// vercel login, so a guest's phone must never be sent to one of those
const FALLBACK_BOOTH_URL = 'https://birthday-photobooth-one.vercel.app'

export function boothUrl(): string {
  const fromQuery = new URLSearchParams(window.location.search).get('url')
  if (fromQuery) return fromQuery
  const fromEnv = import.meta.env.VITE_BOOTH_URL as string | undefined
  return fromEnv || FALLBACK_BOOTH_URL
}

// the two people the party is for
export const GUESTS_OF_HONOUR = [
  { name: 'Femke', age: 26 },
  { name: 'Tom', age: 60 },
] as const

// the name of the booth itself, on the invite and in the app chrome
export const BOOTH_NAME = 'feest photobooth'
// printed on the strip, and the line the invite leads with
export const PARTY_NAME = 'Femke 26 & Tom 60'
export const PARTY_YEAR = 2027
// the day of the party, printed under the name on every strip
export const PARTY_DATE = 'zaterdag 2 januari 2027'
