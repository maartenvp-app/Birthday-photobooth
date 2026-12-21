// how the receipts print, set on the settings page at the party and kept on
// this device (the ipad that prints), so they survive a reload
export type PrintSettings = {
  // printer heat: 0 light, 1 normal, 2 dark
  density: 0 | 1 | 2
  // the photos' tones, -40 (darker) .. 40 (lighter)
  brightness: number
  // local contrast, 0 (soft) .. 1.2 (lots)
  contrast: number
}

export const DEFAULT_PRINT: PrintSettings = { density: 1, brightness: 0, contrast: 0.6 }
const KEY = 'print-settings'

export function getPrintSettings(): PrintSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<PrintSettings> | null
    if (!saved) return DEFAULT_PRINT
    const density = saved.density === 0 || saved.density === 2 ? saved.density : 1
    const brightness = typeof saved.brightness === 'number' ? Math.max(-40, Math.min(40, saved.brightness)) : 0
    const contrast = typeof saved.contrast === 'number' ? Math.max(0, Math.min(1.2, saved.contrast)) : 0.6
    return { density, brightness, contrast }
  } catch {
    return DEFAULT_PRINT
  }
}

export function setPrintSettings(settings: PrintSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // a browser that keeps nothing just prints with the defaults after a reload
  }
}
