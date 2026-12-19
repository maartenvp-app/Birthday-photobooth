// the list of every strip of the night, for the gallery and the slideshow.
// behind a code, so the link alone does not show anyone all the photos.
import { list } from '@vercel/blob'

const CODE = process.env.GALLERY_CODE || '2660'

export async function GET(request) {
  const code = new URL(request.url).searchParams.get('code') ?? ''
  if (code !== CODE) return Response.json({ error: 'wrong-code' }, { status: 401 })

  const strips = []
  let cursor
  try {
    do {
      const page = await list({ prefix: 'strips/', limit: 1000, cursor })
      for (const blob of page.blobs) {
        strips.push({
          id: blob.pathname.replace(/^strips\//, '').replace(/\.jpg$/, ''),
          at: new Date(blob.uploadedAt).getTime(),
        })
      }
      cursor = page.hasMore ? page.cursor : undefined
    } while (cursor)
  } catch (error) {
    console.error('blob list failed', error)
    return Response.json({ error: 'not-available' }, { status: 502 })
  }

  strips.sort((a, b) => b.at - a.at)
  // the slideshow asks every few seconds: the cdn answers most of those, so the
  // store is only listed about twice a minute however many screens are open
  return Response.json(
    { strips },
    { headers: { 'cache-control': 'public, max-age=0, s-maxage=20, stale-while-revalidate=20' } },
  )
}
