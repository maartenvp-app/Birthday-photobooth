function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('could not encode the strip'))
    }, 'image/png')
  })
}

function fileName(kind = 'strip'): string {
  const now = new Date()
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('')
  return `femke26-tom60-${kind === 'strip' ? '' : `${kind}-`}${stamp}.png`
}

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// on an iphone a download lands in files, not the camera roll, and the share
// sheet's "save image" is the only way into photos. android's share sheet has
// no save option at all, while a plain download shows up in the gallery, so
// only apple devices get the sheet
function isApple(): boolean {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
}

function wantsShareSheet(): boolean {
  return canShareStrip() && isApple()
}

export type SavedTo = 'photos' | 'downloads' | 'cancelled'

export async function saveStrip(canvas: HTMLCanvasElement, kind = 'strip'): Promise<SavedTo> {
  const blob = await canvasToBlob(canvas)
  const name = fileName(kind)

  if (wantsShareSheet()) {
    const file = new File([blob], name, { type: 'image/png' })
    if (navigator.canShare({ files: [file] })) {
      try {
        // the file on its own: adding text to the share takes "save image" off
        // the sheet on ios
        await navigator.share({ files: [file] })
        return 'photos'
      } catch (error) {
        // backing out of the sheet is a decision, not a failure
        if (error instanceof Error && error.name === 'AbortError') return 'cancelled'
      }
    }
  }

  downloadBlob(blob, name)
  return 'downloads'
}

export function canShareStrip(): boolean {
  return typeof navigator.canShare === 'function' && typeof navigator.share === 'function'
}

export type Shared = 'shared' | 'cancelled' | 'unavailable'

export async function shareStrip(canvas: HTMLCanvasElement, text: string): Promise<Shared> {
  if (!canShareStrip()) return 'unavailable'
  const blob = await canvasToBlob(canvas)
  const file = new File([blob], fileName(), { type: 'image/png' })
  if (!navigator.canShare({ files: [file] })) return 'unavailable'
  try {
    await navigator.share({ files: [file], text })
    return 'shared'
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return 'cancelled'
    return 'unavailable'
  }
}

// the plain download, for when sharing is not on offer at all
export async function downloadStrip(canvas: HTMLCanvasElement): Promise<void> {
  downloadBlob(await canvasToBlob(canvas), fileName())
}
