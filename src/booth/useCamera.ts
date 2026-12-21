import { useCallback, useEffect, useState } from 'react'

export type Facing = 'user' | 'environment'

export type CameraState = {
  status: 'idle' | 'starting' | 'live' | 'error'
  message: string
}

function describeError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'de camera is geblokkeerd. geef deze site toegang tot de camera en tik op opnieuw.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'er is geen camera gevonden op dit apparaat.'
  }
  if (name === 'NotReadableError') {
    return 'een andere app gebruikt de camera al. sluit die en tik op opnieuw.'
  }
  if (!window.isSecureContext) {
    return 'de camera werkt alleen via https. open de vercel-link in plaats van een gewoon http-adres.'
  }
  return 'de camera wil niet starten. tik op opnieuw.'
}

// one camera stream for the whole app: going from the booth to the settings
// page and back keeps it open, because bluefy asks for permission again for
// every new stream
const sharedStream: { current: MediaStream | null } = { current: null }

export function useCamera(videoRef: React.RefObject<HTMLVideoElement>) {
  const [facing, setFacing] = useState<Facing>('user')
  const [state, setState] = useState<CameraState>({ status: 'idle', message: '' })
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false)
  const streamRef = sharedStream

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }, [videoRef])

  const start = useCallback(
    async (nextFacing: Facing = facing) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setState({ status: 'error', message: 'deze browser kan de camera niet gebruiken. probeer chrome of safari.' })
        return
      }
      // the stream stays open between guests: bluefy (and other ipad browsers)
      // ask for camera permission every time a new one is opened, so an open
      // stream is simply attached again instead
      const open = streamRef.current
      if (open && nextFacing === facing && open.getVideoTracks().some((track) => track.readyState === 'live')) {
        const video = videoRef.current
        if (video && video.srcObject !== open) {
          video.srcObject = open
          await video.play().catch(() => undefined)
        }
        setState({ status: 'live', message: '' })
        return
      }
      setState({ status: 'starting', message: '' })
      stop()
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: nextFacing },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        })
        streamRef.current = stream
        setFacing(nextFacing)
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          video.playsInline = true
          video.muted = true
          await video.play().catch(() => undefined)
        }
        setState({ status: 'live', message: '' })

        // the device list only carries labels once permission is granted, which
        // is why the flip button only appears after the first successful start
        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [])
        setHasMultipleCameras(devices.filter((device) => device.kind === 'videoinput').length > 1)
      } catch (error) {
        setState({ status: 'error', message: describeError(error) })
      }
    },
    [facing, stop, videoRef],
  )

  const flip = useCallback(() => {
    start(facing === 'user' ? 'environment' : 'user')
  }, [facing, start])

  // the video element only mounts once the booth leaves the intro screen, so
  // the stream is re-attached whenever a fresh element shows up
  useEffect(() => {
    const video = videoRef.current
    const stream = streamRef.current
    if (!video || !stream || video.srcObject === stream) return
    video.srcObject = stream
    video.play().catch(() => undefined)
  })

  // leaving the page only lets go of the video element; the stream stays open
  useEffect(
    () => () => {
      if (videoRef.current) videoRef.current.srcObject = null
    },
    [videoRef],
  )

  return { state, facing, start, stop, flip, hasMultipleCameras }
}
