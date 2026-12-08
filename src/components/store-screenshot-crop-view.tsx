'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check, Copy, Crop, Download, FileArchive, FolderOpen, ImagePlus, Loader2,
  Maximize2, RefreshCw, ShieldCheck, Smartphone, Sparkles, Trash2, Upload, ZoomIn
} from 'lucide-react'
import {
  STORE_OUTPUT_SIZES,
  STORE_SCREENSHOT_MASTERS,
  STORE_SCREENSHOT_SLOTS,
  STORE_SLOT_COUNT,
  STORE_TOTAL_OUTPUTS,
  STORE_ZIP_ROOT,
  type StoreOutputSize,
  type StoreScreenshotMaster,
} from '@/data/store-screenshot-spec'
import {
  buildStoreMasterGptPrompt,
  clampCropAdjust,
  computeGroupSafeZone,
  DEFAULT_STORE_CROP_ADJUST,
  drawSafeZoneOverlay,
  drawStoreScreenshotCrop,
  formatBytes,
  buildStoreScreenshotZipFileName,
  generateSafeZoneGuidePng,
  getStoreScreenshotZipRootFolder,
  generateAllStoreScreenshotOutputs,
  generateStoreScreenshotOutputs,
  readStoreScreenshotSource,
  STORE_OPTIONAL_MAX_FILE_BYTES,
  SUPER_MASTER_PRESETS,
  type SafeZoneMetrics,
  type StoreCropAdjust,
  type StoreScreenshotOutput,
  type StoreScreenshotSource,
  type SuperMasterPresetId,
} from '@/lib/store-screenshot-crop'
import {
  findBestStoreMasterForSource,
  formatStoreMasterLabel,
  getSizesForStoreMaster,
  getStoreMasterByKey,
} from '@/lib/store-screenshot-masters'
import {
  describeSlotAssignments,
  filterStoreImageFiles,
  planStoreScreenshotSlotAssignments,
} from '@/lib/store-screenshot-upload'
import { cn } from '@/lib/utils'
import JSZip from 'jszip'
import { saveAs } from 'file-saver'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/hooks/use-toast'

type MasterScope = 'auto' | 'manual'
type GenerateMode = 'current' | 'all'

const PREVIEW_MAX = 400
const THUMB_MAX = 220

function getPreviewCanvasSize(targetW: number, targetH: number, maxDim = PREVIEW_MAX) {
  const ratio = targetW / targetH
  if (ratio >= 1) {
    return { width: maxDim, height: Math.round(maxDim / ratio) }
  }
  return { width: Math.round(maxDim * ratio), height: maxDim }
}

function CropPreviewCanvas({
  source,
  target,
  adjust,
  showSafeZone,
  safeZoneMetrics,
  onAdjustChange,
}: {
  source: StoreScreenshotSource
  target: StoreOutputSize
  adjust: StoreCropAdjust
  showSafeZone: boolean
  safeZoneMetrics: SafeZoneMetrics
  onAdjustChange: (next: StoreCropAdjust) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const dragRef = useRef<{ x: number; y: number; focusX: number; focusY: number } | null>(null)

  const canvasSize = useMemo(
    () => getPreviewCanvasSize(target.width, target.height),
    [target.width, target.height]
  )

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const full = drawStoreScreenshotCrop(source.image, target, clampCropAdjust(adjust))
    canvas.width = canvasSize.width
    canvas.height = canvasSize.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(full, 0, 0, canvasSize.width, canvasSize.height)
    if (showSafeZone) {
      drawSafeZoneOverlay(ctx, canvasSize.width, canvasSize.height, safeZoneMetrics)
    }
  }, [source, target, adjust, canvasSize, showSafeZone, safeZoneMetrics])

  useEffect(() => {
    redraw()
  }, [redraw])

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      focusX: adjust.focusX,
      focusY: adjust.focusY,
    }
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) return
    const dx = event.clientX - dragRef.current.x
    const dy = event.clientY - dragRef.current.y
    const sensitivity = 0.35 / Math.max(canvasSize.width, canvasSize.height)
    onAdjustChange(clampCropAdjust({
      ...adjust,
      focusX: dragRef.current.focusX - dx * sensitivity,
      focusY: dragRef.current.focusY - dy * sensitivity,
    }))
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId)
      } catch {
        /* ignore */
      }
    }
    dragRef.current = null
  }

  return (
    <canvas
      ref={canvasRef}
      className="rounded-lg border border-border bg-muted cursor-grab active:cursor-grabbing touch-none max-w-full"
      style={{ width: canvasSize.width, height: canvasSize.height }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      aria-label="拖动调整裁剪区域"
    />
  )
}

export default function StoreScreenshotCropView() {
  const [slots, setSlots] = useState<Record<number, StoreScreenshotSource>>({})
  const [adjusts, setAdjusts] = useState<Record<number, StoreCropAdjust>>(() => {
    const init: Record<number, StoreCropAdjust> = {}
    for (let i = 1; i <= STORE_SLOT_COUNT; i += 1) {
      init[i] = { ...DEFAULT_STORE_CROP_ADJUST }
    }
    return init
  })
  const [activeSlot, setActiveSlot] = useState(1)
  const [activeSizeKey, setActiveSizeKey] = useState('1080x1920')
  const [activeMasterKey, setActiveMasterKey] = useState(STORE_SCREENSHOT_MASTERS[0].master)
  const [masterScope, setMasterScope] = useState<MasterScope>('auto')
  const [lastGenerateMode, setLastGenerateMode] = useState<GenerateMode>('current')
  const [outputs, setOutputs] = useState<StoreScreenshotOutput[]>([])
  const [outputsStale, setOutputsStale] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [isReading, setIsReading] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [isZipping, setIsZipping] = useState(false)
  const [enableOptionalCompression, setEnableOptionalCompression] = useState(false)
  const [lastPresetTag, setLastPresetTag] = useState<string | null>(null)
  const [showSafeZone, setShowSafeZone] = useState(true)
  const [promptDialogOpen, setPromptDialogOpen] = useState(false)
  const [promptPresetId, setPromptPresetId] = useState<SuperMasterPresetId>('portrait-main')
  const [projectName, setProjectName] = useState('')
  const [openaiApiKey, setOpenaiApiKey] = useState('')
  const [isAiBatchRunning, setIsAiBatchRunning] = useState(false)
  const [aiBatchProgress, setAiBatchProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 })
  const [promptCopied, setPromptCopied] = useState(false)
  const [progress, setProgress] = useState(0)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const batchFileInputRef = useRef<HTMLInputElement | null>(null)
  const folderInputRef = useRef<HTMLInputElement | null>(null)
  const pendingSlotRef = useRef<number>(1)
  const dragCounterRef = useRef(0)
  const slotDragCounterRef = useRef(0)
  const slotsRef = useRef(slots)
  const outputsRef = useRef(outputs)
  const { toast } = useToast()

  const uploadedCount = Object.keys(slots).length
  const activeSource = slots[activeSlot]
  const allReady = uploadedCount === STORE_SLOT_COUNT
  const totalOutputSize = outputs.reduce((sum, output) => sum + output.blob.size, 0)
  const compressedOutputCount = outputs.filter(output => output.compressed).length

  const sourcesList = useMemo(
    () => STORE_SCREENSHOT_SLOTS
      .map(meta => slots[meta.index])
      .filter((source): source is StoreScreenshotSource => Boolean(source)),
    [slots]
  )

  const referenceSource = slots[1] || sourcesList[0]

  const autoMatchedMaster = useMemo(() => {
    if (!referenceSource) return null
    return findBestStoreMasterForSource(referenceSource.width, referenceSource.height)
  }, [referenceSource])

  const effectiveMasterKey = masterScope === 'auto' && autoMatchedMaster
    ? autoMatchedMaster.master
    : activeMasterKey

  const activeMaster = useMemo(() => getStoreMasterByKey(effectiveMasterKey), [effectiveMasterKey])
  const activeMasterSizes = useMemo(() => getSizesForStoreMaster(activeMaster), [activeMaster])
  const activeSize = activeMasterSizes.find(size => size.key === activeSizeKey)
    || activeMasterSizes[0]
    || STORE_OUTPUT_SIZES[0]
  const activeAdjust = adjusts[activeSlot] || DEFAULT_STORE_CROP_ADJUST
  const activeSlotMeta = STORE_SCREENSHOT_SLOTS.find(s => s.index === activeSlot)
  const generatedGptPrompt = useMemo(
    () => buildStoreMasterGptPrompt({
      presetId: promptPresetId,
      master: activeMaster,
      groupSizes: activeMasterSizes,
      slotLabel: activeSlotMeta?.label,
      slotDescription: activeSlotMeta?.description,
      sourceWidth: activeSource?.width,
      sourceHeight: activeSource?.height,
      projectName,
    }),
    [promptPresetId, activeMaster, activeMasterSizes, activeSlotMeta, activeSource, projectName]
  )

  const copyGptPrompt = async () => {
    try {
      await navigator.clipboard.writeText(generatedGptPrompt)
      setPromptCopied(true)
      setTimeout(() => setPromptCopied(false), 1800)
      toast({
        title: '已复制 GPT 提示词',
        description: '直接连同原图一起粘贴给 GPT 即可出安全线母版',
      })
    } catch {
      toast({
        title: '复制失败',
        description: '请手动全选下方文本框复制',
        variant: 'destructive',
      })
    }
  }

  const getPresetTargetSize = (presetId: SuperMasterPresetId) => {
    if (presetId === 'portrait-main') return { width: 1080, height: 2160 }
    if (presetId === 'portrait-wide') return { width: 1140, height: 1710 }
    if (presetId === 'landscape-wide') return { width: 1920, height: 1080 }
    if (presetId === 'landscape-box') return { width: 1500, height: 1000 }
    const [w, h] = activeMaster.master.split('x').map(Number)
    return { width: w || 1080, height: h || 1920 }
  }

  const runAiBatchGenerateMasters = async () => {
    if (sourcesList.length === 0) {
      toast({ title: '请先上传核心母版图', description: '至少上传 1 张图（建议传齐 01~05 五张）', variant: 'destructive' })
      return
    }
    if (isAiBatchRunning) return

    const { width, height } = getPresetTargetSize(promptPresetId)
    setIsAiBatchRunning(true)
    setAiBatchProgress({ done: 0, total: sourcesList.length })

    const generatedFiles = new Map<number, File>()
    const errors: string[] = []
    let doneCount = 0

    await Promise.all(
      sourcesList.map(async source => {
        const slotMeta = STORE_SCREENSHOT_SLOTS.find(s => s.index === source.slotIndex)
        const prompt = buildStoreMasterGptPrompt({
          presetId: promptPresetId,
          master: activeMaster,
          groupSizes: activeMasterSizes,
          slotLabel: slotMeta?.label,
          slotDescription: slotMeta?.description,
          sourceWidth: source.width,
          sourceHeight: source.height,
          projectName,
        })

        try {
          const form = new FormData()
          form.append('image', source.file)
          form.append('prompt', prompt)
          form.append('width', String(width))
          form.append('height', String(height))
          if (openaiApiKey.trim()) {
            form.append('apiKey', openaiApiKey.trim())
          }

          const res = await fetch('/api/store-master-ai', {
            method: 'POST',
            body: form,
          })
          const data = await res.json() as { base64?: string; error?: string }
          if (!res.ok || !data.base64) {
            throw new Error(data.error || `生成失败 (${res.status})`)
          }

          const binary = atob(data.base64)
          const bytes = new Uint8Array(binary.length)
          for (let i = 0; i < binary.length; i += 1) {
            bytes[i] = binary.charCodeAt(i)
          }
          const stem = slotMeta?.fileName || String(source.slotIndex).padStart(2, '0')
          const file = new File([bytes], `${stem}_${width}x${height}.png`, { type: 'image/png' })
          generatedFiles.set(source.slotIndex, file)
        } catch (error) {
          const msg = error instanceof Error ? error.message : '请求失败'
          errors.push(`图${source.slotIndex}: ${msg}`)
        } finally {
          doneCount += 1
          setAiBatchProgress({ done: doneCount, total: sourcesList.length })
        }
      })
    )

    setIsAiBatchRunning(false)

    if (generatedFiles.size > 0) {
      await applySlotAssignments(generatedFiles, {
        toastTitle: `AI 已并发生成 ${generatedFiles.size}/${sourcesList.length} 张母版（${width}×${height}）`,
      })
      if (errors.length === 0) {
        setPromptDialogOpen(false)
      }
    }

    if (errors.length > 0) {
      toast({
        title: `${errors.length} 张 AI 生成失败`,
        description: errors.slice(0, 2).join('；'),
        variant: 'destructive',
      })
    }
  }
  const activeSafeZone = useMemo(() => {
    if (!activeSource) return null
    return computeGroupSafeZone(
      activeSource.width,
      activeSource.height,
      activeSize,
      activeMasterSizes,
      activeAdjust
    )
  }, [activeSource, activeSize, activeMasterSizes, activeAdjust])

  const syncAdjustToAllSlots = () => {
    if (outputs.length > 0) setOutputsStale(true)
    const current = clampCropAdjust(activeAdjust)
    setAdjusts(() => {
      const next: Record<number, StoreCropAdjust> = {}
      for (let i = 1; i <= STORE_SLOT_COUNT; i += 1) {
        next[i] = { ...current }
      }
      return next
    })
    toast({
      title: '已同步到全部 5 张图',
      description: `焦点 (${Math.round(current.focusX * 100)}%, ${Math.round(current.focusY * 100)}%) · 缩放 ${current.zoom.toFixed(2)}×`,
    })
  }

  const downloadSafeZoneGuide = async () => {
    try {
      const { blob, fileName } = await generateSafeZoneGuidePng(activeMaster, activeMasterSizes)
      saveAs(blob, fileName)
      toast({
        title: '已下载安全线参考图',
        description: `${fileName}（透明 PNG，可直接拖入 PS / Figma 垫底排版）`,
      })
    } catch (error) {
      toast({
        title: '生成安全线参考图失败',
        description: error instanceof Error ? error.message : '请重试',
        variant: 'destructive',
      })
    }
  }
  const currentOutputCount = activeMasterSizes.length * STORE_SLOT_COUNT
  const landscapeMasters = useMemo(
    () => STORE_SCREENSHOT_MASTERS.filter(master => master.orientation === 'landscape'),
    []
  )
  const portraitMasters = useMemo(
    () => STORE_SCREENSHOT_MASTERS.filter(master => master.orientation === 'portrait'),
    []
  )

  useEffect(() => { slotsRef.current = slots }, [slots])
  useEffect(() => { outputsRef.current = outputs }, [outputs])
  useEffect(() => {
    return () => {
      Object.values(slotsRef.current).forEach(source => URL.revokeObjectURL(source.previewUrl))
      outputsRef.current.forEach(output => URL.revokeObjectURL(output.url))
    }
  }, [])

  const invalidateOutputs = () => {
    outputs.forEach(output => URL.revokeObjectURL(output.url))
    setOutputs([])
    setProgress(0)
    setOutputsStale(false)
  }

  const setSlotAdjust = (slotIndex: number, patch: Partial<StoreCropAdjust>) => {
    if (outputs.length > 0) setOutputsStale(true)
    setAdjusts(prev => ({
      ...prev,
      [slotIndex]: clampCropAdjust({ ...(prev[slotIndex] || DEFAULT_STORE_CROP_ADJUST), ...patch }),
    }))
  }

  const assignSource = async (
    slotIndex: number,
    file: File,
    slotMap: Record<number, StoreScreenshotSource>
  ) => {
    const old = slotMap[slotIndex]
    if (old) URL.revokeObjectURL(old.previewUrl)
    const source = await readStoreScreenshotSource(slotIndex, file)
    slotMap[slotIndex] = source
    return source
  }

  const getReferenceSourceFromSlots = (slotMap: Record<number, StoreScreenshotSource>) => {
    return slotMap[1]
      || Object.values(slotMap).sort((a, b) => a.slotIndex - b.slotIndex)[0]
      || null
  }

  const applySlotAssignments = async (
    assignments: Map<number, File>,
    options?: { toastTitle?: string }
  ) => {
    if (assignments.size === 0) return

    setIsReading(true)
    const nextSlots = { ...slots }
    const nextAdjusts = { ...adjusts }
    let added = 0
    const errors: string[] = []

    for (const [slotIndex, file] of [...assignments.entries()].sort((a, b) => a[0] - b[0])) {
      try {
        await assignSource(slotIndex, file, nextSlots)
        nextAdjusts[slotIndex] = { ...DEFAULT_STORE_CROP_ADJUST }
        added += 1
        setActiveSlot(slotIndex)
      } catch (error) {
        const reason = error instanceof Error ? error.message : '读取失败'
        errors.push(`${file.name}: ${reason}`)
      }
    }

    if (added > 0) {
      invalidateOutputs()
      const nextReferenceSource = getReferenceSourceFromSlots(nextSlots)
      const nextMatchedMaster = nextReferenceSource
        ? findBestStoreMasterForSource(nextReferenceSource.width, nextReferenceSource.height)
        : null

      setSlots(nextSlots)
      setAdjusts(nextAdjusts)
      setMasterScope('auto')
      if (nextMatchedMaster) {
        setActiveMasterKey(nextMatchedMaster.master)
        if (nextMatchedMaster.sizes[0]) setActiveSizeKey(nextMatchedMaster.sizes[0])
      }
      const { named } = describeSlotAssignments(assignments)
      const count = Object.keys(nextSlots).length
      toast({
        title: options?.toastTitle || `已导入 ${added} 张`,
        description: [
          named > 0
            ? `当前 ${count}/${STORE_SLOT_COUNT} 张 · ${named} 张按文件名自动对位`
            : `当前 ${count}/${STORE_SLOT_COUNT} 张 · 按顺序填入空槽`,
          nextMatchedMaster ? `已自动匹配 ${nextMatchedMaster.label}` : null,
        ].filter(Boolean).join(' · '),
      })
    }

    if (errors.length > 0) {
      toast({
        title: `${errors.length} 张读取失败`,
        description: errors.slice(0, 2).join('；'),
        variant: 'destructive',
      })
    }

    setIsReading(false)
  }

  const importFiles = async (
    files: File[],
    options: {
      startSlot?: number
      replaceInPlace?: boolean
      fillMode?: 'smart' | 'sequential'
      clearBefore?: boolean
      toastTitle?: string
    } = {}
  ) => {
    const imageFiles = filterStoreImageFiles(files)
    if (imageFiles.length === 0) {
      toast({ title: '未识别到图片', description: '支持 PNG / JPG / JPEG / WebP', variant: 'destructive' })
      return
    }

    const baseSlots = options.clearBefore ? {} : { ...slots }
    const assignments = planStoreScreenshotSlotAssignments(imageFiles, baseSlots, {
      startSlot: options.startSlot ?? 1,
      replaceInPlace: options.replaceInPlace,
      fillMode: options.fillMode ?? 'smart',
    })

    if (assignments.size === 0) {
      toast({ title: '没有可填入的空槽', description: '五图已满，可删除后重试', variant: 'destructive' })
      return
    }

    await applySlotAssignments(assignments, { toastTitle: options.toastTitle })
  }

  const importFilesToSlot = (slotIndex: number, files: File[]) => {
    void importFiles(files, { startSlot: slotIndex, replaceInPlace: true, toastTitle: `已更新图${slotIndex}` })
  }

  const clearAllSlots = () => {
    Object.values(slots).forEach(source => URL.revokeObjectURL(source.previewUrl))
    invalidateOutputs()
    setSlots({})
  }

  const openBatchPicker = () => {
    if (batchFileInputRef.current) batchFileInputRef.current.value = ''
    batchFileInputRef.current?.click()
  }

  const openFolderPicker = () => {
    if (folderInputRef.current) folderInputRef.current.value = ''
    folderInputRef.current?.click()
  }

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (isReading || isGenerating) return
      const items = event.clipboardData?.items
      if (!items) return

      const pastedFiles: File[] = []
      for (const item of Array.from(items)) {
        if (item.kind !== 'file') continue
        const file = item.getAsFile()
        if (file && (file.type.startsWith('image/') || /\.(png|jpe?g|jpeg|webp)$/i.test(file.name))) {
          pastedFiles.push(file)
        }
      }
      if (pastedFiles.length === 0) return

      event.preventDefault()
      void importFiles(pastedFiles, {
        startSlot: activeSlot,
        fillMode: 'smart',
        toastTitle: `已粘贴 ${pastedFiles.length} 张`,
      })
    }

    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [slots, adjusts, activeSlot, isReading, isGenerating])

  const removeSlot = (slotIndex: number) => {
    const target = slots[slotIndex]
    if (target) URL.revokeObjectURL(target.previewUrl)
    invalidateOutputs()
    setSlots(prev => {
      const next = { ...prev }
      delete next[slotIndex]
      return next
    })
  }

  const resetAll = () => {
    Object.values(slots).forEach(source => URL.revokeObjectURL(source.previewUrl))
    outputs.forEach(output => URL.revokeObjectURL(output.url))
    setSlots({})
    setOutputs([])
    setProgress(0)
    const init: Record<number, StoreCropAdjust> = {}
    for (let i = 1; i <= STORE_SLOT_COUNT; i += 1) {
      init[i] = { ...DEFAULT_STORE_CROP_ADJUST }
    }
    setAdjusts(init)
    setActiveSlot(1)
    setActiveMasterKey(STORE_SCREENSHOT_MASTERS[0].master)
    setMasterScope('auto')
    setActiveSizeKey(STORE_SCREENSHOT_MASTERS[0].sizes[0])
    setLastGenerateMode('current')
    setEnableOptionalCompression(false)
  }

  const openPicker = (slotIndex: number) => {
    pendingSlotRef.current = slotIndex
    if (fileInputRef.current) fileInputRef.current.value = ''
    fileInputRef.current?.click()
  }

  const selectMaster = (masterKey: string) => {
    invalidateOutputs()
    setMasterScope('manual')
    setActiveMasterKey(masterKey)
    const sizes = getSizesForStoreMaster(getStoreMasterByKey(masterKey))
    if (sizes[0]) setActiveSizeKey(sizes[0].key)
  }

  const enableAutoMaster = () => {
    invalidateOutputs()
    setMasterScope('auto')
    if (autoMatchedMaster) {
      setActiveMasterKey(autoMatchedMaster.master)
      if (autoMatchedMaster.sizes[0]) setActiveSizeKey(autoMatchedMaster.sizes[0])
    }
    toast({ title: '已切换为自动匹配', description: '根据图1（玩法亮点）尺寸识别 Store 母版' })
  }

  const runGenerate = async (mode: GenerateMode) => {
    if (!allReady || isGenerating) {
      if (!allReady) {
        toast({
          title: '请先上传 5 张商店截图',
          description: `当前 ${uploadedCount}/${STORE_SLOT_COUNT} 张`,
          variant: 'destructive',
        })
      }
      return
    }

    const targetSizes = mode === 'all' ? STORE_OUTPUT_SIZES : activeMasterSizes
    const expected = targetSizes.length * STORE_SLOT_COUNT

    invalidateOutputs()
    setIsGenerating(true)
    setLastGenerateMode(mode)
    setLastPresetTag(null)

    const compression = enableOptionalCompression
      ? { maxBytes: STORE_OPTIONAL_MAX_FILE_BYTES }
      : undefined

    const { outputs: nextOutputs, failed } = mode === 'all'
      ? await generateAllStoreScreenshotOutputs(sourcesList, adjusts, setProgress, compression)
      : await generateStoreScreenshotOutputs(sourcesList, adjusts, targetSizes, setProgress, compression)

    setOutputs(nextOutputs)
    setOutputsStale(false)
    setIsGenerating(false)

    const compressedCount = nextOutputs.filter(output => output.compressed).length
    const oversizedCount = nextOutputs.filter(output => output.blob.size > STORE_OPTIONAL_MAX_FILE_BYTES).length

    if (failed > 0) {
      toast({ title: `完成 ${nextOutputs.length} 张，失败 ${failed} 张`, variant: 'destructive' })
    } else if (enableOptionalCompression && oversizedCount > 0) {
      toast({
        title: `已生成 ${nextOutputs.length} 张，仍有 ${oversizedCount} 张超过 400 KB`,
        description: '已使用最低 JPG 质量，建议检查这些超大尺寸图片',
        variant: 'destructive',
      })
    } else if (nextOutputs.length !== expected) {
      toast({
        title: `已生成 ${nextOutputs.length} 张`,
        description: `预期 ${expected} 张，请检查`,
        variant: 'destructive',
      })
    } else {
      const sizeHint = mode === 'all'
        ? `全部 ${STORE_OUTPUT_SIZES.length} 尺寸 × 5 图`
        : `${activeMaster.label} · ${activeMasterSizes.length} 尺寸 × 5 图`
      const compressionHint = enableOptionalCompression
        ? `400 KB 备选压缩：处理 ${compressedCount} 张，其余保持 PNG`
        : null
    toast({
        title: `已生成 ${nextOutputs.length} 张`,
        description: [sizeHint, compressionHint].filter(Boolean).join(' · '),
      })
    }
  }

  const runGeneratePreset608Png500KB = async () => {
    if (!allReady) {
      toast({
        title: '请先上传 5 张商店截图',
        description: `当前 ${uploadedCount}/${STORE_SLOT_COUNT} 张`,
        variant: 'destructive',
      })
      return
    }

    const targetSizes = STORE_OUTPUT_SIZES.filter(size => size.key === '608x1080')
    const maxBytes = 500 * 1024

    invalidateOutputs()
    setIsGenerating(true)
    setLastGenerateMode('current')
    setLastPresetTag('608x1080_PNG_500KB')

    const { outputs: nextOutputs, failed } = await generateStoreScreenshotOutputs(
      sourcesList,
      adjusts,
      targetSizes,
      setProgress,
      { maxBytes, mode: 'png-only' }
    )

    setOutputs(nextOutputs)
    setOutputsStale(false)
    setIsGenerating(false)

    const compressedCount = nextOutputs.filter(output => output.compressed).length
    const oversizedCount = nextOutputs.filter(output => output.blob.size > maxBytes).length

    if (failed > 0) {
      toast({ title: `完成 ${nextOutputs.length} 张，失败 ${failed} 张`, variant: 'destructive' })
    } else if (oversizedCount > 0) {
      toast({
        title: `已生成 ${nextOutputs.length} 张 PNG，仍有 ${oversizedCount} 张超过 500 KB`,
        description: '图片纹理较复杂，已应用最大 PNG 色彩量化压缩',
        variant: 'destructive',
      })
    } else {
      toast({
        title: `已生成 ${nextOutputs.length} 张 608×1080 竖版五图（PNG ≤500KB）`,
        description: compressedCount > 0 ? `其中 ${compressedCount} 张已自动压缩至 500 KB 以内` : '全部原生 PNG 均在 500 KB 以内',
      })
    }
  }

  const zipPackOptions = useMemo(
    () => ({
      mode: lastGenerateMode,
      master: lastGenerateMode === 'current' ? activeMaster : undefined,
    }),
    [lastGenerateMode, activeMaster]
  )

  const zipRootFolder = useMemo(
    () => getStoreScreenshotZipRootFolder(zipPackOptions),
    [zipPackOptions]
  )

  const zipFileName = useMemo(() => {
    if (outputs.length === 0) return null
    const base = buildStoreScreenshotZipFileName(outputs, zipPackOptions)
    if (lastPresetTag) return base.replace(/\.zip$/i, `_${lastPresetTag}.zip`)
    return enableOptionalCompression ? base.replace(/\.zip$/i, '_400KB.zip') : base
  }, [outputs, zipPackOptions, enableOptionalCompression, lastPresetTag])

  const downloadZip = async () => {
    if (outputs.length === 0 || isZipping) return
    setIsZipping(true)
    try {
      const zip = new JSZip()
      const root = zip.folder(zipRootFolder)
      outputs.forEach(output => {
        const folder = root?.folder(output.sizeKey)
        folder?.file(output.name, output.blob)
      })
      const blob = await zip.generateAsync({ type: 'blob' })
      saveAs(blob, zipFileName || buildStoreScreenshotZipFileName(outputs, zipPackOptions))
    } finally {
      setIsZipping(false)
    }
  }

  const renderMasterButton = (master: StoreScreenshotMaster) => {
    const isSelected = effectiveMasterKey === master.master
    return (
      <button
        key={master.code}
        type="button"
        onClick={() => selectMaster(master.master)}
        className={cn(
          'text-left rounded-xl border p-3 text-xs transition-all',
          isSelected
            ? 'border-foreground bg-foreground text-background shadow-md'
            : 'border-border/80 bg-card hover:border-foreground/35'
        )}
      >
        <div className={cn('font-mono text-[10px]', isSelected ? 'text-background/70' : 'text-muted-foreground')}>
          {master.code} · 母版 {master.master}
        </div>
        <div className="text-sm font-medium mt-0.5">{master.label}</div>
        <div className={cn('mt-1 text-[10px]', isSelected ? 'text-background/70' : 'text-muted-foreground')}>
          {master.ratioLabel}
        </div>
        <div className="flex flex-wrap gap-1 mt-2">
          {master.sizes.map(key => (
            <span
              key={key}
              className={cn(
                'font-mono text-[9px] px-1 py-0.5 rounded border',
                isSelected ? 'border-background/30 bg-background/15' : 'border-border text-muted-foreground'
              )}
            >
              {key}
            </span>
          ))}
        </div>
      </button>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[1680px] px-4 py-4 space-y-4 min-[1440px]:px-6">
      {/* 顶部标题与快捷工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-foreground text-background flex items-center justify-center shadow-sm shrink-0">
            <Smartphone className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold tracking-tight leading-tight">
              商店五图母版裁剪
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              独立 {STORE_SCREENSHOT_MASTERS.length} 套母版 · 严格原图安全线裁剪 · 批量一键打包
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            className="h-8 text-xs rounded-lg bg-foreground text-background hover:bg-foreground/90"
            onClick={() => setPromptDialogOpen(true)}
          >
            <Sparkles className="h-3.5 w-3.5 mr-1.5" />
            GPT 母版提示词
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs rounded-lg"
            onClick={() => void downloadSafeZoneGuide()}
          >
            <Download className="h-3.5 w-3.5 mr-1.5" />
            下载安全线模板
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs rounded-lg"
            onClick={resetAll}
            disabled={uploadedCount === 0 && outputs.length === 0}
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            重置
          </Button>
        </div>
      </div>

      {outputsStale && outputs.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs">
          <span className="text-amber-800 dark:text-amber-300 font-medium">裁剪参数已调整，请重新生成以更新导出文件</span>
          <Button size="sm" className="h-7 text-xs rounded-lg" onClick={() => void runGenerate(lastGenerateMode)}>
            重新生成
          </Button>
        </div>
      )}

      {/* 紧凑母版工具条 */}
      <div className="rounded-2xl border border-border/70 bg-card/80 backdrop-blur-sm px-4 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
            <span className="text-xs font-medium text-muted-foreground shrink-0">当前母版</span>
            <div className="w-full sm:w-[280px] max-w-full">
              <Select value={effectiveMasterKey} onValueChange={selectMaster}>
                <SelectTrigger className="h-8 text-xs rounded-lg bg-background">
                  <SelectValue className="truncate" />
                </SelectTrigger>
                <SelectContent>
                  <div className="px-2 py-1.5 text-[10px] font-medium text-muted-foreground">横版母版</div>
                  {landscapeMasters.map(master => (
                    <SelectItem key={master.master} value={master.master} className="text-xs">
                      {master.code} · {master.master} {master.label}
                    </SelectItem>
                  ))}
                  <div className="px-2 py-1.5 text-[10px] font-medium text-muted-foreground">竖版母版</div>
                  {portraitMasters.map(master => (
                    <SelectItem key={master.master} value={master.master} className="text-xs">
                      {master.code} · {master.master} {master.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              variant="outline"
              size="sm"
              className={cn(
                'h-8 text-xs rounded-lg shrink-0',
                masterScope === 'auto' && 'bg-foreground text-background border-foreground hover:bg-foreground/90 hover:text-background'
              )}
              onClick={enableAutoMaster}
            >
              自动匹配
            </Button>
          </div>

          <div className="flex items-center gap-3 text-xs text-muted-foreground shrink-0">
            <span>覆盖 <span className="font-semibold text-foreground tabular-nums">{activeMasterSizes.length}</span> 个尺寸</span>
            <span className="h-3.5 w-px bg-border" />
            <span>预计输出 <span className="font-semibold text-foreground tabular-nums">{currentOutputCount}</span> 张</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 min-[1440px]:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-4 min-[1440px]:sticky min-[1440px]:top-4 min-[1440px]:self-start">
          <Card className="rounded-xl border border-border/80 shadow-sm">
            <CardHeader className="px-4 pt-4 pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Upload className="h-4 w-4 text-muted-foreground" />
                上传五图原稿
              </CardTitle>
              <CardDescription className="text-xs">
                支持一键选五张、文件夹导入、拖拽、粘贴；文件名 01~05 / 图1~5 自动对位
              </CardDescription>
            </CardHeader>
            <CardContent className="px-4 pb-4 space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp"
                className="sr-only"
                onChange={event => {
                  void importFilesToSlot(pendingSlotRef.current, Array.from(event.target.files || []))
                }}
              />
              <input
                ref={batchFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp"
                multiple
                className="sr-only"
                onChange={event => {
                  void importFiles(Array.from(event.target.files || []), {
                    fillMode: 'smart',
                    toastTitle: '已批量导入',
                  })
                }}
              />
              <input
                ref={folderInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp"
                className="sr-only"
                {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                multiple
                onChange={event => {
                  void importFiles(Array.from(event.target.files || []), {
                    fillMode: 'smart',
                    toastTitle: '已从文件夹导入',
                  })
                }}
              />
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  className="h-9 text-xs rounded-lg col-span-2 bg-foreground text-background hover:bg-foreground/90"
                  disabled={isReading}
                  onClick={openBatchPicker}
                >
                  <Upload className="h-3.5 w-3.5 mr-1.5" />
                  一键选择五图（可多选）
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 text-xs rounded-lg"
                  disabled={isReading}
                  onClick={openFolderPicker}
                >
                  <FolderOpen className="h-3.5 w-3.5 mr-1" />
                  选择文件夹
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 text-xs rounded-lg"
                  disabled={isReading || uploadedCount === 0}
                  onClick={clearAllSlots}
                >
                  清空五图
                </Button>
              </div>
              <div
                className={cn(
                  'border border-dashed rounded-xl p-3 text-center text-xs transition-colors cursor-pointer',
                  isDragging ? 'border-foreground bg-muted/50' : 'border-border hover:bg-muted/30'
                )}
                role="button"
                tabIndex={0}
                onClick={openBatchPicker}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    openBatchPicker()
                  }
                }}
                onDragEnter={e => { e.preventDefault(); dragCounterRef.current += 1; setIsDragging(true) }}
                onDragLeave={e => {
                  e.preventDefault()
                  dragCounterRef.current = Math.max(0, dragCounterRef.current - 1)
                  if (dragCounterRef.current === 0) setIsDragging(false)
                }}
                onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' }}
                onDrop={e => {
                  e.preventDefault()
                  dragCounterRef.current = 0
                  setIsDragging(false)
                  void importFiles(Array.from(e.dataTransfer.files || []), { fillMode: 'smart' })
                }}
              >
                {isReading ? (
                  <span className="flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />读取中</span>
                ) : (
                  <span className="text-muted-foreground flex flex-col gap-1">
                    <span>拖入图片到此处，或 Ctrl+V 粘贴</span>
                    <span className="text-[10px]">01.png、图2.jpg 等会自动填入对应槽位</span>
                  </span>
                )}
              </div>

              {STORE_SCREENSHOT_SLOTS.map(meta => {
                const source = slots[meta.index]
                const isActive = activeSlot === meta.index
                return (
                  <div
                    key={meta.index}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-2 transition-colors',
                      isActive ? 'border-foreground bg-muted/40' : 'border-border/80 hover:border-foreground/30'
                    )}
                    onDragOver={e => {
                      e.preventDefault()
                      e.stopPropagation()
                      e.dataTransfer.dropEffect = 'copy'
                    }}
                    onDrop={e => {
                      e.preventDefault()
                      e.stopPropagation()
                      slotDragCounterRef.current = 0
                      void importFilesToSlot(meta.index, Array.from(e.dataTransfer.files || []))
                    }}
                  >
                    {source ? (
                      <img src={source.previewUrl} alt="" className="h-12 w-8 rounded object-cover border shrink-0" />
                    ) : (
                      <div className="h-12 w-8 rounded border border-dashed bg-muted/30 shrink-0 flex items-center justify-center text-[10px] text-muted-foreground">
                        {meta.fileName}
                      </div>
                    )}
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => setActiveSlot(meta.index)}
                    >
                      <div className="text-xs font-medium">{meta.label} · {meta.description}</div>
                      {source ? (
                        <div className="text-[10px] text-muted-foreground truncate">{source.width}×{source.height}</div>
                      ) : (
                        <div className="text-[10px] text-muted-foreground">未上传</div>
                      )}
                    </button>
                    <div className="flex shrink-0 gap-0.5">
                      <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => openPicker(meta.index)} title="上传/替换">
                        <ImagePlus className="h-3.5 w-3.5" />
                      </Button>
                      {source && (
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => removeSlot(meta.index)} aria-label="删除">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </CardContent>
          </Card>

          <Card className="rounded-xl border border-border/80 shadow-sm">
            <CardContent className="px-4 py-4 space-y-3">
              <div className="rounded-lg border border-border/80 bg-muted/20 px-3 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="store-optional-compression" className="text-xs font-medium">
                    备选压缩 · 单张 ≤400 KB
                  </Label>
                  <Switch
                    id="store-optional-compression"
                    checked={enableOptionalCompression}
                    disabled={isGenerating || isZipping}
                    onCheckedChange={checked => {
                      invalidateOutputs()
                      setEnableOptionalCompression(checked)
                    }}
                  />
                </div>
                <p className="text-[10px] leading-relaxed text-muted-foreground">
                  默认关闭；开启后仅把超过 400 KB 的 PNG 转为最高可用质量 JPG，其余图片保持不变。
                </p>
                {outputs.length > 0 && enableOptionalCompression && (
                  <p className="text-[10px] font-medium text-foreground">
                    本次压缩 {compressedOutputCount} 张 · 其余保持 PNG
                  </p>
                )}
              </div>
              <Button
                className="w-full h-9 rounded-lg bg-foreground text-background hover:bg-foreground/90"
                disabled={!allReady || isGenerating || isReading}
                onClick={() => void runGenerate('current')}
              >
                {isGenerating ? (
                  <><Loader2 className="h-4 w-4 mr-1 animate-spin" />生成中...</>
                ) : (
                  <><Crop className="h-4 w-4 mr-1" />生成当前母版尺寸（{currentOutputCount} 张）</>
                )}
              </Button>
              <Button
                variant="outline"
                className="w-full h-8 rounded-lg text-xs border-border/80"
                disabled={!allReady || isGenerating || isReading}
                onClick={() => void runGenerate('all')}
              >
                生成全部尺寸（{STORE_TOTAL_OUTPUTS} 张）
              </Button>
              <Button
                variant="outline"
                className="w-full h-8 rounded-lg text-xs border-primary/40 text-primary hover:bg-primary/5"
                disabled={!allReady || isGenerating || isReading}
                onClick={() => void runGeneratePreset608Png500KB()}
              >
                一键生成 608×1080 竖版五图（PNG ≤500KB）
              </Button>
              {isGenerating && <Progress value={progress} className="h-1.5" />}
              {outputs.length > 0 && (
                <Button variant="outline" className="w-full h-8 text-xs rounded-lg" disabled={isZipping} onClick={() => void downloadZip()}>
                  {isZipping ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <FileArchive className="h-3.5 w-3.5 mr-1" />}
                  下载 ZIP（{outputs.length} 张 · {formatBytes(totalOutputSize)}{compressedOutputCount > 0 ? ` · 压缩 ${compressedOutputCount} 张` : ''}）
                </Button>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4 min-w-0">
          <div className="grid grid-cols-1 gap-4 min-[1280px]:grid-cols-[minmax(360px,440px)_minmax(0,1fr)]">
            <Card className="rounded-2xl border border-border/70 shadow-sm overflow-hidden flex flex-col">
              <CardHeader className="px-4 pt-3.5 pb-2.5 border-b border-border/50 bg-muted/20">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm font-semibold">单图裁剪工作台</CardTitle>
                    <CardDescription className="text-[11px] mt-0.5">
                      图{activeSlot} · {STORE_SCREENSHOT_SLOTS.find(s => s.index === activeSlot)?.description} · {activeSize.key}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Label htmlFor="store-safe-zone-toggle" className="text-[11px] text-muted-foreground flex items-center gap-1 cursor-pointer">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                      安全线
                    </Label>
                    <Switch
                      id="store-safe-zone-toggle"
                      checked={showSafeZone}
                      onCheckedChange={setShowSafeZone}
                    />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-4 space-y-3.5 flex-1 flex flex-col justify-between">
                {activeSource && activeSafeZone ? (
                  <>
                    <div
                      className="flex items-center justify-center rounded-xl bg-zinc-950 p-4 min-h-[432px] border border-zinc-800/80 shadow-inner"
                      style={{
                        backgroundImage: 'radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)',
                        backgroundSize: '16px 16px',
                      }}
                    >
                      <CropPreviewCanvas
                        source={activeSource}
                        target={activeSize}
                        adjust={activeAdjust}
                        showSafeZone={showSafeZone}
                        safeZoneMetrics={activeSafeZone}
                        onAdjustChange={next => setSlotAdjust(activeSlot, next)}
                      />
                    </div>
                    <div className="space-y-3">
                      <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-[11px] space-y-1">
                        <div className="font-medium text-foreground flex items-center justify-between">
                          <span>公共安全区（严格原图不补边）</span>
                          <span className="font-mono text-emerald-700 dark:text-emerald-400">
                            {Math.round(activeSafeZone.sourceRect.sw)}×{Math.round(activeSafeZone.sourceRect.sh)} px
                          </span>
                        </div>
                        <p className="text-[10px] text-muted-foreground leading-relaxed">
                          相对原图裁切：上 {Math.round(activeSafeZone.trimRatio.top * 100)}% · 下 {Math.round(activeSafeZone.trimRatio.bottom * 100)}% · 左 {Math.round(activeSafeZone.trimRatio.left * 100)}% · 右 {Math.round(activeSafeZone.trimRatio.right * 100)}%
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs">
                          <Label className="text-muted-foreground flex items-center gap-1"><ZoomIn className="h-3 w-3" />缩放</Label>
                          <span className="font-mono text-foreground">{activeAdjust.zoom.toFixed(2)}×</span>
                        </div>
                        <Slider
                          value={[activeAdjust.zoom]}
                          min={1}
                          max={3}
                          step={0.01}
                          onValueChange={([zoom]) => setSlotAdjust(activeSlot, { zoom })}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs rounded-lg"
                          onClick={() => setSlotAdjust(activeSlot, DEFAULT_STORE_CROP_ADJUST)}
                        >
                          <Maximize2 className="h-3.5 w-3.5 mr-1.5" />
                          居中复位
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs rounded-lg"
                          onClick={syncAdjustToAllSlots}
                        >
                          <Copy className="h-3.5 w-3.5 mr-1.5" />
                          同步到五图
                        </Button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 py-20 text-center space-y-3">
                    <div className="text-sm text-muted-foreground">请先在左侧上传母版图片</div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs rounded-lg"
                      onClick={() => void downloadSafeZoneGuide()}
                    >
                      <Download className="h-3.5 w-3.5 mr-1.5" />
                      下载 {activeMaster.master} 安全线参考图
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="rounded-2xl border border-border/70 shadow-sm overflow-hidden flex flex-col">
              <CardHeader className="px-4 pt-3.5 pb-2.5 border-b border-border/50 bg-muted/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm font-semibold">
                      五图实景预览墙 · {activeSize.key}
                    </CardTitle>
                    <CardDescription className="text-[11px] mt-0.5">
                      点击任意卡片切换微调 · 当前母版覆盖 {activeMasterSizes.length} 个尺寸
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {activeMasterSizes.map(size => (
                      <button
                        key={size.key}
                        type="button"
                        onClick={() => setActiveSizeKey(size.key)}
                        className={cn(
                          'font-mono text-[10px] px-2 py-0.5 rounded-md border transition-colors',
                          activeSizeKey === size.key
                            ? 'bg-foreground text-background border-foreground'
                            : 'bg-background border-border hover:border-foreground/40'
                        )}
                      >
                        {size.key}
                      </button>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-4 flex-1 flex flex-col justify-center">
                <div className="grid grid-cols-2 sm:grid-cols-3 min-[1440px]:grid-cols-5 gap-2.5">
                  {STORE_SCREENSHOT_SLOTS.map(meta => {
                    const source = slots[meta.index]
                    if (!source) {
                      return (
                        <button
                          key={meta.index}
                          type="button"
                          onClick={() => openPicker(meta.index)}
                          className="rounded-xl border border-dashed border-border/80 bg-muted/20 hover:bg-muted/40 transition-colors p-4 min-h-[180px] flex flex-col items-center justify-center gap-1.5 text-[11px] text-muted-foreground"
                        >
                          <ImagePlus className="h-4 w-4 opacity-60" />
                          <span>{meta.fileName} 未上传</span>
                        </button>
                      )
                    }
                    const adjust = adjusts[meta.index] || DEFAULT_STORE_CROP_ADJUST
                    return (
                      <button
                        key={meta.index}
                        type="button"
                        className={cn(
                          'group rounded-xl border overflow-hidden text-left transition-all bg-card shadow-xs hover:shadow-md',
                          activeSlot === meta.index
                            ? 'border-foreground ring-2 ring-foreground/80'
                            : 'border-border/70 hover:border-foreground/40'
                        )}
                        onClick={() => setActiveSlot(meta.index)}
                      >
                        <div className="bg-zinc-950/90 overflow-hidden">
                          <SizePreviewThumb source={source} size={activeSize} adjust={adjust} />
                        </div>
                        <div className="px-2 py-1.5 flex items-center justify-between gap-1 bg-card">
                          <span className="text-[10px] font-medium truncate">{meta.fileName} {meta.description}</span>
                          {activeSlot === meta.index && (
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="rounded-xl border border-border/80 shadow-sm">
            <CardHeader className="px-4 pt-4 pb-2">
              <CardTitle className="text-sm font-medium">Store Screenshot 母版一览（{STORE_SCREENSHOT_MASTERS.length} 套）</CardTitle>
              <CardDescription className="text-xs">横版和竖版分开管理 · 点击切换母版</CardDescription>
            </CardHeader>
            <CardContent className="px-4 pb-4 space-y-5">
              <div className="space-y-2">
                <div>
                  <h3 className="text-sm font-semibold">横版商店五图母版裁剪</h3>
                  <p className="text-[11px] text-muted-foreground">适合横版主图、商店横图、宽横版展示图。</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 min-[1440px]:grid-cols-4 gap-3">
                  {landscapeMasters.map(renderMasterButton)}
                </div>
              </div>

              <div className="space-y-2">
                <div>
                  <h3 className="text-sm font-semibold">竖版商店五图母版裁剪</h3>
                  <p className="text-[11px] text-muted-foreground">适合竖版商店截图、竖版详情图和特殊竖图。</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 min-[1440px]:grid-cols-4 gap-3">
                  {portraitMasters.map(renderMasterButton)}
                </div>
              </div>
            </CardContent>
          </Card>

          {outputs.length > 0 && (
            <Card className="rounded-xl border border-border/80 shadow-sm">
              <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-medium">生成结果</CardTitle>
                  <CardDescription className="text-xs">
                    {zipRootFolder}/尺寸/01~05.png
                    {zipFileName && <span className="block mt-0.5 text-muted-foreground">ZIP：{zipFileName}</span>}
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" className="h-7 text-xs" disabled={isZipping} onClick={() => void downloadZip()}>
                  <Download className="h-3 w-3 mr-1" />ZIP
                </Button>
              </CardHeader>
              <CardContent className="px-4 pb-4 max-h-[320px] overflow-y-auto">
                <div className="flex flex-wrap gap-1.5">
                  {STORE_OUTPUT_SIZES.map(size => {
                    const count = outputs.filter(output => output.sizeKey === size.key).length
                    if (count === 0) return null
                    return (
                      <Badge key={size.key} variant="secondary" className="text-[10px] font-mono">
                        {size.key} · {count} 张
                      </Badge>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <Dialog open={promptDialogOpen} onOpenChange={setPromptDialogOpen}>
        <DialogContent className="max-w-2xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-amber-500" />
              GPT 安全线母版提示词生成器
            </DialogTitle>
            <DialogDescription className="text-xs">
              上传核心图后，按项目一键生成 4 套超级母版提示词（4 套通吃全部 13 套 / 34 个尺寸），直接连图发给 GPT 即可。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="gpt-project-name" className="text-xs">游戏 / 项目名称（选填）</Label>
                <Input
                  id="gpt-project-name"
                  value={projectName}
                  onChange={e => setProjectName(e.target.value)}
                  placeholder="例如：冒险与召唤"
                  className="h-8 text-xs rounded-lg"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">当前关联槽位</Label>
                <div className="h-8 px-3 rounded-lg border bg-muted/30 flex items-center text-xs text-muted-foreground">
                  {activeSlotMeta?.label} · {activeSlotMeta?.description}
                  {activeSource ? ` (${activeSource.width}×${activeSource.height})` : ' (未上传)'}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">选择要生成的母版类型</Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {SUPER_MASTER_PRESETS.map(preset => {
                  const selected = promptPresetId === preset.id
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setPromptPresetId(preset.id)}
                      className={cn(
                        'text-left rounded-xl border p-2.5 transition-all',
                        selected
                          ? 'border-foreground bg-foreground text-background shadow-sm'
                          : 'border-border/80 bg-card hover:border-foreground/40'
                      )}
                    >
                      <div className="text-xs font-medium">{preset.label}</div>
                      <div className={cn('text-[10px] font-mono mt-0.5', selected ? 'text-background/80' : 'text-muted-foreground')}>
                        {preset.id === 'current' ? activeMaster.master : preset.ratioText}
                      </div>
                      <div className={cn('text-[10px] mt-0.5 truncate', selected ? 'text-background/70' : 'text-muted-foreground')}>
                        {preset.covers}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs">可直接复制给 GPT 的提示词</Label>
                <Button size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => void copyGptPrompt()}>
                  {promptCopied ? <Check className="h-3.5 w-3.5 mr-1" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
                  {promptCopied ? '已复制' : '一键复制提示词'}
                </Button>
              </div>
              <Textarea
                value={generatedGptPrompt}
                readOnly
                rows={7}
                className="text-xs leading-relaxed font-sans rounded-xl bg-muted/30 resize-none"
              />
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/20 p-3 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    OpenAI API 5 图并发一键直出
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    已上传 {uploadedCount} 张原图 · 并发生成后自动填入工作台，直接检查安全线并打包
                  </p>
                </div>
                <Button
                  size="sm"
                  className="h-8 text-xs rounded-lg bg-foreground text-background hover:bg-foreground/90 shrink-0"
                  disabled={uploadedCount === 0 || isAiBatchRunning}
                  onClick={() => void runAiBatchGenerateMasters()}
                >
                  {isAiBatchRunning ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                      并发生成中 ({aiBatchProgress.done}/{aiBatchProgress.total})
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                      一键并发生成 {uploadedCount || 5} 张母版
                    </>
                  )}
                </Button>
              </div>
              <div className="space-y-1">
                <Label htmlFor="gpt-openai-key" className="text-[11px] text-muted-foreground">
                  OpenAI API Key（选填：留空默认使用服务端环境变量 OPENAI_API_KEY）
                </Label>
                <Input
                  id="gpt-openai-key"
                  type="password"
                  value={openaiApiKey}
                  onChange={e => setOpenaiApiKey(e.target.value)}
                  placeholder="sk-..."
                  className="h-8 text-xs rounded-lg bg-background font-mono"
                />
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function SizePreviewThumb({
  source,
  size,
  adjust,
}: {
  source: StoreScreenshotSource
  size: StoreOutputSize
  adjust: StoreCropAdjust
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const canvasSize = getPreviewCanvasSize(size.width, size.height, THUMB_MAX)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const full = drawStoreScreenshotCrop(source.image, size, clampCropAdjust(adjust))
    canvas.width = canvasSize.width
    canvas.height = canvasSize.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(full, 0, 0, canvasSize.width, canvasSize.height)
  }, [source, size, adjust, canvasSize])

  return (
    <canvas
      ref={canvasRef}
      className="w-full bg-muted block"
      width={canvasSize.width}
      height={canvasSize.height}
      style={{ maxWidth: '100%', height: 'auto' }}
    />
  )
}
