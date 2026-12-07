'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  ImagePlus,
  Layers,
  Loader2,
  Search,
  Settings2,
  Sparkles,
  Target,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react'
import JSZip from 'jszip'
import { saveAs } from 'file-saver'
import { MASTER_GROUPS, type MasterGroup } from '@/lib/banner-master-groups'
import {
  buildSizeByKey,
  findBestMasterGroup,
  formatBytes,
  generateBannerOutputs,
  getGroupSizes,
  readBannerSource,
  type BannerCropSettings,
  type BannerGenerationPlan,
  type BannerOutput,
  type BannerSize,
  type BannerSource,
  type CropMode,
  type FocalPoint,
  type OutputFormat,
} from '@/lib/banner-crop-engine'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useToast } from '@/hooks/use-toast'

type GroupFilter = 'todo' | 'missing' | 'waiting' | 'done' | 'review' | 'special' | 'all'

function isSpecialRatioGroup(group: MasterGroup) {
  const [w, h] = group.master.split('x').map(Number)
  if (!w || !h) return false
  const ratio = w / h
  return ratio >= 4.0 || ratio <= 0.45
}

function getFilesFromDataTransfer(dataTransfer: DataTransfer) {
  if (dataTransfer.files?.length > 0) return Array.from(dataTransfer.files)
  const files: File[] = []
  for (const item of Array.from(dataTransfer.items)) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (file) files.push(file)
  }
  return files
}

function fileFingerprint(file: File) {
  return `${file.name}-${file.size}-${file.lastModified}`
}

function sourceSizeKey(source: BannerSource) {
  return `${source.width}x${source.height}`
}

function getSourceMatchLabel(source: BannerSource, group: MasterGroup) {
  const key = sourceSizeKey(source)
  if (key === group.master) return '母版精确'
  if (group.sizes.includes(key)) return '尺寸命中'
  return '比例匹配'
}

function getCropLoss(source: BannerSource, target: BannerSize) {
  const sourceRatio = source.width / source.height
  const targetRatio = target.width / target.height
  if (Math.abs(sourceRatio - targetRatio) < 0.0001) return 0
  if (sourceRatio > targetRatio) return 1 - targetRatio / sourceRatio
  return 1 - sourceRatio / targetRatio
}

function riskMeta(loss: number) {
  if (loss <= 0.03) {
    return { label: '安全', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' }
  }
  if (loss <= 0.08) {
    return { label: '复核', className: 'border-amber-200 bg-amber-50 text-amber-800' }
  }
  return { label: '高风险', className: 'border-red-200 bg-red-50 text-red-700' }
}

function getRiskCounts(source: BannerSource | null, sizes: BannerSize[]) {
  if (!source) return { safe: 0, review: 0, high: 0, maxLoss: 0 }
  return sizes.reduce(
    (stats, size) => {
      const loss = getCropLoss(source, size)
      stats.maxLoss = Math.max(stats.maxLoss, loss)
      if (loss <= 0.03) stats.safe += 1
      else if (loss <= 0.08) stats.review += 1
      else stats.high += 1
      return stats
    },
    { safe: 0, review: 0, high: 0, maxLoss: 0 }
  )
}

function sortSizeKey(a: string, b: string) {
  const [aw, ah] = a.split('x').map(Number)
  const [bw, bh] = b.split('x').map(Number)
  return aw - bw || ah - bh
}

function buildBannerMasterPrompt(group: MasterGroup, width: number, height: number) {
  const ratio = width / height
  let layoutRule = ''
  if (ratio >= 4.0) {
    layoutRule = '超扁细长横幅构图：画面非常扁，请主动精简掉原图最底部的多栏小字福利条，只保留核心主视觉与主标题，改为单行横向一字排开：左侧放游戏 Logo，中间放核心大字主标题与一句核心副标，右侧放主角/核心视觉元素与奖励宝箱；上下留足安全边距绝对不切字。'
  } else if (ratio >= 2.2) {
    layoutRule = '超宽横幅长条构图：请将游戏 Logo、主角与巨兽、大字标题与核心福利横向一字排开，画面紧凑饱满，左右各留约 8% 纯场景自然延伸，不要上下堆叠。'
  } else if (ratio >= 1.45) {
    layoutRule = '宽横版构图：所有 Logo、人物、巨兽和中文文字集中在画面中心 84% 安全区内，左右两侧各留约 8% 纯场景自然延伸。'
  } else if (ratio >= 1.08) {
    layoutRule = '方横版（4:3 / 3:2）构图：画面饱满协调，所有 Logo、主体角色和中文文字完整放在画面中心 85% 安全区内，边缘做原画风自然场景延伸。'
  } else if (ratio >= 0.92) {
    layoutRule = '正方形（1:1）构图：上方放游戏 Logo 与巨兽/背景，中间放主角与大字标题，下方放宝箱与福利卖点，所有核心内容完整放在中心 80% 安全区内，上下各留 10% 纯背景。'
  } else if (ratio <= 0.35) {
    layoutRule = '极瘦长竖条构图：画面非常窄，请将核心主标题改为竖排大字（或紧凑小两行），顶部放缩小的游戏 Logo，中间放主角与核心视觉主体，下方放奖励宝箱与简短核心卖点标签，左右两侧留足安全边距绝对不切字。'
  } else {
    layoutRule = '竖版构图：上方放游戏 Logo 与巨兽，中间放主角与大字标题，下方放宝箱与福利条，所有文字和核心主体放在垂直方向中间 80% 安全区内，上下各留约 10% 纯场景自然延伸。'
  }

  return `严格参考我上传的原图美术风格、角色、核心视觉元素与中文文案，重新构图直接输出一张宽高比为 ${width}:${height}（目标尺寸 ${width}×${height}，${group.label}）的高清 Banner 母版图。
要求：
1. 100% 保留原图画风和核心中文文案，文字必须清晰准确无错字。
2. ${layoutRule}
3. 严禁白边、黑边、透明边或高斯模糊补边，边缘必须是原画风的自然场景延伸。`
}

function MetricCard({
  value,
  label,
  helper,
  tone = 'zinc',
}: {
  value: string | number
  label: string
  helper?: string
  tone?: 'zinc' | 'emerald' | 'blue' | 'amber'
}) {
  const toneClass = {
    zinc: 'bg-zinc-50 text-zinc-950',
    emerald: 'bg-emerald-50/70 text-emerald-700',
    blue: 'bg-blue-50/70 text-blue-700',
    amber: 'bg-amber-50/70 text-amber-800',
  }[tone]

  return (
    <div className={cn('rounded-xl border border-zinc-200 px-3 py-3', toneClass)}>
      <div className="text-2xl font-extrabold tabular-nums">{value}</div>
      <div className="mt-0.5 text-[11px] font-extrabold text-zinc-600">{label}</div>
      {helper && <div className="mt-1 text-[10px] font-medium text-zinc-400">{helper}</div>}
    </div>
  )
}

export default function BannerMasterWorkbenchV2View() {
  const [sources, setSources] = useState<BannerSource[]>([])
  const [outputs, setOutputs] = useState<BannerOutput[]>([])
  const [cropMode, setCropMode] = useState<CropMode>('cover')
  const [focalPoint, setFocalPoint] = useState<FocalPoint>('center')
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('jpg')
  const [quality, setQuality] = useState(92)
  const [backgroundColor] = useState('#000000')
  const [isDragging, setIsDragging] = useState(false)
  const [isReading, setIsReading] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [isZipping, setIsZipping] = useState(false)
  const [progress, setProgress] = useState(0)
  const [readProgress, setReadProgress] = useState('')
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('todo')
  const [searchQuery, setSearchQuery] = useState('')
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false)
  const [showResults, setShowResults] = useState(false)
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null)
  const [aiFissionOpen, setAiFissionOpen] = useState(false)
  const [aiSeedFile, setAiSeedFile] = useState<File | null>(null)
  const [aiApiKey, setAiApiKey] = useState('')
  const [aiFissionMode, setAiFissionMode] = useState<'top8' | 'all'>('top8')
  const [isAiFissionRunning, setIsAiFissionRunning] = useState(false)
  const [aiFissionProgress, setAiFissionProgress] = useState<{ done: number; total: number; currentLabel: string }>({
    done: 0,
    total: 0,
    currentLabel: '',
  })
  const inputRef = useRef<HTMLInputElement | null>(null)
  const aiSeedInputRef = useRef<HTMLInputElement | null>(null)
  const sourcesRef = useRef<BannerSource[]>([])
  const outputsRef = useRef<BannerOutput[]>([])
  const dragCounterRef = useRef(0)
  const { toast } = useToast()

  const sizeByKey = useMemo(() => buildSizeByKey(), [])

  useEffect(() => { sourcesRef.current = sources }, [sources])
  useEffect(() => { outputsRef.current = outputs }, [outputs])
  useEffect(() => {
    return () => {
      sourcesRef.current.forEach(source => URL.revokeObjectURL(source.previewUrl))
      outputsRef.current.forEach(output => URL.revokeObjectURL(output.url))
    }
  }, [])

  const sourceByGroup = useMemo(() => {
    const map = new Map<string, BannerSource>()
    sources.forEach(source => map.set(findBestMasterGroup(source).id, source))
    return map
  }, [sources])

  const allTargetKeys = useMemo(() => new Set(MASTER_GROUPS.flatMap(group => group.sizes)), [])

  const coveredTargetKeys = useMemo(() => {
    const covered = new Set<string>()
    for (const group of MASTER_GROUPS) {
      if (!sourceByGroup.has(group.id)) continue
      group.sizes.forEach(size => covered.add(size))
    }
    return covered
  }, [sourceByGroup])

  const generatedTargetKeys = useMemo(
    () => new Set(outputs.map(output => `${output.width}x${output.height}`)),
    [outputs]
  )

  const completedMasters = sourceByGroup.size
  const coveredTargets = coveredTargetKeys.size
  const generatedTargets = generatedTargetKeys.size
  const totalTargets = allTargetKeys.size
  const missingTargets = Math.max(0, totalTargets - coveredTargets)
  const waitingToGenerate = [...coveredTargetKeys].filter(key => !generatedTargetKeys.has(key)).length
  const totalPendingSizes = missingTargets + waitingToGenerate
  const coveragePercent = totalTargets > 0 ? Math.round((coveredTargets / totalTargets) * 100) : 0
  const generationPercent = totalTargets > 0 ? Math.round((generatedTargets / totalTargets) * 100) : 0

  const gainForGroup = (group: MasterGroup) =>
    group.sizes.reduce((sum, key) => sum + (coveredTargetKeys.has(key) ? 0 : 1), 0)

  const overallRisk = useMemo(() => {
    const claimed = new Set<string>()
    let review = 0
    let high = 0
    for (const group of MASTER_GROUPS) {
      const source = sourceByGroup.get(group.id)
      if (!source) continue
      for (const target of getGroupSizes(group, sizeByKey)) {
        if (claimed.has(target.key)) continue
        claimed.add(target.key)
        const loss = getCropLoss(source, target)
        if (loss > 0.08) high += 1
        else if (loss > 0.03) review += 1
      }
    }
    return { review, high, total: review + high }
  }, [sourceByGroup, sizeByKey])

  const groupCounts = useMemo(() => {
    let missing = 0
    let waiting = 0
    let done = 0
    let review = 0
    let special = 0

    for (const group of MASTER_GROUPS) {
      const source = sourceByGroup.get(group.id) || null
      const gain = group.sizes.reduce((sum, key) => sum + (coveredTargetKeys.has(key) ? 0 : 1), 0)
      const pending = source ? group.sizes.filter(key => !generatedTargetKeys.has(key)).length : 0
      const risks = source ? getRiskCounts(source, getGroupSizes(group, sizeByKey)) : null

      if (!source && gain > 0) missing += 1
      if (source && pending > 0) waiting += 1
      if (source && pending === 0) done += 1
      if (source && risks && risks.review + risks.high > 0) review += 1
      if (isSpecialRatioGroup(group)) special += 1
    }

    return { missing, waiting, done, review, special, todo: missing + waiting }
  }, [sourceByGroup, coveredTargetKeys, generatedTargetKeys, sizeByKey])

  const recommended = useMemo(() => {
    return [...MASTER_GROUPS]
      .filter(group => !sourceByGroup.has(group.id) && gainForGroup(group) > 0)
      .sort((a, b) => gainForGroup(b) - gainForGroup(a) || b.sizes.length - a.sizes.length)[0] || null
  }, [sourceByGroup, coveredTargetKeys])

  const visibleGroups = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()

    const list = MASTER_GROUPS.filter(group => {
      const source = sourceByGroup.get(group.id) || null
      const gain = group.sizes.reduce((sum, key) => sum + (coveredTargetKeys.has(key) ? 0 : 1), 0)
      const pending = source ? group.sizes.filter(key => !generatedTargetKeys.has(key)).length : 0
      const risks = source ? getRiskCounts(source, getGroupSizes(group, sizeByKey)) : null
      const hasReview = Boolean(source && risks && risks.review + risks.high > 0)
      const isMissing = !source && gain > 0
      const isWaiting = Boolean(source && pending > 0)
      const isDone = Boolean(source && pending === 0)

      const matchesFilter = groupFilter === 'all'
        || (groupFilter === 'todo' && (isMissing || isWaiting))
        || (groupFilter === 'missing' && isMissing)
        || (groupFilter === 'waiting' && isWaiting)
        || (groupFilter === 'done' && isDone)
        || (groupFilter === 'review' && hasReview)
        || (groupFilter === 'special' && isSpecialRatioGroup(group))

      if (!matchesFilter) return false
      if (!query) return true
      return [group.code, group.label, group.master, group.ratioLabel, group.usage]
        .join(' ')
        .toLowerCase()
        .includes(query)
    })

    return list.sort((a, b) => {
      const aSource = sourceByGroup.has(a.id)
      const bSource = sourceByGroup.has(b.id)
      const aGain = a.sizes.reduce((sum, key) => sum + (coveredTargetKeys.has(key) ? 0 : 1), 0)
      const bGain = b.sizes.reduce((sum, key) => sum + (coveredTargetKeys.has(key) ? 0 : 1), 0)
      const aPending = aSource && a.sizes.some(key => !generatedTargetKeys.has(key))
      const bPending = bSource && b.sizes.some(key => !generatedTargetKeys.has(key))
      const aRank = !aSource && aGain > 0 ? 0 : aPending ? 1 : 2
      const bRank = !bSource && bGain > 0 ? 0 : bPending ? 1 : 2
      if (aRank !== bRank) return aRank - bRank
      return bGain - aGain || b.sizes.length - a.sizes.length
    })
  }, [groupFilter, searchQuery, sourceByGroup, coveredTargetKeys, generatedTargetKeys, sizeByKey])

  const statusMeta = useMemo(() => {
    if (sources.length === 0) {
      return { label: '等待上传母版', className: 'border-zinc-200 bg-zinc-50 text-zinc-700' }
    }
    if (missingTargets > 0) {
      return { label: `待补母版 · ${missingTargets} 个尺寸`, className: 'border-amber-200 bg-amber-50 text-amber-800' }
    }
    if (waitingToGenerate > 0) {
      return { label: `覆盖完成 · 待生成 ${waitingToGenerate}`, className: 'border-blue-200 bg-blue-50 text-blue-800' }
    }
    if (generatedTargets === totalTargets && totalTargets > 0) {
      return { label: '全部生成完成', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' }
    }
    return { label: '处理中', className: 'border-zinc-200 bg-zinc-50 text-zinc-700' }
  }, [sources.length, missingTargets, waitingToGenerate, generatedTargets, totalTargets])

  const cropSettings: BannerCropSettings = {
    cropMode,
    focalPoint,
    outputFormat,
    quality,
    backgroundColor,
  }

  const clearOutputsForSourceIds = (sourceIds: Set<string>) => {
    if (sourceIds.size === 0) return
    setOutputs(prev => {
      const removed = prev.filter(output => sourceIds.has(output.sourceId))
      removed.forEach(output => URL.revokeObjectURL(output.url))
      return prev.filter(output => !sourceIds.has(output.sourceId))
    })
  }

  const invalidateAllOutputs = () => {
    outputs.forEach(output => URL.revokeObjectURL(output.url))
    setOutputs([])
    setProgress(0)
  }

  const addSources = async (fileList: FileList | File[] | null | undefined) => {
    if (!fileList || fileList.length === 0 || isReading) return

    const imageFiles = Array.from(fileList).filter(file =>
      file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)
    )
    if (imageFiles.length === 0) {
      toast({ title: '请选择图片文件', description: '支持 PNG / JPG / WebP / GIF / BMP', variant: 'destructive' })
      return
    }

    const fingerprints = new Set(sources.map(source => fileFingerprint(source.file)))
    const files = imageFiles.filter(file => !fingerprints.has(fileFingerprint(file)))
    const exactSkipped = imageFiles.length - files.length
    if (files.length === 0) {
      toast({ title: '没有新增文件', description: '这些文件已经上传过，不会重复加入。' })
      return
    }

    setIsReading(true)
    setReadProgress(`0 / ${files.length}`)
    const loaded: BannerSource[] = []
    const errors: string[] = []
    let done = 0

    for (const file of files) {
      try {
        loaded.push(await readBannerSource(file))
      } catch (error) {
        errors.push(`${file.name}: ${error instanceof Error ? error.message : '读取失败'}`)
      } finally {
        done += 1
        setReadProgress(`${done} / ${files.length}`)
      }
    }

    let replaced = 0
    const replacedSourceIds = new Set<string>()
    const next = [...sources]

    for (const source of loaded) {
      const sourceGroup = findBestMasterGroup(source)
      const sameGroupIndex = next.findIndex(existing => findBestMasterGroup(existing).id === sourceGroup.id)
      if (sameGroupIndex >= 0) {
        const previous = next[sameGroupIndex]
        replacedSourceIds.add(previous.id)
        URL.revokeObjectURL(previous.previewUrl)
        next[sameGroupIndex] = source
        replaced += 1
      } else {
        next.push(source)
      }
    }

    clearOutputsForSourceIds(replacedSourceIds)
    setSources(next)
    setIsReading(false)
    setReadProgress('')
    if (inputRef.current) inputRef.current.value = ''

    toast({
      title: `已接收 ${loaded.length} 张母版`,
      description: [
        replaced > 0 ? `替换 ${replaced} 个重复母版分类` : '',
        exactSkipped > 0 ? `跳过 ${exactSkipped} 个完全重复文件` : '',
        errors.length > 0 ? `${errors.length} 张读取失败` : '',
      ].filter(Boolean).join(' · ') || '系统已自动归类，同分类只保留最新一张。',
      variant: errors.length > 0 ? 'destructive' : 'default',
    })
  }

  const removeSource = (groupId: string) => {
    const source = sourceByGroup.get(groupId)
    if (!source) return
    URL.revokeObjectURL(source.previewUrl)
    clearOutputsForSourceIds(new Set([source.id]))
    setSources(prev => prev.filter(item => item.id !== source.id))
  }

  const resetAll = () => {
    sources.forEach(source => URL.revokeObjectURL(source.previewUrl))
    outputs.forEach(output => URL.revokeObjectURL(output.url))
    setSources([])
    setOutputs([])
    setProgress(0)
    setExpandedGroupId(null)
    setGroupFilter('todo')
    setSearchQuery('')
    if (inputRef.current) inputRef.current.value = ''
  }

  const buildMissingPlans = () => {
    const existingKeys = new Set(outputs.map(output => `${output.width}x${output.height}`))
    const claimed = new Set(existingKeys)
    const plans: BannerGenerationPlan[] = []

    for (const group of MASTER_GROUPS) {
      const source = sourceByGroup.get(group.id)
      if (!source) continue
      const sizes = getGroupSizes(group, sizeByKey).filter(size => {
        if (claimed.has(size.key)) return false
        claimed.add(size.key)
        return true
      })
      if (sizes.length > 0) plans.push({ source, group, sizes })
    }
    return plans
  }

  const createAndSaveZip = async (items: BannerOutput[]) => {
    const zip = new JSZip()
    const used = new Set<string>()
    for (const output of items) {
      const key = `${output.width}x${output.height}`
      if (used.has(key)) continue
      used.add(key)
      zip.file(output.name, output.blob)
    }
    const blob = await zip.generateAsync({ type: 'blob' })
    saveAs(blob, `banner_master_workbench_${used.size}sizes.zip`)
    return used.size
  }

  const handleGenerateMissing = async () => {
    if (isGenerating || sources.length === 0) return
    const plans = buildMissingPlans()
    const total = plans.reduce((sum, plan) => sum + plan.sizes.length, 0)

    if (total === 0) {
      toast({
        title: '当前可覆盖尺寸已全部生成',
        description: missingTargets > 0 ? `仍有 ${missingTargets} 个尺寸需要补母版。` : '全部目标尺寸均已生成。',
      })
      return
    }

    setIsGenerating(true)
    setProgress(0)
    try {
      const result = await generateBannerOutputs(
        plans,
        cropSettings,
        setProgress,
        { layout: 'flat', useFormatFolder: false }
      )
      setOutputs(prev => [...prev, ...result.outputs])
      setShowResults(true)
      toast({
        title: `新增生成 ${result.outputs.length} 张`,
        description: result.failed > 0 ? `失败 ${result.failed} 张，请复核对应母版。` : '已补齐当前可生成的未完成尺寸。',
        variant: result.failed > 0 ? 'destructive' : 'default',
      })
    } catch (error) {
      toast({ title: '生成失败', description: error instanceof Error ? error.message : '生成过程中出现错误', variant: 'destructive' })
    } finally {
      setIsGenerating(false)
    }
  }

  const handleGenerateAndExport = async () => {
    if (isGenerating || isZipping || sources.length === 0) return
    setIsGenerating(true)
    setProgress(0)
    let nextOutputs = outputs
    let failed = 0

    try {
      const plans = buildMissingPlans()
      const total = plans.reduce((sum, plan) => sum + plan.sizes.length, 0)
      if (total > 0) {
        const result = await generateBannerOutputs(
          plans,
          cropSettings,
          setProgress,
          { layout: 'flat', useFormatFolder: false }
        )
        failed = result.failed
        nextOutputs = [...outputs, ...result.outputs]
        setOutputs(nextOutputs)
      }

      if (nextOutputs.length === 0) {
        toast({ title: '暂无可导出内容', description: '请先上传能够覆盖目标尺寸的母版。' })
        return
      }

      setIsZipping(true)
      const uniqueCount = await createAndSaveZip(nextOutputs)
      toast({
        title: `已导出 ${uniqueCount} 个唯一尺寸`,
        description: [
          failed > 0 ? `本次有 ${failed} 张生成失败` : '',
          missingTargets > 0 ? `仍有 ${missingTargets} 个尺寸尚未覆盖` : '',
        ].filter(Boolean).join(' · ') || '当前全部可用成品已生成并打包。',
        variant: failed > 0 ? 'destructive' : 'default',
      })
    } catch (error) {
      toast({ title: '生成或导出失败', description: error instanceof Error ? error.message : '处理过程中出现错误', variant: 'destructive' })
    } finally {
      setIsGenerating(false)
      setIsZipping(false)
    }
  }

  const downloadZip = async () => {
    if (outputs.length === 0 || isZipping) return
    setIsZipping(true)
    try {
      await createAndSaveZip(outputs)
    } catch (error) {
      toast({ title: 'ZIP 打包失败', description: error instanceof Error ? error.message : '打包失败', variant: 'destructive' })
    } finally {
      setIsZipping(false)
    }
  }

  const onSettingsChange = <T,>(setter: (value: T) => void, value: T) => {
    invalidateAllOutputs()
    setter(value)
  }

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    dragCounterRef.current += 1
    setIsDragging(true)
  }

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1)
    if (dragCounterRef.current === 0) setIsDragging(false)
  }

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    dragCounterRef.current = 0
    setIsDragging(false)
    void addSources(getFilesFromDataTransfer(event.dataTransfer))
  }

  const missingGroupsSorted = useMemo(
    () => MASTER_GROUPS.filter(group => !sourceByGroup.has(group.id)).sort((a, b) => b.sizes.length - a.sizes.length),
    [sourceByGroup]
  )

  const runAiBannerFission = async () => {
    const seedFile = aiSeedFile || sources[0]?.file
    if (!seedFile) {
      toast({ title: '请先选择 1 张核心主图', description: '上传一张主 KV 图作为 AI 裂变参考图', variant: 'destructive' })
      return
    }
    const targets = aiFissionMode === 'top8'
      ? missingGroupsSorted.slice(0, 8)
      : missingGroupsSorted

    if (targets.length === 0) {
      toast({ title: '没有待补母版', description: '全部 30 个母版分类均已上传完成！' })
      return
    }
    if (isAiFissionRunning) return

    setIsAiFissionRunning(true)
    setAiFissionProgress({ done: 0, total: targets.length, currentLabel: targets[0].master })

    const generatedFiles: File[] = []
    const errors: string[] = []
    let doneCount = 0
    let cursor = 0
    const concurrency = 3

    const worker = async () => {
      while (cursor < targets.length) {
        const idx = cursor
        cursor += 1
        const group = targets[idx]
        const [width, height] = group.master.split('x').map(Number)
        setAiFissionProgress(prev => ({ ...prev, currentLabel: `${group.code} ${group.master}` }))

        try {
          const form = new FormData()
          form.append('image', seedFile)
          form.append('prompt', buildBannerMasterPrompt(group, width, height))
          form.append('width', String(width))
          form.append('height', String(height))
          if (aiApiKey.trim()) {
            form.append('apiKey', aiApiKey.trim())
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
          generatedFiles.push(new File([bytes], `${group.code}_${group.master}.png`, { type: 'image/png' }))
        } catch (error) {
          errors.push(`${group.master}: ${error instanceof Error ? error.message : '失败'}`)
        } finally {
          doneCount += 1
          setAiFissionProgress(prev => ({ ...prev, done: doneCount }))
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()))
    setIsAiFissionRunning(false)

    if (generatedFiles.length > 0) {
      await addSources(generatedFiles)
      toast({
        title: `AI 已裂变生成 ${generatedFiles.length}/${targets.length} 张母版`,
        description: errors.length > 0 ? `其中 ${errors.length} 张失败，可重试补齐` : '已自动归类填入工作台，可直接点击生成并打包！',
        variant: errors.length > 0 ? 'destructive' : 'default',
      })
      if (errors.length === 0) {
        setAiFissionOpen(false)
      }
    } else if (errors.length > 0) {
      toast({
        title: 'AI 裂变生成失败',
        description: errors.slice(0, 2).join('；'),
        variant: 'destructive',
      })
    }
  }

  const filterButtons: Array<{ key: GroupFilter; label: string; count?: number }> = [
    { key: 'todo', label: '待处理', count: groupCounts.todo },
    { key: 'missing', label: '待补母版', count: groupCounts.missing },
    { key: 'waiting', label: '待生成', count: groupCounts.waiting },
    { key: 'done', label: '已完成', count: groupCounts.done },
    { key: 'review', label: '需复核', count: groupCounts.review },
    { key: 'special', label: '特殊尺寸', count: groupCounts.special },
    { key: 'all', label: '全部', count: MASTER_GROUPS.length },
  ]

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-3 px-3 py-4 sm:px-4 min-[1440px]:px-6">
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-zinc-950 text-white hover:bg-zinc-950">母版工作台</Badge>
              <Badge variant="outline" className={cn('font-extrabold', statusMeta.className)}>{statusMeta.label}</Badge>
              {overallRisk.total > 0 && (
                <Badge variant="outline" className="border-orange-200 bg-orange-50 text-orange-800">建议复核 {overallRisk.total}</Badge>
              )}
            </div>
            <h2 className="mt-2 flex items-center gap-2 text-xl font-extrabold tracking-tight text-zinc-950">
              <Layers className="h-5 w-5" /> Banner 母版工作台
            </h2>
            <p className="mt-1 text-sm font-medium text-zinc-500">先补缺口，再生成成品。已完成项目默认收起，不再让绿色列表淹没真正要处理的任务。</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              className="bg-zinc-950 text-white hover:bg-zinc-800"
              onClick={() => setAiFissionOpen(true)}
            >
              <Sparkles className="mr-1.5 h-3.5 w-3.5 text-amber-400" />
              1图裂变30母版 (AI)
            </Button>
            <Button variant="outline" size="sm" onClick={() => setGroupFilter('todo')}>只看待处理</Button>
            <Button variant="outline" size="sm" onClick={resetAll} disabled={sources.length === 0 && outputs.length === 0}>清空本次</Button>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard value={`${completedMasters}/${MASTER_GROUPS.length}`} label="已上传母版" helper={`${MASTER_GROUPS.length - completedMasters} 个分类未上传`} />
          <MetricCard value={`${coveredTargets}/${totalTargets}`} label="已覆盖尺寸" helper={`覆盖率 ${coveragePercent}%`} tone="emerald" />
          <MetricCard value={`${generatedTargets}/${totalTargets}`} label="已生成尺寸" helper={`生成率 ${generationPercent}%`} tone="blue" />
          <MetricCard value={totalPendingSizes} label="待处理尺寸" helper={`${missingTargets} 未覆盖 · ${waitingToGenerate} 待生成`} tone="amber" />
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-extrabold text-zinc-500">
              <span>母版覆盖</span><span>{coveragePercent}% · {coveredTargets}/{totalTargets}</span>
            </div>
            <Progress value={coveragePercent} className="h-1.5" />
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-extrabold text-zinc-500">
              <span>成品生成</span><span>{generationPercent}% · {generatedTargets}/{totalTargets}</span>
            </div>
            <Progress value={generationPercent} className="h-1.5" />
          </div>
        </div>
      </section>

      {recommended && (
        <section className="flex flex-col gap-3 rounded-xl border border-violet-200 bg-violet-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="rounded-lg bg-violet-600 p-2 text-white"><Target className="h-4 w-4" /></div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-violet-950">下一步：上传 {recommended.label}</div>
              <div className="mt-0.5 text-xs font-medium text-violet-800/80">可新增覆盖 {gainForGroup(recommended)} 个目标尺寸 · {recommended.usage}</div>
            </div>
          </div>
          <Button size="sm" className="bg-violet-700 hover:bg-violet-800" onClick={() => inputRef.current?.click()}>
            <ImagePlus className="mr-1.5 h-3.5 w-3.5" />上传这张母版
          </Button>
        </section>
      )}

      <div className="grid gap-3 min-[1180px]:grid-cols-[300px_minmax(0,1fr)]">
        <Card className="min-[1180px]:sticky min-[1180px]:top-4 min-[1180px]:self-start">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm">操作中心</CardTitle>
                <CardDescription className="mt-1">上传、设置、生成都放在这里。</CardDescription>
              </div>
              <Badge variant="outline">{sources.length} 张</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div
              className={cn(
                'rounded-xl border border-dashed p-4 text-center transition-colors',
                isDragging ? 'border-zinc-950 bg-zinc-100' : 'border-zinc-300 bg-zinc-50 hover:bg-zinc-100',
                isReading ? 'pointer-events-none opacity-70' : 'cursor-pointer'
              )}
              onClick={() => inputRef.current?.click()}
              onDragEnter={handleDragEnter}
              onDragLeave={handleDragLeave}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
            >
              <input
                ref={inputRef}
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
                className="sr-only"
                onChange={event => void addSources(event.target.files)}
              />
              {isReading ? (
                <>
                  <Loader2 className="mx-auto h-6 w-6 animate-spin" />
                  <div className="mt-2 text-sm font-bold">读取中 {readProgress}</div>
                </>
              ) : (
                <>
                  <Upload className="mx-auto h-6 w-6 text-zinc-600" />
                  <div className="mt-2 text-sm font-extrabold">拖入 / 选择母版</div>
                  <div className="mt-1 text-[10px] font-medium text-zinc-500">支持多选 · 自动归类 · 同类自动替换</div>
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border bg-zinc-50 p-2.5"><div className="font-extrabold text-zinc-950">{coveredTargets}</div><div className="mt-0.5 text-[10px] text-zinc-500">已覆盖</div></div>
              <div className="rounded-lg border bg-zinc-50 p-2.5"><div className="font-extrabold text-blue-700">{generatedTargets}</div><div className="mt-0.5 text-[10px] text-zinc-500">已生成</div></div>
              <div className="rounded-lg border bg-zinc-50 p-2.5"><div className="font-extrabold text-amber-800">{missingTargets}</div><div className="mt-0.5 text-[10px] text-zinc-500">未覆盖</div></div>
              <div className="rounded-lg border bg-zinc-50 p-2.5"><div className="font-extrabold text-violet-700">{waitingToGenerate}</div><div className="mt-0.5 text-[10px] text-zinc-500">待生成</div></div>
            </div>

            <div className="border-t border-zinc-200 pt-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-extrabold text-zinc-800"><Settings2 className="h-3.5 w-3.5" />快速设置</div>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px]" onClick={() => setShowAdvancedSettings(value => !value)}>
                  {showAdvancedSettings ? '收起高级' : '高级设置'}
                  <ChevronDown className={cn('ml-1 h-3 w-3 transition-transform', showAdvancedSettings && 'rotate-180')} />
                </Button>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-[11px]">裁剪模式</Label>
                  <Select value={cropMode} onValueChange={value => onSettingsChange(setCropMode, value as CropMode)}>
                    <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cover">等比填充裁剪</SelectItem>
                      <SelectItem value="contain">完整留边</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">输出格式</Label>
                  <Select value={outputFormat} onValueChange={value => onSettingsChange(setOutputFormat, value as OutputFormat)}>
                    <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="jpg">JPG</SelectItem>
                      <SelectItem value="png">PNG</SelectItem>
                      <SelectItem value="webp">WebP</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {showAdvancedSettings && (
                  <div className="space-y-3 rounded-lg border bg-zinc-50 p-3">
                    <div className="space-y-1">
                      <Label className="text-[11px]">裁剪焦点</Label>
                      <Select value={focalPoint} onValueChange={value => onSettingsChange(setFocalPoint, value as FocalPoint)}>
                        <SelectTrigger className="h-8 bg-white"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="center">居中</SelectItem>
                          <SelectItem value="top">靠上</SelectItem>
                          <SelectItem value="bottom">靠下</SelectItem>
                          <SelectItem value="left">靠左</SelectItem>
                          <SelectItem value="right">靠右</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {(outputFormat === 'jpg' || outputFormat === 'webp') && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between"><Label className="text-[11px]">质量</Label><span className="text-[10px] text-zinc-500">{quality}%</span></div>
                        <Slider value={[quality]} min={50} max={100} step={1} onValueChange={value => onSettingsChange(setQuality, value[0])} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-lg border bg-zinc-50 px-3 py-2.5 text-[10px] font-medium leading-relaxed text-zinc-600">
              主按钮会补齐 <span className="font-extrabold text-violet-700">{waitingToGenerate}</span> 个待生成尺寸，并把当前可用成品统一打包。
              {missingTargets > 0 && <> 还有 <span className="font-extrabold text-amber-800">{missingTargets}</span> 个尺寸需要先补母版。</>}
            </div>

            <Button
              className="w-full bg-red-600 hover:bg-red-700"
              disabled={sources.length === 0 || isGenerating || isZipping || (waitingToGenerate === 0 && outputs.length === 0)}
              onClick={() => void handleGenerateAndExport()}
            >
              {isGenerating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileArchive className="mr-1.5 h-4 w-4" />}
              {isGenerating ? `生成中 ${Math.round(progress)}%` : isZipping ? '打包中...' : waitingToGenerate > 0 ? `生成并导出（${waitingToGenerate}）` : '下载完整 ZIP'}
            </Button>
            {isGenerating && <Progress value={progress} className="h-1.5" />}

            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="sm" disabled={sources.length === 0 || isGenerating || waitingToGenerate === 0} onClick={() => void handleGenerateMissing()}>
                <Zap className="mr-1 h-3.5 w-3.5" />仅生成
              </Button>
              <Button variant="outline" size="sm" disabled={outputs.length === 0 || isZipping} onClick={() => void downloadZip()}>
                <Download className="mr-1 h-3.5 w-3.5" />当前 ZIP
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div>
                <CardTitle className="text-base">母版任务</CardTitle>
                <CardDescription className="mt-1">默认只看真正需要处理的项目；已完成项不再占据第一屏。</CardDescription>
              </div>
              <div className="relative w-full xl:w-[260px]">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  value={searchQuery}
                  onChange={event => setSearchQuery(event.target.value)}
                  placeholder="搜索尺寸、比例、母版..."
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-8 pr-3 text-xs font-medium outline-none transition focus:border-zinc-400 focus:ring-2 focus:ring-zinc-100"
                />
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="mb-3 flex gap-1 overflow-x-auto rounded-xl border bg-zinc-50 p-1">
              {filterButtons.map(item => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setGroupFilter(item.key)}
                  className={cn(
                    'flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[11px] font-extrabold transition',
                    groupFilter === item.key ? 'bg-zinc-950 text-white shadow-sm' : 'text-zinc-500 hover:bg-white hover:text-zinc-950'
                  )}
                >
                  {item.label}
                  <span className={cn('rounded px-1 py-0.5 text-[9px]', groupFilter === item.key ? 'bg-white/15 text-white' : 'bg-zinc-200/70 text-zinc-600')}>{item.count}</span>
                </button>
              ))}
            </div>

            <div className="space-y-2">
              {visibleGroups.map(group => {
                const source = sourceByGroup.get(group.id) || null
                const isExpanded = expandedGroupId === group.id
                const sizes = getGroupSizes(group, sizeByKey)
                const generatedForGroup = new Set(group.sizes.filter(sizeKey => generatedTargetKeys.has(sizeKey)))
                const pendingForGroup = source ? group.sizes.filter(sizeKey => !generatedTargetKeys.has(sizeKey)).length : 0
                const riskCounts = getRiskCounts(source, sizes)
                const reviewTotal = riskCounts.review + riskCounts.high
                const gain = gainForGroup(group)
                const matchLabel = source ? getSourceMatchLabel(source, group) : ''
                const isMissing = !source && gain > 0
                const isWaiting = Boolean(source && pendingForGroup > 0)
                const isDone = Boolean(source && pendingForGroup === 0)

                return (
                  <div key={group.id} className={cn(
                    'overflow-hidden rounded-xl border bg-white transition-colors',
                    isMissing && 'border-amber-200',
                    isWaiting && 'border-blue-200',
                    isDone && 'border-emerald-200'
                  )}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-zinc-50/70"
                      onClick={() => setExpandedGroupId(isExpanded ? null : group.id)}
                    >
                      <div className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-xs font-extrabold',
                        isMissing && 'border-amber-200 bg-amber-50 text-amber-800',
                        isWaiting && 'border-blue-200 bg-blue-50 text-blue-800',
                        isDone && 'border-emerald-200 bg-emerald-50 text-emerald-800',
                        !isMissing && !isWaiting && !isDone && 'border-zinc-200 bg-zinc-50 text-zinc-600'
                      )}>{group.code}</div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-extrabold text-zinc-950">{group.label}</span>
                          {isMissing && <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">待补母版 +{gain}</Badge>}
                          {isWaiting && <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-800">待生成 {pendingForGroup}</Badge>}
                          {isDone && <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700"><CheckCircle2 className="mr-1 h-3 w-3" />已完成</Badge>}
                          {!source && gain === 0 && <Badge variant="outline" className="text-zinc-500">无需补</Badge>}
                          {source && reviewTotal > 0 && <Badge variant="outline" className="border-orange-200 bg-orange-50 text-orange-800">需复核 {reviewTotal}</Badge>}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-medium text-zinc-500">
                          <span className="font-mono">母版 {group.master}</span>
                          <span>{group.ratioLabel}</span>
                          <span>负责 {group.sizes.length} 个尺寸</span>
                          {source && <span className="text-emerald-700">{matchLabel}</span>}
                        </div>
                      </div>

                      <div className="hidden shrink-0 text-right sm:block">
                        <div className="text-sm font-extrabold tabular-nums text-zinc-950">{source ? `${generatedForGroup.size}/${group.sizes.length}` : `+${gain}`}</div>
                        <div className="text-[9px] font-medium text-zinc-400">{source ? '已生成/负责' : '新增覆盖'}</div>
                      </div>
                      {isExpanded ? <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />}
                    </button>

                    {isExpanded && (
                      <div className="border-t bg-zinc-50/40 p-3">
                        <div className="grid gap-3 lg:grid-cols-[220px_minmax(0,1fr)]">
                          <div>
                            {source ? (
                              <div className="rounded-lg border bg-white p-2">
                                <img src={source.previewUrl} alt="" className="aspect-video w-full rounded-md border bg-zinc-100 object-cover" />
                                <div className="mt-2 truncate text-xs font-bold" title={source.name}>{source.name}</div>
                                <div className="mt-0.5 text-[10px] text-zinc-500">{source.width}×{source.height} · {formatBytes(source.size)}</div>
                                <div className="mt-2 grid grid-cols-2 gap-1.5">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 text-xs px-2"
                                    onClick={event => {
                                      event.stopPropagation()
                                      const [w, h] = group.master.split('x').map(Number)
                                      void navigator.clipboard.writeText(buildBannerMasterPrompt(group, w, h))
                                      toast({ title: `已复制 ${group.master} 专属话术`, description: '可直接粘贴到 OpenAI Playground 生图' })
                                    }}
                                  >
                                    <Copy className="mr-1 h-3 w-3" />复制话术
                                  </Button>
                                  <Button variant="outline" size="sm" className="h-7 text-xs px-2" onClick={event => { event.stopPropagation(); removeSource(group.id) }}>
                                    <Trash2 className="mr-1 h-3 w-3" />移除
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <div className="rounded-lg border border-dashed bg-white p-4 text-center">
                                <Upload className="mx-auto h-5 w-5 text-zinc-500" />
                                <div className="mt-2 text-xs font-bold">需要 {group.master}</div>
                                <div className="mt-1 text-[10px] leading-relaxed text-zinc-500">{group.usage}</div>
                                <div className="mt-3 flex items-center justify-center gap-1.5">
                                  <Button size="sm" className="h-7 text-xs" onClick={event => { event.stopPropagation(); inputRef.current?.click() }}>上传母版</Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 text-xs"
                                    onClick={event => {
                                      event.stopPropagation()
                                      const [w, h] = group.master.split('x').map(Number)
                                      void navigator.clipboard.writeText(buildBannerMasterPrompt(group, w, h))
                                      toast({ title: `已复制 ${group.master} 专属话术`, description: '可直接粘贴到 OpenAI Playground 生图' })
                                    }}
                                  >
                                    <Copy className="mr-1 h-3 w-3" />复制话术
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>

                          <div>
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                              <div className="text-xs font-extrabold">负责尺寸 · {sizes.length} 个</div>
                              {source && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700">安全 {riskCounts.safe}</Badge>
                                  {riskCounts.review > 0 && <Badge variant="outline" className="border-amber-200 bg-amber-50 text-[10px] text-amber-800">复核 {riskCounts.review}</Badge>}
                                  {riskCounts.high > 0 && <Badge variant="outline" className="border-red-200 bg-red-50 text-[10px] text-red-700">高风险 {riskCounts.high}</Badge>}
                                </div>
                              )}
                            </div>

                            {source && riskCounts.maxLoss > 0.03 && (
                              <div className="mb-2 flex items-center gap-1 text-[10px] font-bold text-zinc-500">
                                <AlertTriangle className="h-3 w-3 text-amber-600" />最大裁切差异约 {(riskCounts.maxLoss * 100).toFixed(1)}%，建议抽查对应输出。
                              </div>
                            )}

                            <div className="flex flex-wrap gap-1.5">
                              {[...group.sizes].sort(sortSizeKey).map(sizeKey => {
                                const generated = generatedForGroup.has(sizeKey)
                                const target = sizeByKey.get(sizeKey)
                                const sizeLoss = source && target ? getCropLoss(source, target) : 0
                                const sizeRisk = riskMeta(sizeLoss)
                                return (
                                  <Badge
                                    key={sizeKey}
                                    variant="outline"
                                    title={source ? `${sizeRisk.label} · 裁切差异约 ${(sizeLoss * 100).toFixed(1)}%${generated ? ' · 已生成' : ' · 待生成'}` : '等待母版'}
                                    className={cn('font-mono text-[10px]', source ? sizeRisk.className : 'border-zinc-200 bg-white text-zinc-500', generated && 'ring-1 ring-emerald-500/30')}
                                  >
                                    {generated ? '✓ ' : ''}{sizeKey}
                                  </Badge>
                                )
                              })}
                            </div>
                            <p className="mt-3 text-[10px] font-medium leading-relaxed text-zinc-500">{group.description}</p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}

              {visibleGroups.length === 0 && (
                <div className="rounded-xl border border-dashed py-14 text-center">
                  <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
                  <div className="mt-2 text-sm font-extrabold">当前筛选没有任务</div>
                  <div className="mt-1 text-xs text-zinc-500">可以切换到“全部”，或清空搜索条件。</div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {outputs.length > 0 && (
        <Card>
          <CardHeader className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" className="min-w-0 text-left" onClick={() => setShowResults(value => !value)}>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-sm">已生成结果</CardTitle>
                  <ChevronDown className={cn('h-4 w-4 text-zinc-400 transition-transform', showResults && 'rotate-180')} />
                </div>
                <CardDescription className="mt-1">{generatedTargets}/{totalTargets} 个唯一尺寸 · {generationPercent}% · {formatBytes(outputs.reduce((sum, output) => sum + output.blob.size, 0))}</CardDescription>
              </button>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setShowResults(value => !value)}>{showResults ? '收起预览' : '展开预览'}</Button>
                <Button size="sm" variant="outline" onClick={() => void downloadZip()} disabled={isZipping}>
                  <Download className="mr-1.5 h-3.5 w-3.5" />下载 ZIP
                </Button>
              </div>
            </div>
          </CardHeader>
          {showResults && (
            <CardContent className="border-t pt-3">
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8 xl:grid-cols-10">
                {outputs.slice(0, 40).map(output => (
                  <a key={output.id} href={output.url} download={output.name} className="overflow-hidden rounded-lg border bg-white hover:border-zinc-500" title={`${output.width}×${output.height}`}>
                    <img src={output.url} alt="" className="aspect-video w-full bg-zinc-100 object-cover" />
                    <div className="truncate px-1.5 py-1 text-center font-mono text-[9px] text-zinc-500">{output.width}×{output.height}</div>
                  </a>
                ))}
              </div>
              {outputs.length > 40 && <div className="mt-2 text-center text-[10px] text-zinc-500">仅展示前 40 张，ZIP 会包含全部唯一尺寸。</div>}
            </CardContent>
          )}
        </Card>
      )}

      <Dialog open={aiFissionOpen} onOpenChange={setAiFissionOpen}>
        <DialogContent className="max-w-xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-amber-500" />
              1 张核心主图 → AI 批量裂变 Banner 母版
            </DialogTitle>
            <DialogDescription className="text-xs">
              上传 1 张核心 KV 主图，自动按不同比例（超宽条 / 宽横 / 4:3 / 方图 / 竖版）重构图并填入待补母版，绝不补白边。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label className="text-xs">1. 选择核心参考主图</Label>
              <input
                ref={aiSeedInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={e => setAiSeedFile(e.target.files?.[0] || null)}
              />
              <div className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-3 py-2.5">
                <span className="text-xs text-zinc-600 truncate">
                  {aiSeedFile
                    ? `已选：${aiSeedFile.name}`
                    : sources[0]
                      ? `默认复用已上传主图：${sources[0].name}`
                      : '尚未选择核心主图'}
                </span>
                <Button type="button" variant="outline" size="sm" className="h-7 text-xs shrink-0" onClick={() => aiSeedInputRef.current?.click()}>
                  <Upload className="mr-1 h-3 w-3" />
                  选择主图
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">2. 选择裂变范围（当前待补 {missingGroupsSorted.length} 个母版）</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAiFissionMode('top8')}
                  className={cn(
                    'rounded-xl border p-3 text-left transition-all',
                    aiFissionMode === 'top8'
                      ? 'border-zinc-950 bg-zinc-950 text-white'
                      : 'border-zinc-200 bg-white hover:border-zinc-400'
                  )}
                >
                  <div className="text-xs font-semibold">极速高覆盖（前 8 大母版）</div>
                  <div className={cn('text-[11px] mt-0.5', aiFissionMode === 'top8' ? 'text-zinc-300' : 'text-zinc-500')}>
                    优先补齐覆盖量最高的 8 个缺口，省时省费
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setAiFissionMode('all')}
                  className={cn(
                    'rounded-xl border p-3 text-left transition-all',
                    aiFissionMode === 'all'
                      ? 'border-zinc-950 bg-zinc-950 text-white'
                      : 'border-zinc-200 bg-white hover:border-zinc-400'
                  )}
                >
                  <div className="text-xs font-semibold">全量补齐（全部 {missingGroupsSorted.length} 个）</div>
                  <div className={cn('text-[11px] mt-0.5', aiFissionMode === 'all' ? 'text-zinc-300' : 'text-zinc-500')}>
                    3 并发自动生成全部缺口母版，一次覆盖 240 尺寸
                  </div>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="banner-ai-key" className="text-xs">
                3. OpenAI API Key（选填：留空默认走服务端 OPENAI_API_KEY）
              </Label>
              <Input
                id="banner-ai-key"
                type="password"
                value={aiApiKey}
                onChange={e => setAiApiKey(e.target.value)}
                placeholder="sk-..."
                className="h-8 text-xs font-mono rounded-lg"
              />
            </div>

            {isAiFissionRunning && (
              <div className="space-y-1.5 rounded-xl border bg-zinc-50 p-3">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>正在并发生成：{aiFissionProgress.currentLabel}</span>
                  <span className="font-mono">{aiFissionProgress.done}/{aiFissionProgress.total}</span>
                </div>
                <Progress value={aiFissionProgress.total > 0 ? Math.round((aiFissionProgress.done / aiFissionProgress.total) * 100) : 0} className="h-1.5" />
              </div>
            )}

            <Button
              className="w-full h-9 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800"
              disabled={isAiFissionRunning || missingGroupsSorted.length === 0 || (!aiSeedFile && sources.length === 0)}
              onClick={() => void runAiBannerFission()}
            >
              {isAiFissionRunning ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  正在裂变生成 ({aiFissionProgress.done}/{aiFissionProgress.total})...
                </>
              ) : (
                <>
                  <Sparkles className="mr-1.5 h-4 w-4 text-amber-400" />
                  开始一键裂变生成（{aiFissionMode === 'top8' ? Math.min(8, missingGroupsSorted.length) : missingGroupsSorted.length} 张母版）
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
