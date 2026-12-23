export type FocalPoint = 'center' | 'top' | 'bottom' | 'left' | 'right'
export type Position = { x: number; y: number }
type Dimensions = { width: number; height: number }

export function alignment(point: FocalPoint): Position {
  return {
    x: point === 'left' ? 0 : point === 'right' ? 1 : 0.5,
    y: point === 'top' ? 0 : point === 'bottom' ? 1 : 0.5,
  }
}

// Position is the fraction of the excess to trim from the left/top.
// Keep floating-point precision until drawImage so preview and export agree.
export function cropRect(source: Dimensions, target: Dimensions, position: Position) {
  const scale = Math.max(target.width / source.width, target.height / source.height)
  const sw = Math.min(source.width, target.width / scale)
  const sh = Math.min(source.height, target.height / scale)
  return {
    sx: (source.width - sw) * position.x,
    sy: (source.height - sh) * position.y,
    sw,
    sh,
    scale,
    loss: 1 - (sw * sh) / (source.width * source.height),
  }
}

export function normalizeSearch(text: string) {
  return text
    .toLowerCase()
    .replace(/[×＊*ｘ]/g, 'x')
    .replace(/\s/g, '')
}

export interface Region {
  label: '人物' | 'Logo' | '文字'
  left: number
  top: number
  right: number
  bottom: number
}

export function clippedRegions(source: Dimensions, rect: ReturnType<typeof cropRect>, regions: Region[]) {
  return regions.filter(
    (r) =>
      r.left < (rect.sx * 1000) / source.width ||
      r.top < (rect.sy * 1000) / source.height ||
      r.right > ((rect.sx + rect.sw) * 1000) / source.width ||
      r.bottom > ((rect.sy + rect.sh) * 1000) / source.height
  )
}
