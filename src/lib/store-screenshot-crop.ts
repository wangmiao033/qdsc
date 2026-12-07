import {
  STORE_OUTPUT_SIZES,
  STORE_SCREENSHOT_SLOTS,
  STORE_ZIP_ROOT,
  type StoreOutputSize,
  type StoreScreenshotMaster,
} from '@/data/store-screenshot-spec'
import { getStoreMasterZipBasename } from '@/lib/store-screenshot-masters'

export interface StoreCropAdjust {
  /** 裁剪中心点（源图归一化 0~1） */
  focusX: number
  focusY: number
  /** 放大倍数，>=1，越大裁切区域越小 */
  zoom: number
}

export const DEFAULT_STORE_CROP_ADJUST: StoreCropAdjust = {
  focusX: 0.5,
  focusY: 0.5,
  zoom: 1,
}

export interface StoreScreenshotSource {
  slotIndex: number
  file: File
  name: string
  width: number
  height: number
  size: number
  previewUrl: string
  image: HTMLImageElement
}

export interface StoreScreenshotOutput {
  id: string
  slotIndex: number
  sizeKey: string
  width: number
  height: number
  path: string
  name: string
  blob: Blob
  url: string
  compressed: boolean
  originalSize: number
}

export interface StoreOutputCompressionOptions {
  maxBytes: number
}

export const STORE_OPTIONAL_MAX_FILE_BYTES = 400 * 1024

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('图片解码失败'))
    image.src = url
  })
}

export function clampCropAdjust(adjust: StoreCropAdjust): StoreCropAdjust {
  return {
    focusX: Math.min(1, Math.max(0, adjust.focusX)),
    focusY: Math.min(1, Math.max(0, adjust.focusY)),
    zoom: Math.min(4, Math.max(1, adjust.zoom)),
  }
}

/** cover 铺满，无留边；按焦点与缩放裁切源图区域 */
export function computeCoverSourceRect(
  sourceW: number,
  sourceH: number,
  targetW: number,
  targetH: number,
  adjust: StoreCropAdjust
) {
  const targetRatio = targetW / targetH
  const sourceRatio = sourceW / sourceH
  let cropW: number
  let cropH: number

  if (sourceRatio > targetRatio) {
    cropH = sourceH
    cropW = cropH * targetRatio
  } else {
    cropW = sourceW
    cropH = cropW / targetRatio
  }

  const zoom = Math.max(1, adjust.zoom)
  cropW /= zoom
  cropH /= zoom

  let sx = adjust.focusX * sourceW - cropW / 2
  let sy = adjust.focusY * sourceH - cropH / 2
  sx = Math.max(0, Math.min(sourceW - cropW, sx))
  sy = Math.max(0, Math.min(sourceH - cropH, sy))

  return { sx, sy, sw: cropW, sh: cropH }
}

export interface SafeZoneMetrics {
  /** 源图坐标系下的公共安全区 */
  sourceRect: { sx: number; sy: number; sw: number; sh: number }
  /** 公共安全区映射到当前预览目标画布上的归一化坐标 (0~1) */
  previewNormalized: { x: number; y: number; w: number; h: number }
  /** 原图四边最大被裁掉的比例 (0~1) */
  trimRatio: { top: number; bottom: number; left: number; right: number }
}

/**
 * 计算一组目标尺寸在当前调整参数下的公共安全区（所有尺寸裁切框的交集）
 */
export function computeGroupSafeZone(
  sourceW: number,
  sourceH: number,
  activeTarget: StoreOutputSize,
  groupSizes: StoreOutputSize[],
  adjust: StoreCropAdjust
): SafeZoneMetrics {
  const clamped = clampCropAdjust(adjust)
  const sizes = groupSizes.length > 0 ? groupSizes : [activeTarget]
  const activeRect = computeCoverSourceRect(sourceW, sourceH, activeTarget.width, activeTarget.height, clamped)

  let left = 0
  let top = 0
  let right = sourceW
  let bottom = sourceH

  for (const size of sizes) {
    const r = computeCoverSourceRect(sourceW, sourceH, size.width, size.height, clamped)
    left = Math.max(left, r.sx)
    top = Math.max(top, r.sy)
    right = Math.min(right, r.sx + r.sw)
    bottom = Math.min(bottom, r.sy + r.sh)
  }

  const sw = Math.max(0, right - left)
  const sh = Math.max(0, bottom - top)

  const px = activeRect.sw > 0 ? (left - activeRect.sx) / activeRect.sw : 0
  const py = activeRect.sh > 0 ? (top - activeRect.sy) / activeRect.sh : 0
  const pw = activeRect.sw > 0 ? sw / activeRect.sw : 1
  const ph = activeRect.sh > 0 ? sh / activeRect.sh : 1

  return {
    sourceRect: { sx: left, sy: top, sw, sh },
    previewNormalized: {
      x: Math.max(0, Math.min(1, px)),
      y: Math.max(0, Math.min(1, py)),
      w: Math.max(0, Math.min(1, pw)),
      h: Math.max(0, Math.min(1, ph)),
    },
    trimRatio: {
      top: sourceH > 0 ? top / sourceH : 0,
      bottom: sourceH > 0 ? (sourceH - bottom) / sourceH : 0,
      left: sourceW > 0 ? left / sourceW : 0,
      right: sourceW > 0 ? (sourceW - right) / sourceW : 0,
    },
  }
}

/**
 * 在预览 Canvas 上叠加绘制当前母版组的公共安全线
 */
export function drawSafeZoneOverlay(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  metrics: SafeZoneMetrics
) {
  const { x, y, w, h } = metrics.previewNormalized
  const rx = Math.round(x * canvasW) + 0.5
  const ry = Math.round(y * canvasH) + 0.5
  const rw = Math.max(0, Math.round(w * canvasW) - 1)
  const rh = Math.max(0, Math.round(h * canvasH) - 1)

  ctx.save()

  // 安全区外轻度暗色提示（表示在同组其他尺寸中可能被裁掉的区域）
  ctx.fillStyle = 'rgba(239, 68, 68, 0.16)'
  if (ry > 1) ctx.fillRect(0, 0, canvasW, ry)
  if (ry + rh < canvasH - 1) ctx.fillRect(0, ry + rh, canvasW, canvasH - (ry + rh))
  if (rx > 1) ctx.fillRect(0, ry, rx, rh)
  if (rx + rw < canvasW - 1) ctx.fillRect(rx + rw, ry, canvasW - (rx + rw), rh)

  // 安全线边框（高对比双色虚线）
  ctx.lineWidth = 1.5
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)'
  ctx.setLineDash([5, 4])
  ctx.strokeRect(rx, ry, rw, rh)

  ctx.strokeStyle = '#22c55e'
  ctx.lineDashOffset = 4
  ctx.strokeRect(rx, ry, rw, rh)
  ctx.setLineDash([])

  // 中心十字准星
  const cx = canvasW / 2
  const cy = canvasH / 2
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(cx - 8, cy)
  ctx.lineTo(cx + 8, cy)
  ctx.moveTo(cx, cy - 8)
  ctx.lineTo(cx, cy + 8)
  ctx.stroke()

  // 角标文字
  const label = '安全区'
  ctx.font = 'bold 10px sans-serif'
  const textW = ctx.measureText(label).width
  const badgeX = Math.min(Math.max(4, rx + 4), canvasW - textW - 12)
  const badgeY = Math.min(Math.max(4, ry + 4), canvasH - 18)
  ctx.fillStyle = 'rgba(22, 163, 74, 0.9)'
  ctx.fillRect(badgeX, badgeY, textW + 8, 15)
  ctx.fillStyle = '#ffffff'
  ctx.fillText(label, badgeX + 4, badgeY + 11)

  ctx.restore()
}

/**
 * 生成透明背景 PNG 安全线参考图（供 PS / Figma 垫底制作母版）
 */
export async function generateSafeZoneGuidePng(
  master: StoreScreenshotMaster,
  groupSizes: StoreOutputSize[]
): Promise<{ blob: Blob; fileName: string }> {
  const [masterW, masterH] = master.master.split('x').map(Number)
  const canvas = document.createElement('canvas')
  canvas.width = masterW
  canvas.height = masterH
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 初始化失败')

  ctx.clearRect(0, 0, masterW, masterH)

  // 外框线（母版画布边界）
  ctx.strokeStyle = 'rgba(59, 130, 246, 0.9)'
  ctx.lineWidth = Math.max(2, Math.round(Math.min(masterW, masterH) * 0.003))
  ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, masterW - ctx.lineWidth, masterH - ctx.lineWidth)

  // 各目标尺寸居中裁切线
  const fontSize = Math.max(18, Math.round(Math.min(masterW, masterH) * 0.024))
  ctx.font = `bold ${fontSize}px sans-serif`

  const sizes = groupSizes.length > 0 ? groupSizes : [{ key: master.master, width: masterW, height: masterH }]
  let safeLeft = 0
  let safeTop = 0
  let safeRight = masterW
  let safeBottom = masterH

  sizes.forEach((size, idx) => {
    const r = computeCoverSourceRect(masterW, masterH, size.width, size.height, DEFAULT_STORE_CROP_ADJUST)
    safeLeft = Math.max(safeLeft, r.sx)
    safeTop = Math.max(safeTop, r.sy)
    safeRight = Math.min(safeRight, r.sx + r.sw)
    safeBottom = Math.min(safeBottom, r.sy + r.sh)

    ctx.save()
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)'
    ctx.lineWidth = Math.max(2, Math.round(Math.min(masterW, masterH) * 0.0025))
    ctx.setLineDash([12, 8])
    ctx.strokeRect(r.sx, r.sy, r.sw, r.sh)
    ctx.setLineDash([])
    ctx.fillStyle = 'rgba(245, 158, 11, 0.95)'
    ctx.fillText(size.key, r.sx + 14, r.sy + fontSize + 10 + idx * (fontSize + 6))
    ctx.restore()
  })

  // 公共安全区高亮框
  const safeW = Math.max(0, Math.round(safeRight - safeLeft))
  const safeH = Math.max(0, Math.round(safeBottom - safeTop))
  const padTop = Math.round(safeTop)
  const padBottom = Math.round(masterH - safeBottom)
  const padLeft = Math.round(safeLeft)
  const padRight = Math.round(masterW - safeRight)

  ctx.save()
  ctx.strokeStyle = 'rgba(34, 197, 94, 1)'
  ctx.lineWidth = Math.max(4, Math.round(Math.min(masterW, masterH) * 0.005))
  ctx.strokeRect(safeLeft, safeTop, safeW, safeH)

  const title = `安全区 ${safeW}×${safeH}（Logo / 文字 / 核心主体请放此框内）`
  const sub = `画布 ${masterW}×${masterH} · 留边 上${padTop} 下${padBottom} 左${padLeft} 右${padRight} px`
  ctx.font = `bold ${fontSize}px sans-serif`
  ctx.textAlign = 'center'
  ctx.fillStyle = 'rgba(22, 163, 74, 0.92)'
  const boxW = Math.min(masterW - 40, Math.max(ctx.measureText(title).width, ctx.measureText(sub).width) + 40)
  const boxH = fontSize * 2.8 + 24
  const bx = (masterW - boxW) / 2
  const by = safeTop + (safeH - boxH) / 2
  ctx.fillRect(bx, by, boxW, boxH)
  ctx.fillStyle = '#ffffff'
  ctx.fillText(title, masterW / 2, by + fontSize + 10)
  ctx.font = `${Math.round(fontSize * 0.85)}px sans-serif`
  ctx.fillText(sub, masterW / 2, by + fontSize * 2.2 + 12)
  ctx.restore()

  const blob = await canvasToPngBlob(canvas)
  const fileName = `安全线参考_${master.master}_${master.code}.png`
  return { blob, fileName }
}

export function drawStoreScreenshotCrop(
  image: HTMLImageElement,
  target: StoreOutputSize,
  adjust: StoreCropAdjust
) {
  const canvas = document.createElement('canvas')
  canvas.width = target.width
  canvas.height = target.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 初始化失败')

  const rect = computeCoverSourceRect(
    image.naturalWidth || image.width,
    image.naturalHeight || image.height,
    target.width,
    target.height,
    clampCropAdjust(adjust)
  )

  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, target.width, target.height)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(
    image,
    rect.sx,
    rect.sy,
    rect.sw,
    rect.sh,
    0,
    0,
    target.width,
    target.height
  )

  return canvas
}

export function canvasToPngBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('PNG 编码失败'))
    }, 'image/png')
  })
}

export function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('JPG 编码失败'))
    }, 'image/jpeg', quality)
  })
}

async function encodeStoreScreenshot(
  canvas: HTMLCanvasElement,
  compression?: StoreOutputCompressionOptions
) {
  const pngBlob = await canvasToPngBlob(canvas)
  if (!compression || pngBlob.size <= compression.maxBytes) {
    return {
      blob: pngBlob,
      extension: 'png' as const,
      compressed: false,
      originalSize: pngBlob.size,
    }
  }

  // PNG 没有可控的浏览器质量参数；仅对超限文件改用 JPG，并二分寻找限制内的最高质量。
  let low = 0.01
  let high = 0.92
  let best = await canvasToJpegBlob(canvas, low)

  for (let i = 0; i < 10; i += 1) {
    const quality = (low + high) / 2
    const candidate = await canvasToJpegBlob(canvas, quality)
    if (candidate.size <= compression.maxBytes) {
      best = candidate
      low = quality
    } else {
      high = quality
    }
  }

  return {
    blob: best,
    extension: 'jpg' as const,
    compressed: true,
    originalSize: pngBlob.size,
  }
}

export async function readStoreScreenshotSource(
  slotIndex: number,
  file: File
): Promise<StoreScreenshotSource> {
  const previewUrl = URL.createObjectURL(file)
  try {
    const image = await loadImage(previewUrl)
    const width = image.naturalWidth || image.width
    const height = image.naturalHeight || image.height
    if (!width || !height) throw new Error('无法读取图片尺寸')
    return {
      slotIndex,
      file,
      name: file.name,
      width,
      height,
      size: file.size,
      previewUrl,
      image,
    }
  } catch (error) {
    URL.revokeObjectURL(previewUrl)
    throw error
  }
}

export function buildStoreOutputPath(sizeKey: string, slotFileName: string, extension = 'png') {
  return `${STORE_ZIP_ROOT}/${sizeKey}/${slotFileName}.${extension}`
}

export type StoreZipPackMode = 'current' | 'all'

/** 下载 ZIP 文件名：当前母版以母版命名，全部尺寸用固定前缀 */
export function buildStoreScreenshotZipFileName(
  outputs: StoreScreenshotOutput[],
  options: { mode: StoreZipPackMode; master?: StoreScreenshotMaster }
) {
  const count = outputs.length
  if (count === 0) return 'store-screenshot.zip'

  if (options.mode === 'all' || !options.master) {
    return `store-screenshot_全部${STORE_OUTPUT_SIZES.length}尺寸_${count}files.zip`
  }

  const base = getStoreMasterZipBasename(options.master)
  let fileName = `${base}_${count}files.zip`
  if (fileName.length > 220) {
    fileName = `${options.master.master}_${options.master.code}_${count}files.zip`
  }
  return fileName
}

/** ZIP 内根目录名（与压缩包主名一致） */
export function getStoreScreenshotZipRootFolder(options: {
  mode: StoreZipPackMode
  master?: StoreScreenshotMaster
}) {
  if (options.mode === 'all' || !options.master) {
    return STORE_ZIP_ROOT
  }
  return getStoreMasterZipBasename(options.master)
}

export async function generateStoreScreenshotOutputs(
  sources: StoreScreenshotSource[],
  adjusts: Record<number, StoreCropAdjust>,
  targetSizes: StoreOutputSize[],
  onProgress?: (percent: number) => void,
  compression?: StoreOutputCompressionOptions
) {
  const outputs: StoreScreenshotOutput[] = []
  let failed = 0
  const total = targetSizes.length * sources.length
  let done = 0

  const orderedSources = [...sources].sort((a, b) => a.slotIndex - b.slotIndex)

  for (const source of orderedSources) {
    const adjust = clampCropAdjust(adjusts[source.slotIndex] || DEFAULT_STORE_CROP_ADJUST)
    const slotMeta = STORE_SCREENSHOT_SLOTS.find(slot => slot.index === source.slotIndex)
    const fileStem = slotMeta?.fileName || String(source.slotIndex).padStart(2, '0')

    for (const size of targetSizes) {
      try {
        const canvas = drawStoreScreenshotCrop(source.image, size, adjust)
        const encoded = await encodeStoreScreenshot(canvas, compression)
        const { blob } = encoded
        const path = buildStoreOutputPath(size.key, fileStem, encoded.extension)
        const url = URL.createObjectURL(blob)
        outputs.push({
          id: `${source.slotIndex}-${size.key}`,
          slotIndex: source.slotIndex,
          sizeKey: size.key,
          width: size.width,
          height: size.height,
          path,
          name: `${fileStem}.${encoded.extension}`,
          blob,
          url,
          compressed: encoded.compressed,
          originalSize: encoded.originalSize,
        })
      } catch {
        failed += 1
      } finally {
        done += 1
        if (total > 0) onProgress?.(Math.round((done / total) * 100))
      }
    }
  }

  return { outputs, failed }
}

/** 生成全部 Store Screenshot 尺寸 */
export async function generateAllStoreScreenshotOutputs(
  sources: StoreScreenshotSource[],
  adjusts: Record<number, StoreCropAdjust>,
  onProgress?: (percent: number) => void,
  compression?: StoreOutputCompressionOptions
) {
  return generateStoreScreenshotOutputs(sources, adjusts, STORE_OUTPUT_SIZES, onProgress, compression)
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}
