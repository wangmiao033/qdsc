'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Upload, Download, X, Check, Loader2, Sparkles, Layers, Trash2, Plus, Image as ImageIcon
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Slider } from '@/components/ui/slider'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import JSZip from 'jszip'
import { saveAs } from 'file-saver'

interface IconSource {
  id: string
  name: string
  baseName: string
  width: number
  height: number
  img: HTMLImageElement
  dataUrl: string
}

interface BadgeItem {
  id: string
  name: string
  url: string
  isPreset: boolean
  img: HTMLImageElement | null
  selected: boolean
}

type OverlayMode = 'full' | 'corner'
type CornerPosition = 'br' | 'bl' | 'tr' | 'tl'
type OutputFormat = 'png' | 'jpeg' | 'webp'
type ZipMode = 'flat' | 'byBadge'

const PRESET_BADGES: Array<{ id: string; name: string; url: string }> = [
  { id: 'preset-360', name: '360', url: '/icon-badges/360.png' },
  { id: 'preset-jiuyou', name: '九游', url: '/icon-badges/jiuyou.png' },
  { id: 'preset-baidu', name: '百度', url: '/icon-badges/baidu.png' },
  { id: 'preset-mumu', name: 'MuMu', url: '/icon-badges/mumu.png' },
  { id: 'preset-leidian', name: '雷电', url: '/icon-badges/leidian.png' },
  { id: 'preset-tt', name: 'TT', url: '/icon-badges/tt.png' },
  { id: 'preset-dangle', name: '当乐', url: '/icon-badges/dangle.png' },
  { id: 'preset-xiao7', name: '小7', url: '/icon-badges/xiao7.png' },
  { id: 'preset-tianyuyou', name: '天宇游（曼巴）', url: '/icon-badges/tianyuyou.png' },
  { id: 'preset-corner-br', name: '虫虫', url: '/icon-badges/corner-br.png' },
  { id: 'preset-channel-3', name: '3字角标', url: '/icon-badges/channel-3.png' },
]

const QUICK_SIZES = [1024, 512, 256, 200, 192, 144, 114, 96, 72, 48]

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = (e) => reject(e)
    img.src = src
  })
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function compositeIconWithBadge(
  iconImg: HTMLImageElement,
  badgeImg: HTMLImageElement,
  size: number,
  options: {
    overlayMode: OverlayMode
    cornerPos: CornerPosition
    cornerScale: number
    cornerMargin: number
    radiusPct: number
    format: OutputFormat
  }
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  if (options.format === 'jpeg') {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, size, size)
  }

  ctx.save()
  if (options.radiusPct > 0) {
    const r = (size * options.radiusPct) / 100
    drawRoundedRectPath(ctx, 0, 0, size, size, r)
    ctx.clip()
  }

  // 等比居中铺满绘制 Icon 底图
  const scale = Math.max(size / iconImg.width, size / iconImg.height)
  const dw = iconImg.width * scale
  const dh = iconImg.height * scale
  const dx = (size - dw) / 2
  const dy = (size - dh) / 2
  ctx.drawImage(iconImg, dx, dy, dw, dh)

  // 绘制角标
  if (options.overlayMode === 'full') {
    ctx.drawImage(badgeImg, 0, 0, size, size)
  } else {
    const bw = (size * options.cornerScale) / 100
    const bh = (bw * badgeImg.height) / Math.max(1, badgeImg.width)
    const margin = (size * options.cornerMargin) / 100
    let bx = size - bw - margin
    let by = size - bh - margin
    if (options.cornerPos === 'bl') {
      bx = margin
      by = size - bh - margin
    } else if (options.cornerPos === 'tr') {
      bx = size - bw - margin
      by = margin
    } else if (options.cornerPos === 'tl') {
      bx = margin
      by = margin
    }
    ctx.drawImage(badgeImg, bx, by, bw, bh)
  }

  ctx.restore()
  return canvas
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), mime, quality))
}

// 将 Canvas 导出为不超过 maxKB 的 Blob（PNG 通过渐进降色深保留透明通道压缩，JPG/WebP 通过降质量压缩）
async function exportCanvasWithLimit(
  canvas: HTMLCanvasElement,
  format: OutputFormat,
  maxKB: number | null
): Promise<Blob | null> {
  const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png'
  const first = await canvasToBlob(canvas, mime, 0.95)
  if (!first || !maxKB || maxKB <= 0 || first.size <= maxKB * 1024) {
    return first
  }

  const limitBytes = maxKB * 1024

  if (format === 'jpeg' || format === 'webp') {
    let low = 0.2
    let high = 0.92
    let best: Blob = first
    for (let i = 0; i < 6; i++) {
      const mid = (low + high) / 2
      const b = await canvasToBlob(canvas, mime, mid)
      if (!b) break
      if (b.size <= limitBytes) {
        best = b
        low = mid
      } else {
        high = mid
      }
    }
    return best
  }

  // PNG：通过渐进色彩量化（减少色阶位数，保留完整 Alpha 透明圆角）大幅减小 PNG 体积
  const steps = [16, 24, 32, 42, 56, 72]
  let best: Blob = first
  const ctx = canvas.getContext('2d')!
  const origData = ctx.getImageData(0, 0, canvas.width, canvas.height)

  for (const step of steps) {
    const tmp = document.createElement('canvas')
    tmp.width = canvas.width
    tmp.height = canvas.height
    const tctx = tmp.getContext('2d')!
    const imgData = new ImageData(new Uint8ClampedArray(origData.data), canvas.width, canvas.height)
    const d = imgData.data
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue
      d[i] = Math.min(255, Math.round(d[i] / step) * step)
      d[i + 1] = Math.min(255, Math.round(d[i + 1] / step) * step)
      d[i + 2] = Math.min(255, Math.round(d[i + 2] / step) * step)
      d[i + 3] = d[i + 3] > 240 ? 255 : d[i + 3] < 15 ? 0 : Math.round(d[i + 3] / 32) * 32
    }
    tctx.putImageData(imgData, 0, 0)
    const b = await canvasToBlob(tmp, 'image/png')
    if (b) {
      if (b.size < best.size) best = b
      if (b.size <= limitBytes) return b
    }
  }
  return best
}

export function IconBadgeBatchView() {
  const { toast } = useToast()
  const iconInputRef = useRef<HTMLInputElement>(null)
  const badgeInputRef = useRef<HTMLInputElement>(null)

  const [icons, setIcons] = useState<IconSource[]>([])
  const [activeIconId, setActiveIconId] = useState<string>('')
  const [badges, setBadges] = useState<BadgeItem[]>(() =>
    PRESET_BADGES.map((b) => ({
      ...b,
      isPreset: true,
      img: null,
      selected: true,
    }))
  )

  const [overlayMode, setOverlayMode] = useState<OverlayMode>('full')
  const [cornerPos, setCornerPos] = useState<CornerPosition>('br')
  const [cornerScale, setCornerScale] = useState<number>(36)
  const [cornerMargin, setCornerMargin] = useState<number>(0)
  const [radiusPct, setRadiusPct] = useState<number>(0)
  const [useOriginalSize, setUseOriginalSize] = useState<boolean>(true)
  const [selectedSizes, setSelectedSizes] = useState<number[]>([512])
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('png')
  const [zipMode, setZipMode] = useState<ZipMode>('flat')
  const [enableMaxKB, setEnableMaxKB] = useState<boolean>(false)
  const [maxKB, setMaxKB] = useState<number>(100)
  const [isExporting, setIsExporting] = useState<boolean>(false)
  const [previewMap, setPreviewMap] = useState<Record<string, string>>({})

  const applyChongchongPreset = () => {
    setBadges((prev) =>
      prev.map((b) => ({ ...b, selected: b.id === 'preset-corner-br' }))
    )
    setOverlayMode('full')
    setUseOriginalSize(false)
    setSelectedSizes([512, 256])
    setRadiusPct(18)
    setOutputFormat('png')
    setEnableMaxKB(true)
    setMaxKB(100)
    toast({ title: '已切换为虫虫规范预设（512/256、18%圆角、PNG ≤100KB）' })
  }

  // 加载内置角标图片
  useEffect(() => {
    let cancelled = false
    PRESET_BADGES.forEach((preset) => {
      loadImage(preset.url)
        .then((img) => {
          if (cancelled) return
          setBadges((prev) =>
            prev.map((item) => (item.id === preset.id ? { ...item, img } : item))
          )
        })
        .catch(() => {
          // 忽略单个加载失败
        })
    })
    return () => {
      cancelled = true
    }
  }, [])

  const activeIcon = icons.find((i) => i.id === activeIconId) || icons[0] || null
  const selectedBadges = badges.filter((b) => b.selected && b.img)

  // 生成实时预览图
  useEffect(() => {
    if (!activeIcon) {
      setPreviewMap({})
      return
    }
    const next: Record<string, string> = {}
    for (const b of badges) {
      if (!b.img) continue
      const canvas = compositeIconWithBadge(activeIcon.img, b.img, 256, {
        overlayMode,
        cornerPos,
        cornerScale,
        cornerMargin,
        radiusPct,
        format: outputFormat,
      })
      next[b.id] = canvas.toDataURL('image/png')
    }
    setPreviewMap(next)
  }, [activeIcon, badges, overlayMode, cornerPos, cornerScale, cornerMargin, radiusPct, outputFormat])

  const handleIconFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'))
      if (files.length === 0) return

      const loaded: IconSource[] = []
      for (const file of files) {
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result || ''))
          reader.readAsDataURL(file)
        })
        try {
          const img = await loadImage(dataUrl)
          loaded.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: file.name,
            baseName: file.name.replace(/\.[^.]+$/, ''),
            width: img.width,
            height: img.height,
            img,
            dataUrl,
          })
        } catch {
          // skip
        }
      }

      if (loaded.length > 0) {
        setIcons((prev) => [...prev, ...loaded])
        setActiveIconId((prev) => prev || loaded[0].id)
        toast({ title: `已导入 ${loaded.length} 张 Icon 底图` })
      }
    },
    [toast]
  )

  const handleBadgeFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'))
      if (files.length === 0) return

      const loaded: BadgeItem[] = []
      for (const file of files) {
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result || ''))
          reader.readAsDataURL(file)
        })
        try {
          const img = await loadImage(dataUrl)
          loaded.push({
            id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: file.name.replace(/\.[^.]+$/, ''),
            url: dataUrl,
            isPreset: false,
            img,
            selected: true,
          })
        } catch {
          // skip
        }
      }

      if (loaded.length > 0) {
        setBadges((prev) => [...loaded, ...prev])
        toast({ title: `已添加 ${loaded.length} 个自定义角标` })
      }
    },
    [toast]
  )

  const toggleBadge = (id: string) => {
    setBadges((prev) =>
      prev.map((b) => (b.id === id ? { ...b, selected: !b.selected } : b))
    )
  }

  const removeCustomBadge = (id: string) => {
    setBadges((prev) => prev.filter((b) => b.id !== id))
  }

  const toggleSize = (sz: number) => {
    setSelectedSizes((prev) =>
      prev.includes(sz) ? prev.filter((s) => s !== sz) : [...prev, sz].sort((a, b) => b - a)
    )
  }

  const handleDownloadSingle = async (badge: BadgeItem) => {
    if (!activeIcon || !badge.img) return
    const targetSize = useOriginalSize
      ? Math.max(activeIcon.width, activeIcon.height)
      : selectedSizes[0] || 512
    const canvas = compositeIconWithBadge(activeIcon.img, badge.img, targetSize, {
      overlayMode,
      cornerPos,
      cornerScale,
      cornerMargin,
      radiusPct,
      format: outputFormat,
    })
    const ext = outputFormat === 'jpeg' ? 'jpg' : outputFormat
    const blob = await exportCanvasWithLimit(canvas, outputFormat, enableMaxKB ? maxKB : null)
    if (!blob) return
    saveAs(blob, `${badge.name}_${targetSize}x${targetSize}.${ext}`)
  }

  const handleExportZip = async () => {
    if (icons.length === 0) {
      toast({ title: '请先上传至少 1 张 Icon 底图', variant: 'destructive' })
      return
    }
    if (selectedBadges.length === 0) {
      toast({ title: '请至少勾选 1 个角标', variant: 'destructive' })
      return
    }
    if (!useOriginalSize && selectedSizes.length === 0) {
      toast({ title: '请至少选择 1 个输出尺寸', variant: 'destructive' })
      return
    }

    setIsExporting(true)
    try {
      const zip = new JSZip()
      const mime =
        outputFormat === 'jpeg' ? 'image/jpeg' : outputFormat === 'webp' ? 'image/webp' : 'image/png'
      const ext = outputFormat === 'jpeg' ? 'jpg' : outputFormat
      let count = 0

      for (const icon of icons) {
        const sizes = useOriginalSize
          ? [Math.max(icon.width, icon.height)]
          : selectedSizes

        for (const badge of selectedBadges) {
          if (!badge.img) continue
          for (const sz of sizes) {
            const canvas = compositeIconWithBadge(icon.img, badge.img, sz, {
              overlayMode,
              cornerPos,
              cornerScale,
              cornerMargin,
              radiusPct,
              format: outputFormat,
            })
            const blob = await exportCanvasWithLimit(
              canvas,
              outputFormat,
              enableMaxKB ? maxKB : null
            )
            if (!blob) continue

            const prefix = icons.length > 1 ? `${icon.baseName}_` : ''
            const fileName = `${prefix}${badge.name}_${sz}x${sz}.${ext}`
            const zipPath =
              zipMode === 'byBadge'
                ? `${badge.name}/${prefix}${sz}x${sz}.${ext}`
                : fileName
            zip.file(zipPath, blob)
            count++
          }
        }
      }

      const content = await zip.generateAsync({ type: 'blob' })
      saveAs(content, `icon_badges_${count}files.zip`)
      toast({ title: `导出成功，共打包 ${count} 张带角标 Icon` })
    } catch (err) {
      toast({
        title: '导出失败',
        description: err instanceof Error ? err.message : '未知错误',
        variant: 'destructive',
      })
    } finally {
      setIsExporting(false)
    }
  }

  const totalOutputCount =
    icons.length *
    selectedBadges.length *
    (useOriginalSize ? 1 : selectedSizes.length)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 左侧控制面板 */}
        <div className="lg:col-span-4 space-y-4">
          {/* 1. 上传 Icon 底图 */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold flex items-center justify-between">
                <span>1. 上传 Icon 底图</span>
                {icons.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs text-muted-foreground"
                    onClick={() => {
                      setIcons([])
                      setActiveIconId('')
                    }}
                  >
                    清空
                  </Button>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div
                onClick={() => iconInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  if (e.dataTransfer.files) handleIconFiles(e.dataTransfer.files)
                }}
                className="border-2 border-dashed rounded-lg p-5 text-center cursor-pointer hover:border-primary/60 hover:bg-muted/40 transition-colors"
              >
                <Upload className="w-6 h-6 mx-auto mb-1.5 text-muted-foreground" />
                <p className="text-xs font-medium">拖入或点击上传 Icon（支持多张）</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  建议 512×512 或 1024×1024 PNG/JPG
                </p>
                <input
                  ref={iconInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleIconFiles(e.target.files)
                    e.target.value = ''
                  }}
                />
              </div>

              {icons.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {icons.map((ic) => (
                    <div
                      key={ic.id}
                      onClick={() => setActiveIconId(ic.id)}
                      className={`relative group flex items-center gap-2 p-1.5 pr-6 rounded-md border cursor-pointer text-xs ${
                        activeIcon?.id === ic.id
                          ? 'border-primary bg-primary/5'
                          : 'border-border hover:bg-muted/40'
                      }`}
                    >
                      <img
                        src={ic.dataUrl}
                        alt={ic.name}
                        className="w-8 h-8 rounded object-cover"
                      />
                      <div className="max-w-[110px]">
                        <div className="truncate font-medium">{ic.name}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {ic.width}×{ic.height}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setIcons((prev) => prev.filter((x) => x.id !== ic.id))
                        }}
                        className="absolute right-1 top-1 p-0.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* 2. 角标叠放与输出设置 */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">2. 角标与输出设置</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs">叠放模式</Label>
                <Select
                  value={overlayMode}
                  onValueChange={(v) => setOverlayMode(v as OverlayMode)}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="full">全画幅等比覆盖（适配 512×512 渠道角标）</SelectItem>
                    <SelectItem value="corner">局部角标定位（适配自定义小角标）</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {overlayMode === 'corner' && (
                <div className="space-y-3 p-2.5 rounded-md bg-muted/40 border">
                  <div className="space-y-1.5">
                    <Label className="text-xs">角标位置</Label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          ['tl', '左上'],
                          ['tr', '右上'],
                          ['bl', '左下'],
                          ['br', '右下'],
                        ] as const
                      ).map(([pos, label]) => (
                        <Button
                          key={pos}
                          type="button"
                          size="sm"
                          variant={cornerPos === pos ? 'default' : 'outline'}
                          className="h-7 text-xs"
                          onClick={() => setCornerPos(pos)}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span>角标占比</span>
                      <span className="text-muted-foreground">{cornerScale}%</span>
                    </div>
                    <Slider
                      value={[cornerScale]}
                      min={15}
                      max={100}
                      step={1}
                      onValueChange={([v]) => setCornerScale(v)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span>边缘留白</span>
                      <span className="text-muted-foreground">{cornerMargin}%</span>
                    </div>
                    <Slider
                      value={[cornerMargin]}
                      min={0}
                      max={15}
                      step={1}
                      onValueChange={([v]) => setCornerMargin(v)}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">输出尺寸</Label>
                  <button
                    type="button"
                    className="text-[11px] text-primary hover:underline"
                    onClick={() => setUseOriginalSize((v) => !v)}
                  >
                    {useOriginalSize ? '切换为多尺寸批量输出' : '切换为保持原图尺寸'}
                  </button>
                </div>
                {useOriginalSize ? (
                  <div className="text-xs text-muted-foreground bg-muted/40 px-2.5 py-1.5 rounded border">
                    保持 Icon 原图尺寸输出（默认）
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_SIZES.map((sz) => {
                      const active = selectedSizes.includes(sz)
                      return (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => toggleSize(sz)}
                          className={`px-2 py-1 rounded text-[11px] border transition-colors ${
                            active
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-background hover:bg-muted border-border'
                          }`}
                        >
                          {sz}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span>圆角半径</span>
                  <span className="text-muted-foreground">{radiusPct}%</span>
                </div>
                <Slider
                  value={[radiusPct]}
                  min={0}
                  max={25}
                  step={1}
                  onValueChange={([v]) => setRadiusPct(v)}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">输出格式</Label>
                  <Select
                    value={outputFormat}
                    onValueChange={(v) => setOutputFormat(v as OutputFormat)}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="png">PNG（透明）</SelectItem>
                      <SelectItem value="jpeg">JPG</SelectItem>
                      <SelectItem value="webp">WebP</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">ZIP 结构</Label>
                  <Select
                    value={zipMode}
                    onValueChange={(v) => setZipMode(v as ZipMode)}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="flat">平铺命名</SelectItem>
                      <SelectItem value="byBadge">按角标分目录</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2 p-2.5 rounded-md bg-muted/40 border">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enableMaxKB}
                      onChange={(e) => setEnableMaxKB(e.target.checked)}
                      className="rounded"
                    />
                    <span>限制单张体积上限（自动压缩）</span>
                  </label>
                  {enableMaxKB && (
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={20}
                        max={2048}
                        value={maxKB}
                        onChange={(e) => setMaxKB(Math.max(20, Number(e.target.value) || 100))}
                        className="w-16 h-6 px-1.5 text-xs rounded border bg-background text-right"
                      />
                      <span className="text-[11px] text-muted-foreground">KB</span>
                    </div>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full h-7 text-xs"
                  onClick={applyChongchongPreset}
                >
                  <Sparkles className="w-3.5 h-3.5 mr-1 text-red-500" />
                  一键套用「虫虫」规范（512/256 · 18%圆角 · ≤100KB）
                </Button>
              </div>

              <Button
                className="w-full"
                disabled={isExporting || totalOutputCount === 0}
                onClick={handleExportZip}
              >
                {isExporting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    正在打包导出...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4 mr-2" />
                    一键批量导出 ZIP（{totalOutputCount} 张）
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* 右侧：角标选择 + 实时预览墙 */}
        <div className="lg:col-span-8 space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <Layers className="w-4 h-4" />
                    <span>渠道角标库 & 实时合成预览</span>
                    <Badge variant="secondary" className="text-[11px]">
                      已选 {selectedBadges.length} / {badges.length}
                    </Badge>
                  </CardTitle>
                  <CardDescription className="text-xs mt-0.5">
                    勾选需要生成的渠道角标，也支持上传任意自定义透明 PNG 角标
                  </CardDescription>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() =>
                      setBadges((prev) => prev.map((b) => ({ ...b, selected: true })))
                    }
                  >
                    全选
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() =>
                      setBadges((prev) => prev.map((b) => ({ ...b, selected: false })))
                    }
                  >
                    清空
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => badgeInputRef.current?.click()}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    上传自定义角标
                  </Button>
                  <input
                    ref={badgeInputRef}
                    type="file"
                    accept="image/png,image/webp"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) handleBadgeFiles(e.target.files)
                      e.target.value = ''
                    }}
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
                {badges.map((badge) => {
                  const previewUrl = previewMap[badge.id]
                  return (
                    <div
                      key={badge.id}
                      onClick={() => toggleBadge(badge.id)}
                      className={`group relative rounded-lg border p-2 cursor-pointer transition-all ${
                        badge.selected
                          ? 'border-primary ring-1 ring-primary/30 bg-primary/5'
                          : 'border-border opacity-60 hover:opacity-100'
                      }`}
                    >
                      {/* 勾选标记 */}
                      <div
                        className={`absolute top-2 left-2 z-10 w-5 h-5 rounded-full flex items-center justify-center border ${
                          badge.selected
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background/90 border-muted-foreground/40'
                        }`}
                      >
                        {badge.selected && <Check className="w-3 h-3" />}
                      </div>

                      {/* 删除自定义角标 */}
                      {!badge.isPreset && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            removeCustomBadge(badge.id)
                          }}
                          className="absolute top-2 right-2 z-10 p-1 rounded bg-background/90 text-muted-foreground hover:text-destructive border"
                          title="移除自定义角标"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}

                      {/* 预览图 */}
                      <div
                        className="aspect-square rounded-md overflow-hidden mb-2 flex items-center justify-center border"
                        style={{
                          backgroundImage:
                            'linear-gradient(45deg, #e5e7eb 25%, transparent 25%), linear-gradient(-45deg, #e5e7eb 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e7eb 75%), linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)',
                          backgroundSize: '12px 12px',
                          backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px',
                        }}
                      >
                        {previewUrl ? (
                          <img
                            src={previewUrl}
                            alt={badge.name}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <img
                            src={badge.url}
                            alt={badge.name}
                            className="w-full h-full object-contain"
                          />
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-medium truncate" title={badge.name}>
                          {badge.name}
                        </span>
                        {activeIcon && badge.img && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleDownloadSingle(badge)
                            }}
                            className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground shrink-0"
                            title="下载单张"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
