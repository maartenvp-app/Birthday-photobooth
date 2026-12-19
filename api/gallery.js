// the list of every strip of the night, for the gallery and the slideshow.
// behind a code, so the link alone does not show anyone all the photos.
import { del, list } from '@vercel/blob'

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
  // store is only listed about four times a minute however many screens are open
  return Response.json(
    { strips },
    { headers: { 'cache-control': 'public, max-age=0, s-maxage=15' } },
  )
}

const STRIP_ID = /^femke26-tom60-[A-Za-z0-9_-]{8,64}$/

// deleting from the gallery: with an id just that one strip, without one the
// reset button, and every strip in the store goes, for good
export async function DELETE(request) {
  const params = new URL(request.url).searchParams
  const code = params.get('code') ?? ''
  if (code !== CODE) return Response.json({ error: 'wrong-code' }, { status: 401 })

  const id = params.get('id')
  if (id !== null) {
    if (!STRIP_ID.test(id)) return Response.json({ error: 'not-found' }, { status: 404 })
    try {
      const page = await list({ prefix: `strips/${id}.jpg`, limit: 1 })
      if (page.blobs.length > 0) await del(page.blobs[0].url)
    } catch (error) {
      console.error('blob delete failed', error)
      return Response.json({ error: 'not-available' }, { status: 502 })
    }
    return Response.json({ removed: 1 }, { headers: { 'cache-control': 'no-store' } })
  }

  let removed = 0
  try {
    let cursor
    do {
      const page = await list({ prefix: 'strips/', limit: 1000, cursor })
      if (page.blobs.length > 0) {
        await del(page.blobs.map((blob) => blob.url))
        removed += page.blobs.length
      }
      cursor = page.hasMore ? page.cursor : undefined
    } while (cursor)
  } catch (error) {
    console.error('blob delete failed', error)
    return Response.json({ error: 'not-available', removed }, { status: 502 })
  }
  return Response.json({ removed }, { headers: { 'cache-control': 'no-store' } })
}
