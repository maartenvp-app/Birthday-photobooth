// takes one finished strip from the booth and puts it in vercel blob. the booth
// stores every strip this way, for the gallery and the slideshow, and the qr
// code a guest scans points at the same stored copy.
//
// needs a blob store connected to the project (vercel dashboard → storage →
// create → blob). newer stores sign in with BLOB_STORE_ID and the project's
// oidc token, older ones with BLOB_READ_WRITE_TOKEN; the sdk handles both.
import { put } from '@vercel/blob'

// a strip is exported as a jpeg of well under a megabyte; anything much bigger
// is not something the booth made
const MAX_BYTES = 3 * 1024 * 1024
const STRIP_ID = /^femke26-tom60-[A-Za-z0-9_-]{8,64}$/

export async function POST(request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) {
    return Response.json({ error: 'no-storage' }, { status: 503 })
  }
  const type = request.headers.get('content-type') ?? ''
  if (!type.startsWith('image/jpeg')) {
    return Response.json({ error: 'not-a-strip' }, { status: 415 })
  }
  const bytes = new Uint8Array(await request.arrayBuffer())
  // jpeg files start ff d8 ff: a cheap check that this really is a picture
  if (bytes.length === 0 || bytes.length > MAX_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return Response.json({ error: 'not-a-strip' }, { status: 415 })
  }

  // the booth names each guest's strip once, with a long random id, and sends
  // the newest version under that name whenever the guest changes the frame
  const wanted = request.headers.get('x-strip-id') ?? ''
  const named = STRIP_ID.test(wanted)

  try {
    // the store is private: a strip is only handed out again through
    // /api/strip, by its id
    const blob = await put(named ? `strips/${wanted}.jpg` : 'strips/femke26-tom60.jpg', Buffer.from(bytes), {
      access: 'private',
      addRandomSuffix: !named,
      allowOverwrite: named,
      contentType: 'image/jpeg',
    })
    const id = blob.pathname.replace(/^strips\//, '').replace(/\.jpg$/, '')
    return Response.json({ id })
  } catch (error) {
    console.error('blob upload failed', error)
    return Response.json({ error: 'upload-failed' }, { status: 502 })
  }
}
