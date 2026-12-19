// hands one strip back out of the private blob store, for the page a guest's
// phone opens after scanning the qr code. only ids the booth made are served.
import { get } from '@vercel/blob'

const STRIP_ID = /^femke26-tom60-[A-Za-z0-9_-]{8,64}$/

export async function GET(request) {
  const params = new URL(request.url).searchParams
  const id = params.get('id') ?? ''
  if (!STRIP_ID.test(id)) return new Response('not found', { status: 404 })

  let result
  try {
    result = await get(`strips/${id}.jpg`, { access: 'private' })
  } catch (error) {
    console.error('blob read failed', error)
    return new Response('not available', { status: 502 })
  }
  if (!result || result.statusCode !== 200) return new Response('not found', { status: 404 })

  const headers = {
    'content-type': 'image/jpeg',
    // a strip never changes once it is made
    'cache-control': 'private, max-age=31536000, immutable',
  }
  if (params.get('download') === '1') {
    headers['content-disposition'] = 'attachment; filename="femke26-tom60.jpg"'
  }
  return new Response(result.stream, { headers })
}
