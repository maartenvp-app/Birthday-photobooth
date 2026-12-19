// takes one finished strip from the booth and puts it in vercel blob, so a guest
// can scan a qr code and carry their own copy home. the booth only calls this
// when someone taps "naar je telefoon"; nothing is uploaded otherwise.
//
// needs a blob store connected to the project (vercel dashboard → storage →
// create → blob). connecting it sets BLOB_READ_WRITE_TOKEN for you.
import { put } from '@vercel/blob'

// a strip is exported as a jpeg of well under a megabyte; anything much bigger
// is not something the booth made
const MAX_BYTES = 3 * 1024 * 1024

export async function POST(request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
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

  // the random suffix is what keeps one guest's strip from being guessed by
  // another: the url is only ever handed out through the qr code
  const blob = await put('strips/femke26-tom60.jpg', Buffer.from(bytes), {
    access: 'public',
    addRandomSuffix: true,
    contentType: 'image/jpeg',
    cacheControlMaxAge: 60 * 60 * 24 * 30,
  })
  return Response.json({ url: blob.url })
}
