'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Menu, LayoutDashboard, Database, ListChecks, ClipboardCheck, FileDown, FileUp,
  Plus, Pencil, Trash2, Search, Filter, ChevronLeft, ChevronRight,
  AlertTriangle, CheckCircle2, XCircle, Info, Copy, Check, Download,
  Upload, Loader2, BarChart3, Clock, AlertOctagon, X, Layers, Zap, Target, ArrowRight, ArrowDown,
  FileSearch, RefreshCw, FileText, ImagePlus, FileImage, Eye, ScrollText,
  Star, Settings, Crop, PlusCircle, Minus, Move, Maximize2, Ruler, Smartphone, PackageOpen, Sparkles
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Checkbox } from '@/components/ui/checkbox'
import { Separator } from '@/components/ui/separator'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Slider } from '@/components/ui/slider'
import { useToast } from '@/hooks/use-toast'
import IconCropView from '@/components/icon-crop-view'
import BannerCropSuiteView from '@/components/banner-crop-suite-view'
import AiSafeOutpaintView from '@/components/ai-safe-outpaint-view'
import StoreScreenshotCropView from '@/components/store-screenshot-crop-view'
import ImageFormatConverterView from '@/components/image-format-converter-view'
import QuickResizeView from '@/components/quick-resize-view'
import ProductionBoardView from '@/components/production-board-view'
import SizeBasedWorkflowView from '@/components/size-based-workflow-view'
import AssetTransitStationView from '@/components/asset-transit-station-view'
import { PRODUCT_CHANGELOG } from '@/data/product-changelog'

// ========== Types ==========
interface MaterialSpec {
  id: string
  channel: string
  name: string
  width: number
  height: number
  format: string
  maxSize: number
  isRequired: boolean
  copyLimit: string
  forbidden: string
  remark: string
  priority: string
  createdAt: string
}

interface Batch {
  id: string
  gameName: string
  batchName: string
  status: string
  createdAt: string
  tasks: TaskItem[]
}

interface TaskItem {
  id: string
  batchId: string
  specId: string
  specChannel: string
  specName: string
  specWidth: number
  specHeight: number
  specFormat: string
  specMaxSize: number
  specIsRequired: boolean
  suggestedFileName: string
  status: string
  remark: string
  createdAt: string
}

interface AcceptanceResult {
  fileName: string
  taskItemId: string
  specName: string
  specChannel: string
  fileWidth: number | null
  fileHeight: number | null
  fileFormat: string | null
  fileSize: number | null
  severity: string
  message: string
  matchedTaskCount?: number
  matchedChannels?: string[]
  isNew?: boolean
}

interface AcceptanceSizeEntry {
  size: string
  width: number
  height: number
  specName: string
  format: string
  channelCount: number
  taskCount: number
  channels: string
  fileName?: string
  submittedAt?: string
}

interface AcceptanceBatchProgress {
  requiredSizes: number
  coveredSizes: number
  missingSizes: number
  coveredList: AcceptanceSizeEntry[]
  missingList: AcceptanceSizeEntry[]
}

const NAV_GROUPS = [
  {
    label: '总览',
    items: [
      { id: 'dashboard', label: '工作台', icon: LayoutDashboard },
      { id: 'productionBoard', label: '生产看板', icon: Zap },
      { id: 'sizeWorkflow', label: '按尺寸生产', icon: Ruler },
    ],
  },
  {
    label: '流程',
    items: [
      { id: 'specs', label: '素材规格库', icon: Database },
      { id: 'categorize', label: '智能归类', icon: Layers },
      { id: 'digest', label: '需求消化', icon: FileSearch },
      { id: 'tasks', label: '任务生成器', icon: ListChecks },
      { id: 'acceptance', label: '素材验收', icon: ClipboardCheck },
      { id: 'assetTransit', label: '素材中转站', icon: PackageOpen },
    ],
  },
  {
    label: '图片工具',
    items: [
      { id: 'iconCrop', label: 'Icon 裁剪', icon: Crop },
      { id: 'bannerCrop', label: 'Banner 裁剪', icon: FileImage },
      { id: 'aiSafeOutpaint', label: 'AI 安全扩图', icon: Sparkles },
      { id: 'storeScreenshot', label: '商店五图母版裁剪', icon: Smartphone },
      { id: 'quickResize', label: '快速改图', icon: Zap },
      { id: 'imageConvert', label: '格式转换', icon: FileDown },
    ],
  },
  {
    label: '记录',
    items: [
      { id: 'logs', label: '更新日志', icon: ScrollText },
    ],
  },
] as const

const NAV_IDS = new Set(NAV_GROUPS.flatMap(group => group.items.map(item => item.id)))

const TOP_SHORTCUTS = [
  { id: 'quickResize', label: '快速改图', icon: Zap },
  { id: 'bannerCrop', label: 'Banner 裁剪', icon: FileImage },
  { id: 'aiSafeOutpaint', label: 'AI 扩图', icon: Sparkles },
  { id: 'acceptance', label: '素材验收', icon: ClipboardCheck },
] as const

function getInitialViewFromBrowser() {
  if (typeof window === 'undefined') return 'dashboard'

  const params = new URLSearchParams(window.location.search)
  const viewFromUrl = params.get('view') || window.location.hash.replace(/^#/, '')
  if (NAV_IDS.has(viewFromUrl)) return viewFromUrl

  const storedView = window.localStorage.getItem('qdsc_active_view') || ''
  if (NAV_IDS.has(storedView)) return storedView

  return 'dashboard'
}

interface AcceptanceSessionSummary {
  passed: number
  duplicate: number
  failed: number
  total: number
}

interface AcceptanceSizeSummary {
  requiredSizes: number
  coveredSizes: number
  uploadedSizes: number
  missingSizes: number
}

interface CategorizeData {
  summary: {
    totalSpecs: number
    withDimensions: number
    uniqueAssets: number
    reusableAssets: number
    savedWork: number
    savedPercent: number
    totalChannels: number
  }
  materialTypes: Array<{
    name: string
    normalized: string
    sizes: Array<{ w: number; h: number; format: string; channels: string[]; count: number }>
    totalSpecs: number
    uniqueSizes: number
    totalChannels: number
  }>
  sharedSizes: Array<{
    width: number
    height: number
    materialNames: string[]
    channels: string[]
    totalSpecs: number
  }>
  highPriority: Array<{
    key: string
    name: string
    width: number
    height: number
    format: string
    channels: string[]
    isRequired: boolean
    totalSpecs: number
  }>
}

interface DigestResult {
  summary: {
    totalItems: number
    uniqueAssets: number
    uniqueSizes: number
    newSizes: number
    reusableSizes: number
    scenes: string[]
    channelName: string
  }
  items: Array<{
    scene: string
    location: string
    name: string
    width: number
    height: number
    format: string
    maxSize: number
    isRequired: boolean
    priority: string
    sizeText: string
    remark: string
    isNew: boolean
    matchedExisting: Array<{ channel: string; name: string; width: number; height: number }>
  }>
  sizeAnalysis: {
    newSizes: Array<{ width: number; height: number; usedBy: string[] }>
    reusableSizes: Array<{ width: number; height: number; existingChannels: string[]; usedBy: string[] }>
  }
  actionPlan: Array<{
    name: string
    size: string
    scenes: string[]
    action: 'new' | 'resize' | 'reuse'
    detail: string
  }>
  savedPercent: number
}

interface DashboardData {
  batch: { id: string; gameName: string; batchName: string; status: string }
  stats: { total: number; completed: number; error: number; pending: number; inProgress: number; missingRequired: number }
  channelGroups: Record<string, { total: number; completed: number; error: number; pending: number; inProgress: number }>
  recentAcceptance: Array<{ id: string; fileName: string; severity: string; message: string; createdAt: string }>
}

const emptySpecsData = { items: [] as MaterialSpec[], total: 0, channels: [] as string[] }
const ADMIN_ACTION_HEADER = 'x-qdsc-admin-token'

async function readJsonOrNull<T>(res: Response): Promise<T | null> {
  if (!res.ok) return null
  try {
    return await res.json()
  } catch (error) {
    console.error('[qdsc] failed to parse JSON response', error)
    return null
  }
}

async function readResponseError(res: Response) {
  try {
    const data = await res.json()
    if (data?.error) return String(data.error)
  } catch {
    // ignore malformed error payload
  }
  return `请求失败 (${res.status})`
}

function promptAdminToken(actionName: string) {
  if (typeof window === 'undefined') return null
  const value = window.prompt(`${actionName}\n请输入管理口令（环境变量 QDSC_ADMIN_TOKEN）：`)
  return value?.trim() || null
}

function adminHeaders(token: string) {
  return { [ADMIN_ACTION_HEADER]: token }
}

function getActiveNavEntry(activeTab: string) {
  for (const group of NAV_GROUPS) {
    const item = group.items.find(navItem => navItem.id === activeTab)
    if (item) return { group: group.label, item }
  }
  return { group: '总览', item: NAV_GROUPS[0].items[0] }
}

function normalizeSpecsData(data: unknown): typeof emptySpecsData {
  if (!data || typeof data !== 'object') return emptySpecsData
  const value = data as Partial<typeof emptySpecsData>
  return {
    items: Array.isArray(value.items) ? value.items : [],
    total: typeof value.total === 'number' ? value.total : 0,
    channels: Array.isArray(value.channels) ? value.channels : [],
  }
}

// ========== Digest View ==========
function DigestView() {
  const [result, setResult] = useState<DigestResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [channelName, setChannelName] = useState('')
  const [importing, setImporting] = useState(false)
  const [copied, setCopied] = useState(false)
  const [activeScene, setActiveScene] = useState('')
  const { toast } = useToast()
  const fileInputRef = useState<HTMLInputElement | null>(null)
  const [fileInput, setFileInput] = useState<HTMLInputElement | null>(null)

  const handleFile = async (file: File) => {
    setLoading(true)
    setError('')
    setResult(null)
    const fd = new FormData()
    fd.append('file', file)
    try {
      const res = await fetch('/api/specs/digest', { method: 'POST', body: fd })
      const data = await res.json()
      if (data.error) {
        setError(data.error)
      } else {
        setResult(data)
        setChannelName(data.summary.channelName)
        setActiveScene(data.summary.scenes[0] || '')
      }
    } catch {
      setError('解析文件时出错')
    }
    setLoading(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const file = e.dataTransfer.files[0]
    if (file) handleFile(file)
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
  }

  const handleImport = async () => {
    if (!result) return
    const name = channelName || result.summary.channelName
    if (!name) {
      toast({ title: '请输入渠道名称', variant: 'destructive' })
      return
    }
    setImporting(true)
    try {
      const res = await fetch('/api/specs/digest/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelName: name, items: result.items }),
      })
      const data = await res.json()
      if (data.error) {
        toast({ title: '导入失败', description: data.error, variant: 'destructive' })
      } else {
        toast({ title: '导入成功', description: `新增 ${data.created} 条，跳过 ${data.skipped} 条` })
      }
    } catch {
      toast({ title: '导入出错', variant: 'destructive' })
    }
    setImporting(false)
  }

  const handleDownloadTemplates = () => {
    if (!result) return
    const newSizes = result.sizeAnalysis.newSizes
    for (const s of newSizes) {
      const canvas = document.createElement('canvas')
      canvas.width = s.width
      canvas.height = s.height
      const ctx = canvas.getContext('2d')
      if (!ctx) continue
      ctx.fillStyle = '#f0f0f0'
      ctx.fillRect(0, 0, s.width, s.height)
      ctx.fillStyle = '#999'
      const fontSize = Math.max(12, Math.min(s.width, s.height) / 15)
      ctx.font = `${fontSize}px sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(`${s.width} × ${s.height}`, s.width / 2, s.height / 2)
      canvas.toBlob(blob => {
        if (!blob) return
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `template_${s.width}x${s.height}.png`
        a.click()
        URL.revokeObjectURL(url)
      }, 'image/png')
    }
    toast({ title: `正在下载 ${newSizes.length} 个模板` })
  }

  const handleCopyFileList = () => {
    if (!result) return
    const text = result.items.map((item, i) =>
      `${i + 1}. ${item.name} (${item.width}x${item.height} ${item.format}) - ${item.location}${item.isNew ? ' [新尺寸]' : ' [可复用]'}${item.isRequired ? ' [必做]' : ''}`
    ).join('\n')
    navigator.clipboard.writeText(`📋 ${channelName || result.summary.channelName} 素材需求清单\n共 ${result.items.length} 项\n\n${text}`)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleReUpload = () => {
    setResult(null)
    setError('')
  }

  // Upload view
  if (!result && !loading && !error) {
    return (
      <div className="p-4 max-w-2xl mx-auto">
        <div className="mb-4">
          <h2 className="text-lg font-semibold">需求消化</h2>
          <p className="text-xs text-muted-foreground">上传渠道需求 Excel，快速分析新增与可复用素材</p>
        </div>
        <Card className="p-6">
          <div
            className="border-2 border-dashed rounded-lg p-12 text-center cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors"
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onClick={() => fileInput?.click()}
          >
            <Upload className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
            <div className="text-sm font-medium">拖拽 Excel 文件到此处，或点击上传</div>
            <div className="text-xs text-muted-foreground mt-1">支持 .xlsx, .xls, .csv 格式</div>
          </div>
          <input
            ref={setFileInput}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={e => {
              const f = e.target.files?.[0]
              if (f) handleFile(f)
              e.target.value = ''
            }}
          />
          <div className="mt-4 space-y-2">
            <div className="flex items-start gap-2 text-xs text-muted-foreground">
              <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>系统将自动解析 Excel 中的素材需求，与现有规格库 (1332+ 条) 进行交叉比对，识别可复用尺寸和需新做的素材。</span>
            </div>
            <div className="flex items-start gap-2 text-xs text-muted-foreground">
              <Zap className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>支持多 Sheet 解析、合并单元格、多尺寸行、优先级标注等复杂格式。</span>
            </div>
          </div>
        </Card>
      </div>
    )
  }

  // Loading view
  if (loading) {
    return (
      <div className="p-4 max-w-2xl mx-auto">
        <div className="mb-4">
          <h2 className="text-lg font-semibold">需求消化</h2>
          <p className="text-xs text-muted-foreground">正在解析文件...</p>
        </div>
        <Card className="p-12 text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
          <div className="text-sm mt-3 text-muted-foreground">智能分析中，请稍候...</div>
        </Card>
      </div>
    )
  }

  // Error view
  if (error) {
    return (
      <div className="p-4 max-w-2xl mx-auto">
        <div className="mb-4">
          <h2 className="text-lg font-semibold">需求消化</h2>
        </div>
        <Card className="p-6 text-center">
          <AlertTriangle className="h-8 w-8 mx-auto text-red-500" />
          <div className="text-sm mt-3 text-red-600">{error}</div>
          <Button variant="outline" size="sm" className="mt-4" onClick={handleReUpload}>重新上传</Button>
        </Card>
      </div>
    )
  }

  if (!result) return null

  const { summary, items, sizeAnalysis, actionPlan, savedPercent } = result
  const filteredItems = activeScene ? items.filter(i => i.scene === activeScene) : items
  const reuseCount = items.filter(i => !i.isNew).length

  return (
    <div className="p-4 space-y-4 max-w-7xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">需求消化分析</h2>
          <p className="text-xs text-muted-foreground">
            渠道: <span className="font-medium text-foreground">{summary.channelName}</span> · 共解析 {summary.scenes.length} 个场景
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleReUpload}>
            <RefreshCw className="h-3.5 w-3.5 mr-1" />重新上传
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          { label: '总素材项', value: summary.totalItems, icon: FileText, color: 'text-foreground' },
          { label: '素材种类', value: summary.uniqueAssets, icon: Layers, color: 'text-foreground' },
          { label: '可复用尺寸', value: summary.reusableSizes, icon: CheckCircle2, color: 'text-emerald-600' },
          { label: '新尺寸', value: summary.newSizes, icon: AlertTriangle, color: 'text-red-600' },
          { label: '工作量节省', value: `${savedPercent}%`, icon: Zap, color: 'text-amber-600' },
        ].map(s => (
          <Card key={s.label} className="p-3">
            <div className="flex items-center gap-2">
              <s.icon className={`h-4 w-4 ${s.color}`} />
              <span className="text-xs text-muted-foreground">{s.label}</span>
            </div>
            <div className="text-2xl font-bold mt-1">{s.value}</div>
          </Card>
        ))}
      </div>

      {/* Scene Tabs */}
      {summary.scenes.length > 1 && (
        <Tabs value={activeScene} onValueChange={setActiveScene}>
          <TabsList className="h-8">
            <TabsTrigger value="" className="text-xs h-6 px-2">全部 ({items.length})</TabsTrigger>
            {summary.scenes.map(scene => {
              const count = items.filter(i => i.scene === scene).length
              return <TabsTrigger key={scene} value={scene} className="text-xs h-6 px-2">{scene} ({count})</TabsTrigger>
            })}
          </TabsList>
        </Tabs>
      )}

      {/* Per-scene asset table */}
      <Card>
        <CardHeader className="py-3 px-4">
          <CardTitle className="text-sm">素材清单 {activeScene && <span className="text-muted-foreground font-normal">/ {activeScene}</span>}</CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-3">
          <div className="max-h-96 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs h-8 w-24">素材名称</TableHead>
                  <TableHead className="text-xs h-8 w-32">位置</TableHead>
                  <TableHead className="text-xs h-8 w-28 text-center">尺寸</TableHead>
                  <TableHead className="text-xs h-8 w-16 text-center">格式</TableHead>
                  <TableHead className="text-xs h-8 w-14 text-center">必做</TableHead>
                  <TableHead className="text-xs h-8 w-14 text-center">优先级</TableHead>
                  <TableHead className="text-xs h-8">状态</TableHead>
                  <TableHead className="text-xs h-8">备注</TableHead>
                  <TableHead className="text-xs h-8 w-40">复用来源</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredItems.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center py-8 text-muted-foreground text-sm">暂无数据</TableCell>
                  </TableRow>
                ) : (
                  filteredItems.map((item, idx) => (
                    <TableRow key={`${item.scene}-${item.name}-${item.width}x${item.height}-${idx}`} className="text-xs">
                      <TableCell className="py-1.5 font-medium">{item.name}</TableCell>
                      <TableCell className="py-1.5 text-muted-foreground">{item.location}</TableCell>
                      <TableCell className="py-1.5 text-center font-mono">
                        {item.width}x{item.height}
                        <Badge className={`ml-1 text-[9px] px-1 py-0 ${item.isNew ? 'bg-red-100 text-red-700 hover:bg-red-100' : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-100'}`}>
                          {item.isNew ? '新' : '复用'}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-1.5 text-center">
                        <Badge variant="secondary" className="text-[10px] px-1.5">{item.format}</Badge>
                      </TableCell>
                      <TableCell className="py-1.5 text-center">
                        {item.isRequired ? <Badge className="bg-emerald-100 text-emerald-700 text-[10px] px-1.5 hover:bg-emerald-100">必做</Badge> : <span className="text-muted-foreground">选做</span>}
                      </TableCell>
                      <TableCell className="py-1.5 text-center">
                        <PriorityBadge priority={item.priority} />
                      </TableCell>
                      <TableCell className="py-1.5 text-center">
                        {item.maxSize > 0 && <span className="text-muted-foreground">{item.maxSize}KB</span>}
                      </TableCell>
                      <TableCell className="py-1.5 text-muted-foreground max-w-24 truncate">{item.remark || '-'}</TableCell>
                      <TableCell className="py-1.5">
                        {item.matchedExisting.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {item.matchedExisting.slice(0, 3).map((m, i) => (
                              <Badge key={i} variant="outline" className="text-[9px] px-1 py-0">
                                {m.channel} · {m.name}
                              </Badge>
                            ))}
                            {item.matchedExisting.length > 3 && (
                              <span className="text-[9px] text-muted-foreground">+{item.matchedExisting.length - 3}</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-red-500 text-[10px]">无匹配</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Size reuse analysis */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Reusable sizes */}
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-sm text-emerald-700">✅ 可直接复用 ({sizeAnalysis.reusableSizes.length})</CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3">
            <div className="max-h-60 overflow-auto space-y-2">
              {sizeAnalysis.reusableSizes.length === 0 ? (
                <div className="text-xs text-muted-foreground text-center py-4">无可复用尺寸</div>
              ) : (
                sizeAnalysis.reusableSizes.map(s => (
                  <div key={`${s.width}x${s.height}`} className="flex items-center gap-2 text-xs p-2 rounded bg-emerald-50 dark:bg-emerald-950/20">
                    <span className="font-mono font-medium w-24 shrink-0">{s.width}x{s.height}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-muted-foreground truncate">用于: {s.usedBy.join(', ')}</div>
                      <div className="text-emerald-600 mt-0.5 truncate">已有渠道: {s.existingChannels.join(', ')}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* New sizes */}
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-sm text-red-700">🆕 需新建 ({sizeAnalysis.newSizes.length})</CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3">
            <div className="max-h-60 overflow-auto space-y-2">
              {sizeAnalysis.newSizes.length === 0 ? (
                <div className="text-xs text-muted-foreground text-center py-4">无新尺寸</div>
              ) : (
                sizeAnalysis.newSizes.map(s => (
                  <div key={`${s.width}x${s.height}`} className="flex items-center gap-2 text-xs p-2 rounded bg-red-50 dark:bg-red-950/20">
                    <span className="font-mono font-medium w-24 shrink-0">{s.width}x{s.height}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-muted-foreground truncate">用于: {s.usedBy.join(', ')}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Action Plan */}
      <Card>
        <CardHeader className="py-3 px-4">
          <CardTitle className="text-sm">📋 执行计划</CardTitle>
          <CardDescription className="text-xs">共 {actionPlan.length} 项 · 可复用 {actionPlan.filter(a => a.action === 'reuse').length} · 需缩放 {actionPlan.filter(a => a.action === 'resize').length} · 需新做 {actionPlan.filter(a => a.action === 'new').length}</CardDescription>
        </CardHeader>
        <CardContent className="px-4 pb-3">
          <div className="max-h-64 overflow-auto space-y-1.5">
            {actionPlan.map((plan, idx) => {
              const actionConfig = {
                new: { icon: '🆕', label: '需新做', cls: 'border-red-200 bg-red-50 dark:bg-red-950/20' },
                resize: { icon: '🔄', label: '可缩放', cls: 'border-amber-200 bg-amber-50 dark:bg-amber-950/20' },
                reuse: { icon: '✅', label: '可复用', cls: 'border-emerald-200 bg-emerald-50 dark:bg-emerald-950/20' },
              }[plan.action]
              return (
                <div key={idx} className={`flex items-center gap-2 text-xs p-2 rounded border ${actionConfig.cls}`}>
                  <span className="shrink-0">{actionConfig.icon}</span>
                  <Badge variant="outline" className="text-[9px] px-1 py-0 shrink-0 w-12 justify-center">{actionConfig.label}</Badge>
                  <span className="font-medium shrink-0 w-24 truncate">{plan.name}</span>
                  <span className="font-mono text-muted-foreground shrink-0">{plan.size}</span>
                  <span className="text-muted-foreground flex-1 truncate">{plan.detail}</span>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* Action Buttons */}
      <Card className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label className="text-xs font-medium">渠道名称</Label>
            <Input
              className="h-8 text-sm"
              value={channelName}
              onChange={e => setChannelName(e.target.value)}
              placeholder={summary.channelName}
            />
            <Button size="sm" className="w-full" onClick={handleImport} disabled={importing}>
              {importing ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Download className="h-4 w-4 mr-1" />}
              {importing ? '导入中...' : '导入到规格库'}
            </Button>
            <p className="text-[10px] text-muted-foreground">将所有解析的素材导入为规格记录</p>
          </div>
          <div className="space-y-2">
            <div className="h-5" />
            <Button variant="outline" size="sm" className="w-full" onClick={handleDownloadTemplates} disabled={sizeAnalysis.newSizes.length === 0}>
              <FileDown className="h-4 w-4 mr-1" />
              下载空白模板 ({sizeAnalysis.newSizes.length} 个新尺寸)
            </Button>
            <p className="text-[10px] text-muted-foreground">生成所有新尺寸的空白 PNG 画布</p>
          </div>
          <div className="space-y-2">
            <div className="h-5" />
            <Button variant="outline" size="sm" className="w-full" onClick={handleCopyFileList}>
              {copied ? <Check className="h-4 w-4 mr-1" /> : <Copy className="h-4 w-4 mr-1" />}
              {copied ? '已复制' : '复制文件名清单'}
            </Button>
            <p className="text-[10px] text-muted-foreground">复制所有素材的命名清单到剪贴板</p>
          </div>
        </div>
      </Card>
    </div>
  )
}

// ========== Main Page ==========
export default function WorkflowApp() {
  const [activeTab, setActiveTab] = useState('dashboard')
  const [navOpen, setNavOpen] = useState(false)
  const [batchReady, setBatchReady] = useState(false)
  const [bannerSize, setBannerSize] = useState('')
  const [navSearch, setNavSearch] = useState('')
  const [batches, setBatches] = useState<Batch[]>([])
  const [currentBatchId, setCurrentBatchId] = useState<string>('')
  const [specsData, setSpecsData] = useState<{
    items: MaterialSpec[]
    total: number
    channels: string[]
  }>(emptySpecsData)

  useEffect(() => {
    if (typeof window === 'undefined') return

    const frame = window.requestAnimationFrame(() => {
      const initialView = getInitialViewFromBrowser()
      setActiveTab(prev => prev === initialView ? prev : initialView)
    })

    return () => window.cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    ;(async () => {
      try {
        const [batchRes, specRes] = await Promise.all([
          fetch('/api/batches'),
          fetch('/api/specs?pageSize=200'),
        ])
        const batchData = await readJsonOrNull<Batch[]>(batchRes)
        const specData = await readJsonOrNull(specRes)
        const safeBatches = Array.isArray(batchData) ? batchData : []
        setBatches(safeBatches)
        if (safeBatches.length > 0 && !currentBatchId) {
          let lastBatch = ''
          try { lastBatch = localStorage.getItem('qdsc_last_batch') || '' } catch {}
          setCurrentBatchId(safeBatches.find(b => b.id === lastBatch)?.id || safeBatches[0].id)
        }
        setSpecsData(normalizeSpecsData(specData))
      } catch (error) {
        console.error('[qdsc] failed to load initial workflow data', error)
        setBatches([])
        setSpecsData(emptySpecsData)
      } finally {
        setBatchReady(true)
      }
    })()
  }, [])

  const refreshAll = async () => {
    try {
      const [batchRes, specRes] = await Promise.all([
        fetch('/api/batches'),
        fetch('/api/specs?pageSize=200'),
      ])
      const batchData = await readJsonOrNull<Batch[]>(batchRes)
      const specData = await readJsonOrNull(specRes)
      setBatches(Array.isArray(batchData) ? batchData : [])
      setSpecsData(normalizeSpecsData(specData))
    } catch (error) {
      console.error('[qdsc] failed to refresh workflow data', error)
      setBatches([])
      setSpecsData(emptySpecsData)
    }
  }

  useEffect(() => {
    if (currentBatchId) {
      try { localStorage.setItem('qdsc_last_batch', currentBatchId) } catch {}
    }
  }, [currentBatchId])

  const handleTabChange = useCallback((view: string) => {
    setNavOpen(false)
    if (view !== 'bannerCrop') setBannerSize('')
    if (!NAV_IDS.has(view)) return
    setActiveTab(view)

    if (typeof window !== 'undefined') {
      window.localStorage.setItem('qdsc_active_view', view)
      const url = new URL(window.location.href)
      url.searchParams.set('view', view)
      url.hash = ''
      window.history.replaceState(null, '', url.toString())
      document.querySelector('main')?.scrollTo({ top: 0, behavior: 'auto' })
    }
  }, [])

  const filteredNavGroups = useMemo(() => {
    const keyword = navSearch.trim().toLowerCase()
    if (!keyword) return NAV_GROUPS

    return NAV_GROUPS
      .map(group => ({
        ...group,
        items: group.items.filter(item => {
          const haystack = `${item.id} ${item.label} ${group.label}`.toLowerCase()
          return haystack.includes(keyword)
        }),
      }))
      .filter(group => group.items.length > 0)
  }, [navSearch])

  const activeNavEntry = getActiveNavEntry(activeTab)

  const currentBatch = useMemo(
    () => batches.find(batch => batch.id === currentBatchId),
    [batches, currentBatchId]
  )

  return (
    <div className={`flex h-dvh bg-[#eef2f6] text-zinc-950 ${activeTab === 'bannerCrop' ? 'banner-shell' : ''}`}>
      {/* Sidebar */}
      {navOpen && <button aria-label="关闭导航" className="fixed inset-0 z-30 bg-slate-950/35 lg:hidden" onClick={() => setNavOpen(false)} />}
      <aside data-open={navOpen} className="flex w-[76px] shrink-0 flex-col overflow-hidden border-r border-zinc-200/90 bg-[#fbfcff] shadow-[10px_0_34px_rgba(15,23,42,0.07)] sm:w-[272px]">
        <div className="border-b border-zinc-200/90 p-3 sm:p-4">
          <div className="flex items-center justify-center gap-3 sm:justify-start">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-zinc-950 text-white shadow-md shadow-zinc-950/15 ring-1 ring-white/20">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div className="hidden min-w-0 sm:block">
              <h1 className="text-[17px] font-extrabold leading-tight text-zinc-950">素材工作台</h1>
              <p className="mt-0.5 text-xs font-semibold text-zinc-500">游戏素材流程管理</p>
            </div>
          </div>
        </div>
        <div className="hidden border-b border-zinc-200/90 p-3 sm:block">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <Input
              value={navSearch}
              onChange={event => setNavSearch(event.target.value)}
              placeholder="搜索功能..."
              className="h-9 rounded-lg border-zinc-200 bg-zinc-50/90 pl-8 pr-8 text-xs font-semibold shadow-inner shadow-zinc-950/[0.02] focus-visible:bg-white"
            />
            {navSearch && (
              <button
                type="button"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-950"
                onClick={() => setNavSearch('')}
                aria-label="清空搜索"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        <nav className="flex-1 space-y-2 overflow-y-auto p-2 sm:space-y-4 sm:p-3">
          {filteredNavGroups.length > 0 ? filteredNavGroups.map(group => (
            <div key={group.label} className="space-y-1">
              <div className="hidden px-2 pb-1 pt-1 text-[11px] font-bold text-zinc-400 sm:block">
                {group.label}
              </div>
              {group.items.map(item => (
                <button
                  key={item.id}
                  type="button"
                  aria-current={activeTab === item.id ? 'page' : undefined}
                  onClick={() => handleTabChange(item.id)}
                  title={item.label}
                  className={`group relative flex h-11 w-full items-center justify-center gap-0 rounded-lg px-0 text-sm font-semibold transition-all sm:h-auto sm:justify-start sm:gap-3 sm:px-2.5 sm:py-2.5 ${
                    activeTab === item.id
                      ? 'bg-zinc-950 text-white shadow-md shadow-zinc-950/15'
                      : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
                  }`}
                >
                  {activeTab === item.id && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-cyan-300" />}
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors ${
                    activeTab === item.id
                      ? 'bg-white/15 text-white'
                      : 'bg-zinc-100 text-zinc-500 group-hover:bg-white group-hover:text-zinc-950'
                  }`}>
                    <item.icon className="h-4 w-4" />
                  </span>
                  <span className="hidden truncate sm:inline">{item.label}</span>
                </button>
              ))}
            </div>
          )) : (
            <div className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50 px-3 py-8 text-center text-xs font-semibold text-zinc-400">
              没有匹配的功能
            </div>
          )}
        </nav>
        {/* Current batch summary */}
        {batches.length > 0 && (
          <div className="hidden border-t border-zinc-200/90 bg-zinc-50/80 p-3 sm:block">
            <div className="rounded-lg border border-zinc-200 bg-white p-2.5 shadow-sm shadow-zinc-950/[0.04]">
              <div className="flex items-center justify-between gap-2">
                <Label className="px-0 text-[11px] font-bold text-zinc-500">当前批次</Label>
                <Badge variant="outline" className="h-5 bg-zinc-50 px-1.5 text-[10px] font-bold text-zinc-500">
                  {batches.length} 个
                </Badge>
              </div>
              <div className="mt-2 flex items-start gap-2 rounded-md border border-zinc-100 bg-zinc-50 px-2 py-2">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-zinc-950 text-white">
                  <PackageOpen className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-extrabold text-zinc-950">
                    {currentBatch?.gameName || '暂无批次'}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] font-semibold text-zinc-500">
                    {currentBatch?.batchName || '请先创建批次'}
                  </div>
                </div>
              </div>
              <div className="mt-2 text-[10px] font-semibold text-zinc-400">
                批次切换已整合到顶部栏
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1 overflow-auto bg-[#eef2f6]">
        <div className="sticky top-0 z-20 flex min-h-14 items-center justify-between gap-3 border-b border-zinc-200/90 bg-[#fbfcff]/95 px-3 py-2 shadow-sm shadow-zinc-950/[0.03] backdrop-blur sm:gap-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button aria-label="打开导航" className="hidden size-9 items-center justify-center rounded-lg border bg-white in-[.banner-shell]:max-lg:flex" onClick={() => setNavOpen(true)}><Menu size={18} /></button>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-800 shadow-sm in-[.banner-shell]:max-lg:hidden">
              <activeNavEntry.item.icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-zinc-400">{activeNavEntry.group}</div>
              <div className="truncate text-[15px] font-extrabold text-zinc-950">{activeNavEntry.item.label}</div>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <div className="hidden items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-100/80 p-1 shadow-inner shadow-zinc-950/[0.03] xl:flex">
              {TOP_SHORTCUTS.map(shortcut => (
                <button
                  key={shortcut.id}
                  type="button"
                  onClick={() => handleTabChange(shortcut.id)}
                  className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-bold transition-colors ${
                    activeTab === shortcut.id
                      ? 'bg-white text-zinc-950 shadow-sm'
                      : 'text-zinc-500 hover:bg-white hover:text-zinc-950'
                  }`}
                >
                  <shortcut.icon className="h-3.5 w-3.5" />
                  {shortcut.label}
                </button>
              ))}
            </div>
            <Button
              variant="outline"
              size="sm"
              className="hidden h-9 rounded-lg border-zinc-200 bg-white text-xs shadow-sm lg:inline-flex"
              onClick={refreshAll}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              刷新
            </Button>
            {batches.length > 0 ? (
              <Select value={currentBatchId} onValueChange={id => { setBannerSize(''); setCurrentBatchId(id) }}>
                <SelectTrigger className="hidden in-[.banner-shell]:max-md:flex in-[.banner-shell]:max-md:max-w-[42vw] h-9 w-[280px] rounded-lg border-zinc-200 bg-white text-xs font-bold text-zinc-700 shadow-sm md:flex">
                  <PackageOpen className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  <SelectValue placeholder="选择批次" />
                </SelectTrigger>
                <SelectContent className="max-w-[360px]">
                  {batches.map(b => (
                    <SelectItem key={b.id} value={b.id} className="text-xs font-semibold">
                      {b.gameName} - {b.batchName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="hidden h-9 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-500 shadow-sm md:flex">
                <PackageOpen className="h-3.5 w-3.5 shrink-0" />
                暂无当前批次
              </div>
            )}
          </div>
        </div>
        {activeTab === 'dashboard' && (
          <DashboardView
            batchId={currentBatchId}
            batches={batches}
            onBatchChange={setCurrentBatchId}
            onRefresh={refreshAll}
          />
        )}
        {activeTab === 'productionBoard' && (
          <ProductionBoardView
            onBatchChange={setCurrentBatchId}
            onRefresh={refreshAll}
            onNavigateToIconCrop={() => handleTabChange('iconCrop')}
            onNavigateToBannerCrop={(size, id) => {
              setCurrentBatchId(id)
              setBannerSize(size)
              handleTabChange('bannerCrop')
            }}
          />
        )}
        {activeTab === 'sizeWorkflow' && (
          <SizeBasedWorkflowView
            batchId={currentBatchId}
            onBatchChange={setCurrentBatchId}
            onRefresh={refreshAll}
          />
        )}
        {activeTab === 'specs' && (
          <SpecsView specsData={specsData} onRefresh={refreshAll} />
        )}
        {activeTab === 'categorize' && (
          <CategorizeView />
        )}
        {activeTab === 'digest' && (
          <DigestView />
        )}
        {activeTab === 'tasks' && (
          <TasksView
            batchId={currentBatchId}
            channels={specsData.channels}
            specs={specsData.items}
            onRefresh={refreshAll}
            onBatchChange={setCurrentBatchId}
          />
        )}
        {activeTab === 'acceptance' && (
          <AcceptanceView batchId={currentBatchId} onRefresh={refreshAll} />
        )}
        {activeTab === 'assetTransit' && (
          <AssetTransitStationView />
        )}
        {activeTab === 'logs' && (
          <LogsView batchId={currentBatchId} onRefresh={refreshAll} />
        )}
        {activeTab === 'iconCrop' && (
          <IconCropView />
        )}
        {activeTab === 'bannerCrop' && (
          batchReady ? <BannerCropSuiteView batch={currentBatch} initialSize={bannerSize} onRefresh={refreshAll} /> : <div className="p-6 text-sm">正在载入批次…</div>
        )}
        {activeTab === 'aiSafeOutpaint' && (
          <AiSafeOutpaintView />
        )}
        {activeTab === 'storeScreenshot' && (
          <StoreScreenshotCropView />
        )}
        {activeTab === 'quickResize' && (
          <QuickResizeView />
        )}
        {activeTab === 'imageConvert' && (
          <ImageFormatConverterView />
        )}
      </main>
    </div>
  )
}


// ========== Dashboard View ==========
function DashboardView({ batchId, batches, onBatchChange, onRefresh }: {
  batchId: string
  batches: Batch[]
  onBatchChange: (id: string) => void
  onRefresh: () => void
}) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!batchId) return
    let cancelled = false
    ;(async () => {
      const res = await fetch(`/api/dashboard?batchId=${batchId}`)
      const d = await res.json()
      if (!cancelled) setData(d)
    })()
    return () => { cancelled = true }
  }, [batchId])

  const copyTaskList = async () => {
    if (!data) return
    const batch = await fetch(`/api/tasks?batchId=${batchId}`)
    const tasks: TaskItem[] = await batch.json()
    const text = tasks.map((t, i) =>
      `${i + 1}. [${t.status}] ${t.specChannel} - ${t.specName} (${t.specWidth}x${t.specHeight} ${t.specFormat})`
    ).join('\n')
    await navigator.clipboard.writeText(
      `📋 ${data.batch.gameName} - ${data.batch.batchName}\n总计: ${tasks.length} 项\n\n${text}`
    )
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (!batchId || batches.length === 0) {
    return (
      <div className="flex min-h-[calc(100vh-3.5rem)] items-center justify-center p-4">
        <div className="w-full max-w-xl rounded-lg border border-zinc-200/90 bg-[#fbfcff] p-6 text-center shadow-[0_16px_42px_rgba(15,23,42,0.08)]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-lg bg-zinc-950 text-white shadow-md shadow-zinc-950/15">
            <ListChecks className="h-7 w-7" />
          </div>
          <h2 className="mt-5 text-xl font-extrabold text-zinc-950">暂无批次</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm font-medium leading-relaxed text-zinc-500">
            请先在「任务生成器」中创建一个批次，创建后这里会显示任务总览、渠道进度和验收状态。
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button className="h-9 rounded-lg font-bold" onClick={() => onRefresh()}>
              <RefreshCw className="mr-1.5 h-4 w-4" />
              刷新
            </Button>
            <Button variant="outline" className="h-9 rounded-lg bg-white font-bold" onClick={() => onBatchChange(batches[0]?.id || '')} disabled={batches.length === 0}>
              选择已有批次
            </Button>
          </div>
        </div>
      </div>
    )
  }

  if (!data) return <div className="p-6"><Loader2 className="h-6 w-6 animate-spin" /></div>

  const { stats, channelGroups, recentAcceptance } = data
  const completionRate = stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0
  const inProgressCount = stats.inProgress || 0
  const unresolvedCount = stats.pending + inProgressCount + stats.error
  const nextStepText = stats.error > 0
    ? `先处理 ${stats.error} 个异常任务`
    : unresolvedCount > 0
      ? `继续推进 ${unresolvedCount} 个待处理任务`
      : '当前批次已全部完成'
  const dashboardMetrics = [
    {
      label: '总任务',
      value: stats.total,
      icon: ListChecks,
      color: 'text-zinc-900',
      iconBg: 'bg-zinc-950 text-white',
    },
    {
      label: '已完成',
      value: stats.completed,
      icon: CheckCircle2,
      color: 'text-emerald-700',
      iconBg: 'bg-emerald-100 text-emerald-700',
    },
    {
      label: '制作中',
      value: inProgressCount,
      icon: Clock,
      color: 'text-blue-700',
      iconBg: 'bg-blue-100 text-blue-700',
    },
    {
      label: '待制作',
      value: stats.pending,
      icon: Clock,
      color: 'text-amber-700',
      iconBg: 'bg-amber-100 text-amber-700',
    },
    {
      label: '异常',
      value: stats.error,
      icon: AlertTriangle,
      color: 'text-red-700',
      iconBg: 'bg-red-100 text-red-700',
    },
  ]
  const channelEntries = Object.entries(channelGroups)
    .map(([channel, g]) => ({
      channel,
      ...g,
      rate: g.total > 0 ? Math.round((g.completed / g.total) * 100) : 0,
      openCount: g.pending + g.inProgress + g.error,
    }))
    .sort((a, b) =>
      b.error - a.error ||
      a.rate - b.rate ||
      b.total - a.total ||
      a.channel.localeCompare(b.channel, 'zh-CN')
    )

  return (
    <div className="max-w-7xl space-y-4 p-3 sm:p-4">
      <div className="rounded-lg border border-zinc-200/90 bg-[#fbfcff] p-4 shadow-[0_12px_32px_rgba(15,23,42,0.06)] sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="border-zinc-200 bg-zinc-50 text-[10px] font-bold text-zinc-600">
                当前批次
              </Badge>
              <Badge
                variant="outline"
                className={`text-[10px] font-bold ${
                  stats.error > 0
                    ? 'border-red-600/35 bg-red-50 text-red-700'
                    : unresolvedCount > 0
                      ? 'border-amber-600/35 bg-amber-50 text-amber-800'
                      : 'border-emerald-600/35 bg-emerald-50 text-emerald-700'
                }`}
              >
                {stats.error > 0 ? '有异常' : unresolvedCount > 0 ? '进行中' : '已完成'}
              </Badge>
            </div>
            <h2 className="truncate text-xl font-extrabold tracking-tight text-zinc-950">
              {data.batch.gameName} - {data.batch.batchName}
            </h2>
            <p className="mt-1 text-sm font-medium text-zinc-500">批次概览、进度追踪和验收风险集中查看</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="h-9 bg-white text-xs font-bold" onClick={copyTaskList}>
              {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
              {copied ? '已复制' : '复制任务清单'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9 bg-white text-xs font-bold"
              onClick={() => { setData(null); fetch('/api/dashboard?batchId=' + batchId).then(r => r.json()).then(d => setData(d)) }}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              刷新
            </Button>
          </div>
        </div>

        <div className="mt-5 grid gap-3 xl:grid-cols-[minmax(0,1fr)_520px]">
          <div className="rounded-lg border border-zinc-200 bg-white p-3 shadow-sm">
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="font-bold text-zinc-800">总体完成率</span>
              <span className="font-mono text-lg font-bold text-zinc-950">{completionRate}%</span>
            </div>
            <Progress value={completionRate} className="h-2.5" />
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold text-zinc-500">
              <span className="rounded-md bg-zinc-100 px-2 py-1 text-zinc-700">下一步</span>
              <span>{nextStepText}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 xl:grid-cols-5">
            {dashboardMetrics.map(metric => (
              <div key={metric.label} className="rounded-lg border border-zinc-200 bg-white p-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-zinc-500">{metric.label}</span>
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${metric.iconBg}`}>
                    <metric.icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className={`mt-2 font-mono text-2xl font-extrabold tabular-nums ${metric.color}`}>
                  {metric.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Channel Progress */}
      <Card>
        <CardHeader className="px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm">渠道推进队列</CardTitle>
              <CardDescription className="mt-1 text-xs">按异常、低完成率和任务量排序，优先处理最需要推进的渠道</CardDescription>
            </div>
            <Badge variant="outline" className="bg-zinc-50 text-[10px] font-bold text-zinc-600">
              {channelEntries.length} 个渠道
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="px-4 pb-3">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
            {channelEntries.map(g => (
              <div key={g.channel} className={`rounded-lg border bg-white p-3 shadow-sm ${
                g.error > 0 ? 'border-red-200 ring-1 ring-red-100' : 'border-zinc-200'
              }`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold text-zinc-950">{g.channel}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] font-bold">
                      <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-600">总 {g.total}</span>
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">完成 {g.completed}</span>
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">待 {g.openCount}</span>
                      {g.error > 0 && (
                        <span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700">异常 {g.error}</span>
                      )}
                    </div>
                  </div>
                  <div className="font-mono text-sm font-extrabold text-zinc-900">{g.rate}%</div>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <Progress value={g.rate} className="h-1.5 flex-1" />
                  <span className="font-mono text-[11px] font-bold text-zinc-500">{g.completed}/{g.total}</span>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Recent Acceptance */}
      {recentAcceptance.length > 0 && (
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-sm">最近验收记录</CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3">
            <div className="max-h-60 overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs h-8">文件名</TableHead>
                    <TableHead className="text-xs h-8 w-20">级别</TableHead>
                    <TableHead className="text-xs h-8">结果</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentAcceptance.map(r => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs py-2 font-mono">{r.fileName}</TableCell>
                      <TableCell className="py-2">
                        <SeverityBadge severity={r.severity} />
                      </TableCell>
                      <TableCell className="text-xs py-2 text-muted-foreground">{r.message}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ========== Specs View ==========
function SpecsView({ specsData, onRefresh }: {
  specsData: { items: MaterialSpec[]; total: number; channels: string[] }
  onRefresh: () => void
}) {
  const [items, setItems] = useState<MaterialSpec[]>(specsData.items)
  const [total, setTotal] = useState(specsData.total)
  const [channels, setChannels] = useState<string[]>(specsData.channels)
  const [filterChannel, setFilterChannel] = useState('')
  const [filterPriority, setFilterPriority] = useState('')
  const [searchName, setSearchName] = useState('')
  const [page, setPage] = useState(1)
  const [showDialog, setShowDialog] = useState(false)
  const [editingSpec, setEditingSpec] = useState<MaterialSpec | null>(null)
  const [form, setForm] = useState({
    channel: '', name: '', width: '0', height: '0', format: 'PNG',
    maxSize: '500', isRequired: true, copyLimit: '', forbidden: '', remark: '', priority: '普通'
  })
  const [loading, setLoading] = useState(false)

  const reloadSpecs = async () => {
    setLoading(true)
    const params = new URLSearchParams({ page: String(page), pageSize: '100' })
    if (filterChannel) params.set('channel', filterChannel)
    if (filterPriority) params.set('priority', filterPriority)
    if (searchName) params.set('name', searchName)
    const res = await fetch(`/api/specs?${params}`)
    const data = await res.json()
    setItems(data.items)
    setTotal(data.total)
    setChannels(data.channels || channels)
    setLoading(false)
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      const params = new URLSearchParams({ page: String(page), pageSize: '100' })
      if (filterChannel) params.set('channel', filterChannel)
      if (filterPriority) params.set('priority', filterPriority)
      if (searchName) params.set('name', searchName)
      const res = await fetch(`/api/specs?${params}`)
      const data = await res.json()
      if (!cancelled) {
        setItems(data.items)
        setTotal(data.total)
        setChannels(data.channels || channels)
        setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [page, filterChannel, filterPriority, searchName])

  const openCreate = () => {
    setEditingSpec(null)
    setForm({
      channel: '', name: '', width: '0', height: '0', format: 'PNG',
      maxSize: '500', isRequired: true, copyLimit: '', forbidden: '', remark: '', priority: '普通'
    })
    setShowDialog(true)
  }

  const openEdit = (spec: MaterialSpec) => {
    setEditingSpec(spec)
    setForm({
      channel: spec.channel, name: spec.name,
      width: String(spec.width), height: String(spec.height),
      format: spec.format, maxSize: String(spec.maxSize),
      isRequired: spec.isRequired,
      copyLimit: spec.copyLimit, forbidden: spec.forbidden,
      remark: spec.remark, priority: spec.priority,
    })
    setShowDialog(true)
  }

  const handleSave = async () => {
    if (!form.channel || !form.name) return
    if (editingSpec) {
      await fetch('/api/specs', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: editingSpec.id, ...form }),
      })
    } else {
      await fetch('/api/specs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
    }
    setShowDialog(false)
    reloadSpecs()
    onRefresh()
  }

  const handleDelete = async (id: string) => {
    await fetch(`/api/specs?id=${id}`, { method: 'DELETE' })
    reloadSpecs()
    onRefresh()
  }

  const [importLoading, setImportLoading] = useState(false)

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImportLoading(true)
    const fd = new FormData()
    fd.append('file', file)
    fd.append('mode', 'realdata')
    const res = await fetch('/api/specs/import', { method: 'POST', body: fd })
    const data = await res.json()

    let msg = `导入完成!\n\n新增: ${data.created} 条\n跳过/更新: ${data.skipped || 0} 条\n错误: ${data.totalErrors || data.errors?.length || 0} 条`
    if (data.sheets) {
      msg += '\n\n各 Sheet 统计:\n'
      for (const s of data.sheets) {
        msg += `  [${s.sheet}] ${s.rows} 行 → 新增 ${s.created}, 跳过 ${s.skipped}\n`
      }
    }
    if (data.errors && data.errors.length > 0) {
      msg += '\n错误详情:\n' + data.errors.slice(0, 20).join('\n')
      if (data.errors.length > 20) msg += `\n... 等共 ${data.errors.length} 条错误`
    }
    alert(msg)

    setImportLoading(false)
    reloadSpecs()
    onRefresh()
    e.target.value = ''
  }

  const handleClear = async () => {
    if (!confirm('将清空所有数据（规格、批次、任务、验收记录），是否继续？')) return
    const token = promptAdminToken('清空所有素材规格、批次、任务和验收记录')
    if (!token) return
    const res = await fetch('/api/specs/clear', {
      method: 'DELETE',
      headers: adminHeaders(token),
    })
    if (!res.ok) {
      alert(await readResponseError(res))
      return
    }
    reloadSpecs()
    onRefresh()
  }

  const handleSeed = async () => {
    if (!confirm('将导入演示数据，是否继续？')) return
    const token = promptAdminToken('导入演示数据')
    if (!token) return
    const res = await fetch('/api/seed', {
      method: 'POST',
      headers: adminHeaders(token),
    })
    if (!res.ok) {
      alert(await readResponseError(res))
      return
    }
    reloadSpecs()
    onRefresh()
  }

  const exportTemplate = () => {
    const header = ['渠道', '素材名称', '宽', '高', '格式', '大小限制(KB)', '是否必做', '文案限制', '禁止事项', '备注', '优先级']
    const csv = [header.join(','), '抖音,图标,1024,1024,PNG,500,是,不超过15个字,禁止使用竞品logo,,高'].join('\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = '素材规格导入模板.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const updateField = (key: string, value: string | boolean) => {
    setForm(prev => ({ ...prev, [key]: value }))
  }

  return (
    <div className="p-4 space-y-3 max-w-full">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">素材规格库</h2>
          <p className="text-xs text-muted-foreground">共 {total} 条规格</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={exportTemplate}>
            <Download className="h-3.5 w-3.5 mr-1" />导入模板
          </Button>
          <Button variant="outline" size="sm" onClick={handleSeed}>
            <Database className="h-3.5 w-3.5 mr-1" />演示数据
          </Button>
          <Button variant="outline" size="sm" onClick={handleClear} className="text-red-500 hover:text-red-700">
            <Trash2 className="h-3.5 w-3.5 mr-1" />清空数据
          </Button>
          <label className="cursor-pointer">
            <Button variant="outline" size="sm" asChild disabled={importLoading}>
              <span>{importLoading ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <FileUp className="h-3.5 w-3.5 mr-1" />}{importLoading ? '导入中...' : '导入素材表'}</span>
            </Button>
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleImport} />
          </label>
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5 mr-1" />新增规格
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        <Input
          placeholder="搜索素材名称..." value={searchName}
          onChange={e => { setSearchName(e.target.value); setPage(1) }}
          className="h-8 w-48 text-sm"
        />
        <Select value={filterChannel} onValueChange={v => { setFilterChannel(v === 'all' ? '' : v); setPage(1) }}>
          <SelectTrigger className="h-8 w-32 text-sm">
            <SelectValue placeholder="渠道" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部渠道</SelectItem>
            {channels.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filterPriority} onValueChange={v => { setFilterPriority(v === 'all' ? '' : v); setPage(1) }}>
          <SelectTrigger className="h-8 w-24 text-sm">
            <SelectValue placeholder="优先级" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部</SelectItem>
            <SelectItem value="高">高</SelectItem>
            <SelectItem value="普通">普通</SelectItem>
            <SelectItem value="低">低</SelectItem>
          </SelectContent>
        </Select>
        {(filterChannel || filterPriority || searchName) && (
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => {
            setFilterChannel(''); setFilterPriority(''); setSearchName(''); setPage(1)
          }}>
            <X className="h-3 w-3 mr-1" />清除筛选
          </Button>
        )}
      </div>

      {/* Table */}
      <Card>
        <div className="max-h-[calc(100vh-280px)] overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs h-9 w-20">渠道</TableHead>
                <TableHead className="text-xs h-9 w-24">素材名称</TableHead>
                <TableHead className="text-xs h-9 w-24 text-center">尺寸</TableHead>
                <TableHead className="text-xs h-9 w-16 text-center">格式</TableHead>
                <TableHead className="text-xs h-9 w-20 text-center">大小限制</TableHead>
                <TableHead className="text-xs h-9 w-14 text-center">必做</TableHead>
                <TableHead className="text-xs h-9 w-14 text-center">优先级</TableHead>
                <TableHead className="text-xs h-9">文案限制</TableHead>
                <TableHead className="text-xs h-9">禁止事项</TableHead>
                <TableHead className="text-xs h-9">备注</TableHead>
                <TableHead className="text-xs h-9 w-20 text-center">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={11} className="text-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin mx-auto" />
                  </TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={11} className="text-center py-8 text-muted-foreground text-sm">
                    暂无数据，请添加规格或导入Excel
                  </TableCell>
                </TableRow>
              ) : (
                items.map(spec => (
                  <TableRow key={spec.id} className="text-xs">
                    <TableCell className="py-1.5 font-medium">{spec.channel}</TableCell>
                    <TableCell className="py-1.5">{spec.name}</TableCell>
                    <TableCell className="py-1.5 text-center font-mono">{spec.width}x{spec.height}</TableCell>
                    <TableCell className="py-1.5 text-center">
                      <Badge variant="secondary" className="text-[10px] px-1.5">{spec.format}</Badge>
                    </TableCell>
                    <TableCell className="py-1.5 text-center">{spec.maxSize}KB</TableCell>
                    <TableCell className="py-1.5 text-center">
                      {spec.isRequired ? <Badge className="bg-emerald-100 text-emerald-700 text-[10px] px-1.5 hover:bg-emerald-100">必做</Badge> : <span className="text-muted-foreground">选做</span>}
                    </TableCell>
                    <TableCell className="py-1.5 text-center">
                      <PriorityBadge priority={spec.priority} />
                    </TableCell>
                    <TableCell className="py-1.5 text-muted-foreground max-w-32 truncate">{spec.copyLimit || '-'}</TableCell>
                    <TableCell className="py-1.5 text-muted-foreground max-w-32 truncate">{spec.forbidden || '-'}</TableCell>
                    <TableCell className="py-1.5 text-muted-foreground max-w-32 truncate">{spec.remark || '-'}</TableCell>
                    <TableCell className="py-1.5 text-center">
                      <div className="flex justify-center gap-1">
                        <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => openEdit(spec)}>
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-red-500 hover:text-red-700" onClick={() => handleDelete(spec.id)}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Pagination */}
      {total > 100 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>共 {total} 条</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="h-7" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
              <ChevronLeft className="h-3 w-3" />
            </Button>
            <span>第 {page} 页</span>
            <Button variant="outline" size="sm" className="h-7" disabled={page * 100 >= total} onClick={() => setPage(p => p + 1)}>
              <ChevronRight className="h-3 w-3" />
            </Button>
          </div>
        </div>
      )}

      {/* Create/Edit Dialog */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base">{editingSpec ? '编辑规格' : '新增规格'}</DialogTitle>
            <DialogDescription className="text-xs">填写素材的渠道规格要求</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">渠道 *</Label>
              <Input className="h-8 text-sm" value={form.channel} onChange={e => updateField('channel', e.target.value)} placeholder="如: 抖音" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">素材名称 *</Label>
              <Input className="h-8 text-sm" value={form.name} onChange={e => updateField('name', e.target.value)} placeholder="如: 开屏" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">宽度 (px)</Label>
              <Input type="number" className="h-8 text-sm" value={form.width} onChange={e => updateField('width', e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">高度 (px)</Label>
              <Input type="number" className="h-8 text-sm" value={form.height} onChange={e => updateField('height', e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">格式</Label>
              <Select value={form.format} onValueChange={v => updateField('format', v)}>
                <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="PNG">PNG</SelectItem>
                  <SelectItem value="JPG">JPG</SelectItem>
                  <SelectItem value="GIF">GIF</SelectItem>
                  <SelectItem value="WEBP">WEBP</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">大小限制 (KB)</Label>
              <Input type="number" className="h-8 text-sm" value={form.maxSize} onChange={e => updateField('maxSize', e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">优先级</Label>
              <Select value={form.priority} onValueChange={v => updateField('priority', v)}>
                <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="高">高</SelectItem>
                  <SelectItem value="普通">普通</SelectItem>
                  <SelectItem value="低">低</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2 pt-5">
              <Switch checked={form.isRequired} onCheckedChange={v => updateField('isRequired', v)} />
              <Label className="text-xs">必做素材</Label>
            </div>
            <div className="col-span-2 space-y-1">
              <Label className="text-xs">文案限制</Label>
              <Input className="h-8 text-sm" value={form.copyLimit} onChange={e => updateField('copyLimit', e.target.value)} placeholder="如: 不超过15个字" />
            </div>
            <div className="col-span-2 space-y-1">
              <Label className="text-xs">禁止事项</Label>
              <Input className="h-8 text-sm" value={form.forbidden} onChange={e => updateField('forbidden', e.target.value)} placeholder="如: 禁止使用竞品logo" />
            </div>
            <div className="col-span-2 space-y-1">
              <Label className="text-xs">备注</Label>
              <Textarea className="text-sm min-h-16" value={form.remark} onChange={e => updateField('remark', e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setShowDialog(false)}>取消</Button>
            <Button size="sm" onClick={handleSave} disabled={!form.channel || !form.name}>
              {editingSpec ? '保存' : '创建'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ========== Tasks View ==========
const STATUS_FLOW: Record<string, string> = {
  '待制作': '制作中',
  '制作中': '已完成',
  '已完成': '待制作',
  '异常': '待制作',
}

function TasksView({ batchId, channels, specs, onRefresh, onBatchChange }: {
  batchId: string
  channels: string[]
  specs: MaterialSpec[]
  onRefresh: () => void
  onBatchChange: (id: string) => void
}) {
  const [gameName, setGameName] = useState('')
  const [batchName, setBatchName] = useState('')
  const [selectedChannels, setSelectedChannels] = useState<string[]>([])
  const [selectedTypes, setSelectedTypes] = useState<string[]>([])
  const [tasks, setTasks] = useState<TaskItem[]>([])
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<'list' | 'smart'>('list')
  const [editingRemark, setEditingRemark] = useState<string | null>(null)
  const [remarkValue, setRemarkValue] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [channelFilter, setChannelFilter] = useState<string>('all')
  const [channelSearch, setChannelSearch] = useState('')
  const [channelGroupMode, setChannelGroupMode] = useState<'flat' | 'group'>('group')
  const [channelTypes, setChannelTypes] = useState<Array<{name: string; count: number}>>([]) // 当前渠道对应的素材类型
  const [previewCount, setPreviewCount] = useState(0) // 准确的预览计数（从API获取）
  const [favoriteChannels, setFavoriteChannels] = useState<string[]>([])
  const [showFavEdit, setShowFavEdit] = useState(false)
  const [favEditValue, setFavEditValue] = useState('')
  const { toast } = useToast()

  // 加载常用渠道
  useEffect(() => {
    ;(async () => {
      try {
        const res = await fetch('/api/settings?key=favorite_channels')
        const data = await readJsonOrNull<{ value?: string | null }>(res)
        if (!data?.value) return
        try {
          const list = JSON.parse(data.value)
          if (Array.isArray(list)) {
            setFavoriteChannels(list)
            setFavEditValue(list.join(', '))
          }
        } catch {}
      } catch (error) {
        console.error('[qdsc] failed to load favorite channels', error)
      }
    })()
  }, [])

  // 保存常用渠道
  const saveFavoriteChannels = async (newList: string[]) => {
    setFavoriteChannels(newList)
    setFavEditValue(newList.join(', '))
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'favorite_channels', value: JSON.stringify(newList) }),
    })
  }

  // 匹配到的常用渠道（存在于当前规格库中的）
  const matchedFavorites = favoriteChannels.filter(fc => channels.some(ch => ch.includes(fc) || fc.includes(ch)))
  // 未匹配的常用渠道
  const unmatchedFavorites = favoriteChannels.filter(fc => !channels.some(ch => ch.includes(fc) || fc.includes(ch)))
  // 常用渠道对应的实际渠道名映射
  const favoriteToActual: Record<string, string> = {}
  for (const fc of favoriteChannels) {
    const match = channels.find(ch => ch.includes(fc) || fc.includes(ch))
    if (match) favoriteToActual[fc] = match
  }

  // 当选中渠道变化时，自动获取对应的素材类型并默认全选
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (selectedChannels.length === 0) {
        // 未选渠道时，显示所有类型
        const allTypes = [...new Set(specs.map(s => s.name))].sort()
        setChannelTypes(allTypes.map(n => ({ name: n, count: specs.filter(s => s.name === n).length })))
        setPreviewCount(specs.length)
        return
      }
      // 有选中渠道时，从API获取该渠道的素材类型
      const channelsParam = selectedChannels.join(',')
      try {
        const [typesRes, countRes] = await Promise.all([
          fetch(`/api/specs?mode=types&channels=${encodeURIComponent(channelsParam)}`),
          fetch(`/api/specs?mode=count&channels=${encodeURIComponent(channelsParam)}`),
        ])
        const typesData = await readJsonOrNull<{ types?: Array<{ name: string; count: number }> }>(typesRes)
        const countData = await readJsonOrNull<{ total?: number }>(countRes)
        if (!cancelled) {
          setChannelTypes(typesData?.types || [])
          setPreviewCount(countData?.total || 0)
          // 默认全选这些素材类型
          setSelectedTypes((typesData?.types || []).map((t: { name: string }) => t.name))
        }
      } catch (error) {
        console.error('[qdsc] failed to load channel material types', error)
        if (!cancelled) {
          setChannelTypes([])
          setPreviewCount(0)
          setSelectedTypes([])
        }
      }
    })()
    return () => { cancelled = true }
  }, [selectedChannels, specs])

  // Channel categorization
  const knownGroups: Record<string, string[]> = {
    '硬核渠道': ['九游', '华为', '荣耀', '小米', '百度', 'OPPO', 'vivo', '应用宝', '360', 'TapTap', '好游快爆', '4399', '七麦', '联想', '三星', '魅族', '酷安', '一加', 'realme', '努比亚', '中兴', '中国电信', '中国移动', '中国联通', '海尔', '海信', 'TCL', '金立', '糖果', '朵唯', '锤子', '美图', '乐视', '纽曼', '酷比', '华硕', '索尼', '飞利浦', 'HTC', '微软', ' LG', '天翼', '联想游戏中心', '魅族游戏中心', 'OPPO游戏中心', 'vivo游戏中心', '华为游戏中心', '小米游戏中心', '三星应用商店'],
    '长尾渠道': ['果盘', '虫虫', '3733', '一元', '指趣', '爱趣', '梨子手游', '天宇游', '可盘', '快照', '7723', '7724', '07073', '当乐', '豌豆荚', '安智', '木蚂蚁', '应用汇', '历趣', '十字猫', '手机乐园', '泡芙', '丫丫玩', '口袋', '同步推', 'PP助手', 'iTools', '快用', '侠客', '游戏鸟', '盒子', 'GG助手', '靠谱', '魔方', '蚕豆', '有料', '搞趣', '好丫', '6199', '33xy', '玩客', '葫芦侠', 'TT', 'V游', '哥们', '悟空', '无极', '考拉', '逗游', '虫虫助手', '八门神器', '葫芦游戏', '拇指玩', '绿洲', '好玩吧'],
    '模拟器/H5': ['MuMu模拟器', '雷电', '夜神', '蓝叠', '逍遥', '腾讯手游助手', '360游戏大厅', '4399游戏盒', '必加', 'Wi-Fi万能钥匙', '360-H5', '胡闹', '迷你', '贪吃蛇', '途游', '波克', '边锋', '竞技世界', '微端'],
    '内容平台': ['阅文', '抖音', '快手', '微信', 'B站', '小红书', '今日头条', 'UC', 'QQ浏览器', '百度浏览器', '搜狗', '360浏览器', '猎豹', 'WiFi管家', 'WiFi万能钥匙'],
    '广告平台': ['广点通', '穿山甲', '优量汇', '快手联盟', '百度联盟', 'Mintegral', 'AppLovin', 'Unity', 'ironSource', 'Vungle', 'Chartboost', 'AdMob', 'Facebook', 'Google'],
  }

  // Auto-classify channels
  const channelCategories = (() => {
    const classified: Record<string, string[]> = {}
    const classifiedSet = new Set<string>()

    // First pass: match known groups
    for (const [group, keywords] of Object.entries(knownGroups)) {
      classified[group] = []
      for (const ch of channels) {
        if (classifiedSet.has(ch)) continue
        if (keywords.some(kw => ch.includes(kw) || kw.includes(ch))) {
          classified[group].push(ch)
          classifiedSet.add(ch)
        }
      }
    }

    // Remaining channels → '其他渠道'
    const remaining = channels.filter(ch => !classifiedSet.has(ch))
    if (remaining.length > 0) {
      classified['其他渠道'] = remaining
    }

    return classified
  })()

  // Filtered channels by search
  const filteredChannelCategories = (() => {
    if (!channelSearch.trim()) return channelCategories
    const q = channelSearch.toLowerCase()
    const result: Record<string, string[]> = {}
    for (const [group, chs] of Object.entries(channelCategories)) {
      const filtered = chs.filter(ch => ch.toLowerCase().includes(q))
      if (filtered.length > 0) result[group] = filtered
    }
    return result
  })()

  const fetchTasks = useCallback(async () => {
    if (!batchId) return
    try {
      const res = await fetch(`/api/tasks?batchId=${batchId}`)
      const data = await readJsonOrNull<TaskItem[]>(res)
      setTasks(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('[qdsc] failed to load tasks', error)
      setTasks([])
    }
  }, [batchId])

  useEffect(() => {
    const timer = window.setTimeout(() => { void fetchTasks() }, 0)
    return () => window.clearTimeout(timer)
  }, [fetchTasks])

  const toggleChannel = (ch: string) => {
    setSelectedChannels(prev => prev.includes(ch) ? prev.filter(c => c !== ch) : [...prev, ch])
  }

  const toggleType = (t: string) => {
    setSelectedTypes(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t])
  }

  const handleGenerate = async () => {
    if (!gameName || !batchName) {
      toast({ title: '请填写游戏名称和批次名称', variant: 'destructive' })
      return
    }
    setLoading(true)
    try {
      const res = await fetch('/api/batches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameName, batchName,
          channels: selectedChannels.length > 0 ? selectedChannels : undefined,
          materialTypes: selectedTypes.length > 0 ? selectedTypes : undefined,
        }),
      })
      const batch = await res.json()
      if (batch.error) {
        toast({ title: '生成失败', description: batch.error, variant: 'destructive' })
        setLoading(false)
        return
      }
      // 切换到新创建的批次
      onBatchChange(batch.id)
      toast({
        title: '任务生成成功',
        description: `批次「${gameName} - ${batchName}」已创建，共 ${batch.tasks?.length || 0} 个任务`,
      })
      // 清空表单
      setGameName('')
      setBatchName('')
      setSelectedChannels([])
      setSelectedTypes([])
    } catch {
      toast({ title: '请求失败', variant: 'destructive' })
    }
    setLoading(false)
  }

  const handleExport = (mode: string) => {
    if (!batchId) return
    window.open(`/api/tasks/export?batchId=${batchId}&mode=${mode}`, '_blank')
  }

  const handleStatusChange = async (taskId: string) => {
    const task = tasks.find(t => t.id === taskId)
    if (!task) return
    const nextStatus = STATUS_FLOW[task.status] || '待制作'
    await fetch('/api/tasks', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: taskId, status: nextStatus }),
    })
    fetchTasks()
    onRefresh()
  }

  const handleBatchStatus = async (from: string, to: string) => {
    if (!batchId) return
    await fetch('/api/tasks', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ batchId, status: from, targetStatus: to }),
    })
    fetchTasks()
    onRefresh()
  }

  const handleSaveRemark = async (taskId: string) => {
    await fetch('/api/tasks', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: taskId, remark: remarkValue }),
    })
    setEditingRemark(null)
    fetchTasks()
  }

  const handleDeleteTask = async (taskId: string) => {
    await fetch(`/api/tasks?id=${taskId}`, { method: 'DELETE' })
    fetchTasks()
    onRefresh()
  }

  // 当素材类型选择变化时，重新计算准确计数
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const params = new URLSearchParams()
      if (selectedChannels.length > 0) {
        params.set('channels', selectedChannels.join(','))
      }
      if (selectedTypes.length > 0) {
        params.set('mode', 'count')
      }
      // 如果有素材类型筛选，需要精确计数
      if (selectedTypes.length > 0 && selectedTypes.length < (channelTypes.length || 999)) {
        // 按渠道+类型分别计数
        const total = channelTypes
          .filter(t => selectedTypes.includes(t.name))
          .reduce((sum, t) => sum + t.count, 0)
        if (!cancelled) setPreviewCount(total)
        return
      }
      // 没有类型筛选或全选时，用API count
      if (selectedChannels.length > 0) {
        try {
          const res = await fetch(`/api/specs?mode=count&channels=${encodeURIComponent(selectedChannels.join(','))}`)
          const data = await readJsonOrNull<{ total?: number }>(res)
          if (!cancelled) setPreviewCount(data?.total || 0)
        } catch (error) {
          console.error('[qdsc] failed to refresh task preview count', error)
          if (!cancelled) setPreviewCount(0)
        }
      } else {
        if (!cancelled) setPreviewCount(specs.length)
      }
    })()
    return () => { cancelled = true }
  }, [selectedTypes, channelTypes])

  // Smart grouping: tasks by shared size
  const smartGroups = (() => {
    const groups: Record<string, { w: number; h: number; format: string; tasks: TaskItem[]; channels: string[]; names: string[] }> = {}
    for (const t of tasks) {
      const key = `${t.specWidth}x${t.specHeight}_${t.specFormat}`
      if (!groups[key]) groups[key] = { w: t.specWidth, h: t.specHeight, format: t.specFormat, tasks: [], channels: [], names: [] }
      groups[key].tasks.push(t)
      if (!groups[key].channels.includes(t.specChannel)) groups[key].channels.push(t.specChannel)
      if (!groups[key].names.includes(t.specName)) groups[key].names.push(t.specName)
    }
    return Object.values(groups).sort((a, b) => b.tasks.length - a.tasks.length)
  })()

  const totalUnique = smartGroups.length
  const totalTasks = tasks.length
  const reusableRatio = totalTasks > 0 ? Math.round(((totalTasks - totalUnique) / totalTasks) * 100) : 0
  const taskChannels = [...new Set(tasks.map(t => t.specChannel))].sort()
  const statusCounts = {
    all: tasks.length,
    '待制作': tasks.filter(t => t.status === '待制作').length,
    '制作中': tasks.filter(t => t.status === '制作中').length,
    '已完成': tasks.filter(t => t.status === '已完成').length,
    '异常': tasks.filter(t => t.status === '异常').length,
  }
  const filteredTasks = tasks.filter(t => {
    if (statusFilter !== 'all' && t.status !== statusFilter) return false
    if (channelFilter !== 'all' && t.specChannel !== channelFilter) return false
    return true
  })

  return (
    <div className="p-4 space-y-4 max-w-6xl">
      <div>
        <h2 className="text-lg font-semibold">任务生成器</h2>
        <p className="text-xs text-muted-foreground">根据素材规格库自动生成任务清单</p>
      </div>

      {/* Generator Form */}
      <Card className="p-4 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">游戏名称 *</Label>
            <Input className="h-8 text-sm" value={gameName} onChange={e => setGameName(e.target.value)} placeholder="如: 原神" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">批次名称 *</Label>
            <Input className="h-8 text-sm" value={batchName} onChange={e => setBatchName(e.target.value)} placeholder="如: 2024年6月推广" />
          </div>
        </div>
        <Separator />
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-medium">选择渠道 (不选则全部)</Label>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">已选 {selectedChannels.length}/{channels.length}</span>
              <Button variant="ghost" size="sm" className="h-5 text-[10px] px-1.5"
                onClick={() => setChannelGroupMode(channelGroupMode === 'group' ? 'flat' : 'group')}>
                {channelGroupMode === 'group' ? '平铺' : '分类'}
              </Button>
            </div>
          </div>

          {/* Search + Batch actions */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
              <Input
                className="h-7 text-xs pl-7"
                placeholder="搜索渠道名..."
                value={channelSearch}
                onChange={e => setChannelSearch(e.target.value)}
              />
            </div>
            <Button variant="outline" size="sm" className="h-7 text-[10px] px-2 shrink-0"
              onClick={() => setSelectedChannels([...channels])}>
              全选
            </Button>
            <Button variant="outline" size="sm" className="h-7 text-[10px] px-2 shrink-0"
              onClick={() => setSelectedChannels([])}>
              清空
            </Button>
            <Button variant="outline" size="sm" className="h-7 text-[10px] px-2 shrink-0"
              onClick={() => setSelectedChannels(channels.filter(ch => !selectedChannels.includes(ch)))}>
              反选
            </Button>
          </div>

          {/* 常用渠道快捷选择 */}
          {favoriteChannels.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500" />
                  <span className="text-xs font-medium text-amber-700">常用渠道</span>
                  {matchedFavorites.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-5 text-[10px] px-1.5 ml-1 border-amber-300 text-amber-700 hover:bg-amber-50"
                      onClick={() => {
                        const actualChannels = matchedFavorites.map(fc => favoriteToActual[fc]).filter(Boolean)
                        const allAlreadySelected = actualChannels.every(ch => selectedChannels.includes(ch))
                        if (allAlreadySelected) {
                          setSelectedChannels(prev => prev.filter(c => !actualChannels.includes(c)))
                        } else {
                          setSelectedChannels(prev => [...new Set([...prev, ...actualChannels])])
                        }
                      }}
                    >
                      {matchedFavorites.every(fc => selectedChannels.includes(favoriteToActual[fc])) ? '取消常用' : '选择常用'}
                    </Button>
                  )}
                </div>
                <Button variant="ghost" size="sm" className="h-5 text-[10px] px-1.5 text-muted-foreground"
                  onClick={() => setShowFavEdit(!showFavEdit)}>
                  <Settings className="h-3 w-3 mr-0.5" />编辑
                </Button>
              </div>

              {/* 常用渠道标签 */}
              <div className="flex flex-wrap gap-1">
                {favoriteChannels.map(fc => {
                  const actualChannel = favoriteToActual[fc]
                  const isMatched = !!actualChannel
                  const isSelected = isMatched && selectedChannels.includes(actualChannel)
                  return (
                    <Badge
                      key={fc}
                      variant={isSelected ? 'default' : 'outline'}
                      className={`text-[10px] h-5 cursor-pointer ${!isMatched ? 'opacity-50 line-through' : ''}`}
                      onClick={() => {
                        if (!isMatched) return
                        toggleChannel(actualChannel)
                      }}
                    >
                      <Star className={`h-2.5 w-2.5 mr-0.5 ${isSelected ? 'fill-current' : 'text-amber-400'}`} />
                      {fc}
                    </Badge>
                  )
                })}
              </div>

              {/* 未匹配提示 */}
              {unmatchedFavorites.length > 0 && (
                <div className="text-[10px] text-muted-foreground">
                  * {unmatchedFavorites.join(', ')} 在规格库中暂无匹配
                </div>
              )}

              {/* 编辑常用渠道对话框 */}
              {showFavEdit && (
                <div className="flex items-center gap-2 p-2 bg-muted/50 rounded-md border">
                  <Input
                    className="h-7 text-xs flex-1"
                    value={favEditValue}
                    onChange={e => setFavEditValue(e.target.value)}
                    placeholder="用逗号分隔渠道名，如：荣耀, 小米, 百度"
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        const newList = favEditValue.split(/[,，]/).map(s => s.trim()).filter(Boolean)
                        saveFavoriteChannels(newList)
                        setShowFavEdit(false)
                      }
                      if (e.key === 'Escape') setShowFavEdit(false)
                    }}
                  />
                  <Button size="sm" className="h-7 text-[10px] shrink-0"
                    onClick={() => {
                      const newList = favEditValue.split(/[,，]/).map(s => s.trim()).filter(Boolean)
                      saveFavoriteChannels(newList)
                      setShowFavEdit(false)
                    }}>
                    保存
                  </Button>
                  <Button variant="ghost" size="sm" className="h-7 text-[10px] shrink-0"
                    onClick={() => setShowFavEdit(false)}>
                    取消
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Selected channels display */}
          {selectedChannels.length > 0 && (
            <div className="flex flex-wrap gap-1 p-1.5 bg-primary/5 rounded-md border border-primary/20">
              {selectedChannels.map(ch => (
                <Badge key={ch} variant="default" className="text-[10px] cursor-pointer h-5"
                  onClick={() => toggleChannel(ch)}>
                  {ch}
                  <X className="h-2.5 w-2.5 ml-0.5" />
                </Badge>
              ))}
            </div>
          )}

          {/* Channel list */}
          <div className="max-h-48 overflow-y-auto border rounded-md">
            {channelGroupMode === 'group' ? (
              // Grouped mode
              <div>
                {Object.entries(filteredChannelCategories).map(([group, chs]) => {
                  const allSelected = chs.length > 0 && chs.every(ch => selectedChannels.includes(ch))
                  const someSelected = chs.some(ch => selectedChannels.includes(ch))
                  return (
                    <div key={group}>
                      <div
                        className="flex items-center gap-2 px-2 py-1.5 bg-muted/50 border-b sticky top-0 cursor-pointer hover:bg-muted/80"
                        onClick={() => {
                          if (allSelected) {
                            setSelectedChannels(prev => prev.filter(c => !chs.includes(c)))
                          } else {
                            setSelectedChannels(prev => [...new Set([...prev, ...chs])])
                          }
                        }}
                      >
                        <Checkbox
                          checked={allSelected}
                          ref={(el) => { if (el) { const input = el as unknown as { indeterminate: boolean }; input.indeterminate = someSelected && !allSelected } }}
                          className="h-3 w-3"
                        />
                        <span className="text-xs font-medium">{group}</span>
                        <span className="text-[10px] text-muted-foreground">{chs.length}</span>
                        {someSelected && !allSelected && (
                          <span className="text-[10px] text-primary">{chs.filter(c => selectedChannels.includes(c)).length}/{chs.length}</span>
                        )}
                      </div>
                      <div className="px-2 py-1.5 flex flex-wrap gap-1">
                        {chs.map(ch => (
                          <Badge
                            key={ch}
                            variant={selectedChannels.includes(ch) ? 'default' : 'outline'}
                            className="text-[10px] cursor-pointer h-5"
                            onClick={() => toggleChannel(ch)}
                          >
                            {ch}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              // Flat mode
              <div className="p-2 flex flex-wrap gap-1">
                {(channelSearch.trim()
                  ? channels.filter(ch => ch.toLowerCase().includes(channelSearch.toLowerCase()))
                  : channels
                ).map(ch => (
                  <Badge key={ch} variant={selectedChannels.includes(ch) ? 'default' : 'outline'} className="text-[10px] cursor-pointer h-5" onClick={() => toggleChannel(ch)}>{ch}</Badge>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-medium">选择素材类型 (不选则全部)</Label>
            <span className="text-xs text-muted-foreground">已选 {selectedTypes.length}/{channelTypes.length} 种 · 共 {channelTypes.reduce((s, t) => s + t.count, 0)} 条规格</span>
          </div>
          <div className="flex items-center gap-2 mb-1">
            <Button variant="outline" size="sm" className="h-6 text-[10px] px-1.5"
              onClick={() => setSelectedTypes(channelTypes.map(t => t.name))}>
              全选
            </Button>
            <Button variant="outline" size="sm" className="h-6 text-[10px] px-1.5"
              onClick={() => setSelectedTypes([])}>
              清空
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
            {channelTypes.length === 0 ? (
              <span className="text-xs text-muted-foreground">请先选择渠道，系统将自动加载对应素材类型</span>
            ) : (
              channelTypes.map(t => (
                <Badge key={t.name} variant={selectedTypes.includes(t.name) ? 'default' : 'outline'}
                  className="cursor-pointer text-xs" onClick={() => toggleType(t.name)}>
                  {t.name}
                  <span className="ml-1 text-[9px] opacity-60">{t.count}</span>
                </Badge>
              ))
            )}
          </div>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">预计生成 {previewCount} 条任务</span>
          <Button size="sm" onClick={handleGenerate} disabled={!gameName || !batchName || loading || previewCount === 0}>
            {loading ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <ListChecks className="h-4 w-4 mr-1" />}
            生成任务
          </Button>
        </div>
      </Card>

      {/* Current Batch Tasks */}
      {batchId && tasks.length > 0 && (
        <Card>
          <CardHeader className="py-3 px-4">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-sm">当前批次任务 ({tasks.length})</CardTitle>
                <CardDescription className="text-xs">点击状态标签可流转 · 共 {totalUnique} 个独立尺寸，{reusableRatio}% 可复用</CardDescription>
              </div>
              <div className="flex gap-1.5">
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleExport('channel')}>
                  <FileDown className="h-3 w-3 mr-1" />按渠道交付
                </Button>
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleExport('completed')}>
                  <CheckCircle2 className="h-3 w-3 mr-1" />已完成
                </Button>
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleExport('all')}>
                  <FileDown className="h-3 w-3 mr-1" />全部导出
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-3">
            {/* Tab switch */}
            <div className="flex gap-2 mb-3">
              <Button variant={activeTab === 'list' ? 'default' : 'outline'} size="sm" className="h-7 text-xs" onClick={() => setActiveTab('list')}>
                <ListChecks className="h-3 w-3 mr-1" />任务清单
              </Button>
              <Button variant={activeTab === 'smart' ? 'default' : 'outline'} size="sm" className="h-7 text-xs" onClick={() => setActiveTab('smart')}>
                <Layers className="h-3 w-3 mr-1" />出图清单
                <Badge variant="secondary" className="ml-1.5 text-[10px] px-1 py-0">{reusableRatio}%可复用</Badge>
              </Button>
            </div>

            {/* === 出图清单 View === */}
            {activeTab === 'smart' && (
              <div className="max-h-[calc(100vh-460px)] overflow-auto space-y-2">
                <div className="grid grid-cols-3 gap-2 mb-3">
                  <div className="p-2 rounded-md bg-blue-50 border border-blue-100 text-center">
                    <div className="text-lg font-bold text-blue-700">{totalUnique}</div>
                    <div className="text-[10px] text-blue-600">独立尺寸</div>
                  </div>
                  <div className="p-2 rounded-md bg-emerald-50 border border-emerald-100 text-center">
                    <div className="text-lg font-bold text-emerald-700">{totalTasks - totalUnique}</div>
                    <div className="text-[10px] text-emerald-600">可复用素材</div>
                  </div>
                  <div className="p-2 rounded-md bg-amber-50 border border-amber-100 text-center">
                    <div className="text-lg font-bold text-amber-700">{reusableRatio}%</div>
                    <div className="text-[10px] text-amber-600">省工比例</div>
                  </div>
                </div>
                {smartGroups.map((g, gi) => {
                  const done = g.tasks.filter(t => t.status === '已完成').length
                  const allDone = done === g.tasks.length
                  return (
                    <Card key={gi} className={`border ${allDone ? 'border-emerald-200 bg-emerald-50/30' : ''}`}>
                      <CardHeader className="py-2 px-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className="font-mono text-sm font-bold">{g.w}x{g.h}</div>
                            <Badge variant="secondary" className="text-[10px]">{g.format}</Badge>
                            <Badge variant={allDone ? 'default' : 'outline'} className={`text-[10px] ${allDone ? 'bg-emerald-500' : ''}`}>
                              {done}/{g.tasks.length} 完成
                            </Badge>
                          </div>
                          {g.tasks.length > 1 && (
                            <Badge className="bg-violet-100 text-violet-700 text-[10px] px-1.5 hover:bg-violet-100">
                              <Layers className="h-2.5 w-2.5 mr-0.5" />复用 {g.tasks.length}
                            </Badge>
                          )}
                        </div>
                      </CardHeader>
                      <CardContent className="px-3 pb-2">
                        <div className="flex flex-wrap gap-1 mb-1.5">
                          {g.names.map(n => <Badge key={n} variant="outline" className="text-[10px]">{n}</Badge>)}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {g.channels.map(ch => <span key={ch} className="text-[10px] text-muted-foreground bg-muted/50 rounded px-1.5 py-0.5">{ch}</span>)}
                        </div>
                        <div className="mt-2 space-y-0.5">
                          {g.tasks.map(t => (
                            <div key={t.id} className="flex items-center justify-between text-[11px] py-0.5 px-1 rounded hover:bg-muted/50">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-muted-foreground">{t.specChannel}</span>
                                <span className="truncate">{t.specName}</span>
                                {t.specIsRequired && <span className="text-red-400">*</span>}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {t.remark && <span className="text-[10px] text-amber-600 bg-amber-50 rounded px-1 truncate max-w-20" title={t.remark}>{t.remark}</span>}
                                <StatusBadge status={t.status} clickable onClick={() => handleStatusChange(t.id)} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            )}

            {/* === 任务清单 View === */}
            {activeTab === 'list' && (
              <div className="max-h-[calc(100vh-460px)] overflow-auto">
                {/* Batch status actions */}
                <div className="flex flex-wrap items-center gap-1.5 mb-3">
                  <span className="text-xs text-muted-foreground mr-1">批量操作:</span>
                  <Button variant="outline" size="sm" className="h-6 text-[10px] px-2" onClick={() => handleBatchStatus('待制作', '制作中')} disabled={statusCounts['待制作'] === 0}>
                    待制作→制作中 ({statusCounts['待制作']})
                  </Button>
                  <Button variant="outline" size="sm" className="h-6 text-[10px] px-2" onClick={() => handleBatchStatus('制作中', '已完成')} disabled={statusCounts['制作中'] === 0}>
                    制作中→已完成 ({statusCounts['制作中']})
                  </Button>
                  <Button variant="outline" size="sm" className="h-6 text-[10px] px-2" onClick={() => handleBatchStatus('异常', '待制作')} disabled={statusCounts['异常'] === 0}>
                    异常→待制作 ({statusCounts['异常']})
                  </Button>
                </div>

                {/* Filter bar */}
                <div className="flex flex-wrap items-center gap-1.5 mb-2">
                  <span className="text-[10px] text-muted-foreground">筛选:</span>
                  {Object.entries(statusCounts).map(([key, count]) => (
                    <Badge key={key} variant={statusFilter === key ? 'default' : 'outline'} className="text-[10px] cursor-pointer" onClick={() => setStatusFilter(key)}>
                      {key === 'all' ? '全部' : key} ({count})
                    </Badge>
                  ))}
                  <Separator orientation="vertical" className="h-4 mx-1" />
                  <Select value={channelFilter} onValueChange={setChannelFilter}>
                    <SelectTrigger className="h-6 w-28 text-[10px]"><SelectValue placeholder="渠道" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部渠道</SelectItem>
                      {taskChannels.map(ch => <SelectItem key={ch} value={ch} className="text-xs">{ch}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs h-8 w-16">渠道</TableHead>
                      <TableHead className="text-xs h-8 w-20">素材</TableHead>
                      <TableHead className="text-xs h-8 w-24 text-center">尺寸</TableHead>
                      <TableHead className="text-xs h-8 w-14 text-center">格式</TableHead>
                      <TableHead className="text-xs h-8 w-14 text-center">必做</TableHead>
                      <TableHead className="text-xs h-8">建议文件名</TableHead>
                      <TableHead className="text-xs h-8 w-28 text-center">状态</TableHead>
                      <TableHead className="text-xs h-8 w-24">备注</TableHead>
                      <TableHead className="text-xs h-8 w-8"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredTasks.map(t => (
                      <TableRow key={t.id} className="text-xs group">
                        <TableCell className="py-1.5">{t.specChannel}</TableCell>
                        <TableCell className="py-1.5">{t.specName}</TableCell>
                        <TableCell className="py-1.5 text-center font-mono">{t.specWidth}x{t.specHeight}</TableCell>
                        <TableCell className="py-1.5 text-center">{t.specFormat}</TableCell>
                        <TableCell className="py-1.5 text-center">
                          {t.specIsRequired ? <Badge className="bg-emerald-100 text-emerald-700 text-[10px] px-1.5 hover:bg-emerald-100">必做</Badge> : '-'}
                        </TableCell>
                        <TableCell className="py-1.5 font-mono text-muted-foreground text-[11px]">{t.suggestedFileName}</TableCell>
                        <TableCell className="py-1.5 text-center">
                          <StatusBadge status={t.status} clickable onClick={() => handleStatusChange(t.id)} />
                        </TableCell>
                        <TableCell className="py-1.5">
                          {editingRemark === t.id ? (
                            <div className="flex items-center gap-1">
                              <Input className="h-6 text-[11px] w-20" value={remarkValue} onChange={e => setRemarkValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') handleSaveRemark(t.id); if (e.key === 'Escape') setEditingRemark(null) }} autoFocus placeholder="备注..." />
                              <Button variant="ghost" size="sm" className="h-5 w-5 p-0" onClick={() => handleSaveRemark(t.id)}><Check className="h-3 w-3" /></Button>
                            </div>
                          ) : (
                            <span className={`cursor-pointer hover:bg-muted rounded px-1 py-0.5 inline-block max-w-20 truncate ${t.remark ? 'text-amber-700' : 'text-muted-foreground'}`} onClick={() => { setEditingRemark(t.id); setRemarkValue(t.remark || '') }} title={t.remark || '点击添加备注'}>
                              {t.remark || '添加'}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="py-1.5">
                          <Button variant="ghost" size="sm" className="h-5 w-5 p-0 opacity-0 group-hover:opacity-100 transition-opacity text-red-400 hover:text-red-600" onClick={() => handleDeleteTask(t.id)} title="删除任务">
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ========== Acceptance View ==========
function AcceptanceView({ batchId, onRefresh }: {
  batchId: string
  onRefresh: () => void
}) {
  const [files, setFiles] = useState<File[]>([])
  const [results, setResults] = useState<AcceptanceResult[]>([])
  const [batchProgress, setBatchProgress] = useState<AcceptanceBatchProgress | null>(null)
  const [sessionSummary, setSessionSummary] = useState<AcceptanceSessionSummary | null>(null)
  const [sizeSummary, setSizeSummary] = useState<AcceptanceSizeSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [progressLoading, setProgressLoading] = useState(false)
  const [uploaded, setUploaded] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [previews, setPreviews] = useState<Record<number, string>>({})
  const [resultView, setResultView] = useState<'progress' | 'session'>('session')
  const { toast } = useToast()

  const fetchBatchProgress = useCallback(async () => {
    if (!batchId) return
    setProgressLoading(true)
    try {
      const res = await fetch(`/api/acceptance?batchId=${batchId}`)
      const data = await res.json()
      if (res.ok && data.batchProgress) {
        setBatchProgress(data.batchProgress)
      }
    } catch {
      // ignore
    } finally {
      setProgressLoading(false)
    }
  }, [batchId])

  useEffect(() => {
    const timer = window.setTimeout(() => { void fetchBatchProgress() }, 0)
    return () => window.clearTimeout(timer)
  }, [fetchBatchProgress])

  const addFiles = (fileList: FileList | File[]) => {
    const newFiles = Array.from(fileList).filter(f =>
      f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name)
    )
    if (newFiles.length === 0) {
      toast({ title: '请选择图片文件', description: '支持 PNG/JPG/GIF/WEBP 格式', variant: 'destructive' })
      return
    }
    setFiles(prev => {
      const updated = [...prev, ...newFiles]
      // Generate previews for new files
      newFiles.forEach(f => {
        const url = URL.createObjectURL(f)
        const idx = prev.length + newFiles.indexOf(f)
        setPreviews(p => ({ ...p, [idx]: url }))
      })
      return updated
    })
    setUploaded(false)
    setResults([])
    setSessionSummary(null)
    setResultView('session')
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    addFiles(e.target.files || [])
    e.target.value = ''
  }

  const removeFile = (idx: number) => {
    // Cleanup preview URL
    if (previews[idx]) {
      URL.revokeObjectURL(previews[idx])
      setPreviews(p => {
        const next = { ...p }
        delete next[idx]
        return next
      })
    }
    setFiles(prev => prev.filter((_, i) => i !== idx))
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    if (e.dataTransfer.files.length > 0) {
      addFiles(e.dataTransfer.files)
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
  }

  const parseImageMeta = (file: File): Promise<{
    fileName: string
    fileWidth: number | null
    fileHeight: number | null
    fileFormat: string | null
    fileSize: number
  }> => {
    const ext = file.name.split('.').pop()?.toUpperCase() || ''
    const fileFormat = ext === 'JPEG' ? 'JPG' : ext
    const fileSize = Math.round(file.size / 1024)

    return new Promise((resolve) => {
      const url = URL.createObjectURL(file)
      const img = new Image()
      img.onload = () => {
        URL.revokeObjectURL(url)
        resolve({
          fileName: file.name,
          fileWidth: img.naturalWidth,
          fileHeight: img.naturalHeight,
          fileFormat,
          fileSize,
        })
      }
      img.onerror = () => {
        URL.revokeObjectURL(url)
        resolve({
          fileName: file.name,
          fileWidth: null,
          fileHeight: null,
          fileFormat,
          fileSize,
        })
      }
      img.src = url
    })
  }

  const handleAccept = async () => {
    if (!batchId || files.length === 0) {
      toast({ title: '请先选择批次并上传文件', variant: 'destructive' })
      return
    }
    setLoading(true)
    try {
      const fileMetas = await Promise.all(files.map(parseImageMeta))

      const res = await fetch('/api/acceptance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchId, files: fileMetas }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || `验收失败 (${res.status})`)
      }
      if (!data.results) {
        throw new Error('服务器返回数据异常')
      }

      setResults(data.results)
      setSessionSummary(data.sessionSummary || null)
      setBatchProgress(data.batchProgress || null)
      setSizeSummary(data.sizeSummary || null)
      setUploaded(true)
      setResultView('session')
      onRefresh()
      fetchBatchProgress()

      const summary = data.sessionSummary as AcceptanceSessionSummary | undefined
      const progress = data.batchProgress as AcceptanceBatchProgress | undefined
      if (summary?.failed) {
        toast({
          title: `本次: ${summary.passed} 个新通过, ${summary.failed} 个尺寸不符`,
          description: progress ? `累计 ${progress.coveredSizes}/${progress.requiredSizes}，还需 ${progress.missingSizes} 个尺寸` : undefined,
          variant: 'destructive',
        })
      } else if (summary?.duplicate && !summary.passed) {
        toast({
          title: '本次均为已提交尺寸',
          description: progress ? `累计 ${progress.coveredSizes}/${progress.requiredSizes}，无需重复补充` : undefined,
        })
      } else {
        toast({
          title: `本次 ${summary?.passed || 0} 个新通过${summary?.duplicate ? `, ${summary.duplicate} 个重复跳过` : ''}`,
          description: progress ? `累计 ${progress.coveredSizes}/${progress.requiredSizes}，还需 ${progress.missingSizes} 个尺寸` : undefined,
        })
      }
    } catch (err) {
      toast({
        title: '验收失败',
        description: err instanceof Error ? err.message : '请稍后重试',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  const reset = () => {
    Object.values(previews).forEach(url => URL.revokeObjectURL(url))
    setFiles([])
    setResults([])
    setSessionSummary(null)
    setSizeSummary(null)
    setUploaded(false)
    setPreviews({})
    setResultView('session')
  }

  const continueSupplement = () => {
    Object.values(previews).forEach(url => URL.revokeObjectURL(url))
    setFiles([])
    setPreviews({})
    setUploaded(false)
    setResults([])
    setSessionSummary(null)
    setSizeSummary(null)
    toast({ title: '请继续上传待补充的尺寸', description: '已提交的尺寸会自动识别，无需重复上传' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const copyMissingSizes = async () => {
    const list = batchProgress?.missingList || []
    if (list.length === 0) return
    await navigator.clipboard.writeText(list.map(m => m.size).join('\n'))
    toast({ title: `已复制 ${list.length} 个待提交尺寸` })
  }

  const criticalResults = results.filter(r => r.severity === 'critical')
  const passedResults = results.filter(r => r.isNew)
  const duplicateResults = results.filter(r => r.severity === 'duplicate')
  const progressPercent = batchProgress && batchProgress.requiredSizes > 0
    ? Math.round((batchProgress.coveredSizes / batchProgress.requiredSizes) * 100)
    : 0

  if (!batchId) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center space-y-4">
          <ClipboardCheck className="h-12 w-12 text-muted-foreground mx-auto" />
          <h2 className="text-lg font-semibold">请先选择批次</h2>
          <p className="text-sm text-muted-foreground">在侧边栏选择一个批次后再进行验收</p>
        </div>
      </div>
    )
  }

  return (
    <div className="p-4 space-y-4 max-w-5xl">
      <div>
        <h2 className="text-lg font-semibold">素材验收</h2>
        <p className="text-xs text-muted-foreground">支持分批提交：已验收的尺寸会自动记录，重复上传会跳过</p>
      </div>

      {/* Batch Progress - always visible */}
      {batchProgress && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium">批次验收进度</div>
              <div className="text-xs text-muted-foreground">
                累计 {batchProgress.coveredSizes}/{batchProgress.requiredSizes} 个必做尺寸
                {batchProgress.missingSizes > 0 && ` · 还需 ${batchProgress.missingSizes} 个`}
              </div>
            </div>
            {progressLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          </div>
          <Progress value={progressPercent} className="h-2" />
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-center">
              <div className="text-lg font-bold text-emerald-600">{batchProgress.coveredSizes}</div>
              <div className="text-[10px] text-muted-foreground">已提交</div>
            </div>
            <div className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-center">
              <div className="text-lg font-bold text-amber-600">{batchProgress.missingSizes}</div>
              <div className="text-[10px] text-muted-foreground">待提交</div>
            </div>
            <div className="rounded-md border px-2.5 py-2 text-center">
              <div className="text-lg font-bold">{progressPercent}%</div>
              <div className="text-[10px] text-muted-foreground">完成度</div>
            </div>
          </div>
        </Card>
      )}

      {/* Upload Area - Drag & Drop */}
      <Card className="p-4">
        <div className="space-y-3">
          <Label className="text-xs">选择素材文件 (支持 PNG/JPG/GIF/WEBP)</Label>

          {/* Drop Zone */}
          <div
            className={`relative border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-all duration-200 ${
              isDragging
                ? 'border-primary bg-primary/5 scale-[1.01]'
                : files.length > 0
                  ? 'border-emerald-300 bg-emerald-50/50 hover:border-emerald-400'
                  : 'border-muted-foreground/25 hover:border-primary/40 hover:bg-muted/20'
            }`}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
          >
            <input
              type="file" multiple accept="image/*" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              onChange={handleFileChange}
            />
            <div className="pointer-events-none">
              {isDragging ? (
                <>
                  <div className="relative inline-block">
                    <FileImage className="h-10 w-10 mx-auto text-primary animate-bounce" />
                    <div className="absolute -bottom-1 -right-1 bg-primary text-primary-foreground rounded-full p-0.5">
                      <ArrowDown className="h-3 w-3" />
                    </div>
                  </div>
                  <div className="text-sm font-medium text-primary mt-3">松开鼠标即可添加</div>
                </>
              ) : files.length > 0 ? (
                <>
                  <div className="relative inline-block">
                    <ImagePlus className="h-10 w-10 mx-auto text-emerald-500" />
                    <div className="absolute -bottom-1 -right-1 bg-emerald-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-[10px] font-bold">
                      {files.length}
                    </div>
                  </div>
                  <div className="text-sm font-medium mt-3">已选择 {files.length} 个素材</div>
                  <div className="text-xs text-muted-foreground mt-1">继续拖入更多文件，或点击选择</div>
                </>
              ) : (
                <>
                  <Upload className="h-10 w-10 mx-auto text-muted-foreground" />
                  <div className="text-sm font-medium mt-3">拖拽素材图片到此处</div>
                  <div className="text-xs text-muted-foreground mt-1">或点击选择文件 · 支持批量多选</div>
                  <div className="flex items-center justify-center gap-3 mt-3">
                    <Badge variant="secondary" className="text-[10px] font-normal">PNG</Badge>
                    <Badge variant="secondary" className="text-[10px] font-normal">JPG</Badge>
                    <Badge variant="secondary" className="text-[10px] font-normal">GIF</Badge>
                    <Badge variant="secondary" className="text-[10px] font-normal">WEBP</Badge>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Image Previews Grid */}
          {files.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="text-xs font-medium">素材预览 ({files.length})</span>
                </div>
                <Button variant="ghost" size="sm" className="h-6 text-xs text-muted-foreground" onClick={reset}>
                  <X className="h-3 w-3 mr-1" />清除全部
                </Button>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-2 max-h-64 overflow-y-auto p-1">
                {files.map((f, i) => (
                  <div key={i} className="group relative aspect-square rounded-md border bg-muted/30 overflow-hidden hover:ring-2 hover:ring-primary/30 transition-all">
                    {previews[i] ? (
                      <img
                        src={previews[i]}
                        alt={f.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <FileImage className="h-5 w-5 text-muted-foreground" />
                      </div>
                    )}
                    {/* Overlay on hover */}
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-all flex items-end">
                      <div className="w-full p-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <div className="text-[9px] text-white truncate font-mono bg-black/60 rounded px-1 py-0.5">{f.name}</div>
                        <div className="text-[9px] text-white/70 font-mono">{(f.size / 1024).toFixed(0)}KB</div>
                      </div>
                    </div>
                    {/* Remove button */}
                    <button
                      className="absolute top-0.5 right-0.5 w-4 h-4 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600"
                      onClick={(e) => { e.stopPropagation(); removeFile(i) }}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
              </div>
              {/* Total size */}
              <div className="text-[10px] text-muted-foreground text-right">
                总大小: {(files.reduce((sum, f) => sum + f.size, 0) / 1024 / 1024).toFixed(2)} MB
              </div>
            </div>
          )}

          <Button
            size="sm" onClick={handleAccept}
            disabled={files.length === 0 || loading}
            className="w-full"
          >
            {loading ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <ClipboardCheck className="h-4 w-4 mr-1" />}
            {loading ? '正在验收中...' : `开始验收 (${files.length} 个文件)`}
          </Button>
        </div>
      </Card>

      {/* Results */}
      {(uploaded || batchProgress) && (
        <>
          <Tabs value={resultView} onValueChange={(v) => setResultView(v as typeof resultView)}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="progress" className="text-xs">
                <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                提交清单
              </TabsTrigger>
              <TabsTrigger value="session" className="text-xs" disabled={!uploaded}>
                <ClipboardCheck className="h-3.5 w-3.5 mr-1" />
                本次验收
              </TabsTrigger>
            </TabsList>

            <TabsContent value="progress" className="space-y-3 mt-3">
              {batchProgress && batchProgress.coveredList.length > 0 && (
                <Card className="border-emerald-200">
                  <CardHeader className="py-2 px-4">
                    <CardTitle className="text-sm text-emerald-700 flex items-center gap-1">
                      <CheckCircle2 className="h-4 w-4" />已提交成功 ({batchProgress.coveredList.length})
                    </CardTitle>
                    <CardDescription className="text-xs">这些尺寸已验收，无需重复上传</CardDescription>
                  </CardHeader>
                  <CardContent className="px-4 pb-3">
                    <div className="max-h-56 overflow-y-auto space-y-1">
                      {batchProgress.coveredList.map(item => (
                        <div key={item.size} className="flex items-center justify-between text-xs bg-emerald-50 rounded px-2 py-1.5 gap-2">
                          <div className="min-w-0">
                            <span className="font-mono font-medium">{item.size}</span>
                            <span className="text-muted-foreground mx-1">·</span>
                            <span>{item.specName}</span>
                            <span className="text-muted-foreground ml-1">({item.channelCount} 渠道)</span>
                          </div>
                          <span className="text-[10px] text-muted-foreground truncate max-w-40">{item.fileName || '-'}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {batchProgress && batchProgress.missingList.length > 0 && (
                <Card className="border-amber-200">
                  <CardHeader className="py-2 px-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-sm text-amber-700 flex items-center gap-1">
                          <AlertOctagon className="h-4 w-4" />还需提交 ({batchProgress.missingList.length})
                        </CardTitle>
                        <CardDescription className="text-xs">下一批请上传这些尺寸</CardDescription>
                      </div>
                      <Button variant="outline" size="sm" className="h-7 text-xs shrink-0" onClick={copyMissingSizes}>
                        <Copy className="h-3 w-3 mr-1" />复制清单
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="px-4 pb-3">
                    <div className="max-h-64 overflow-y-auto space-y-1">
                      {batchProgress.missingList.map(item => (
                        <div key={item.size} className="flex items-center justify-between text-xs bg-amber-50 rounded px-2 py-1.5 gap-2">
                          <div className="min-w-0">
                            <span className="font-mono font-medium">{item.size}</span>
                            <span className="text-muted-foreground mx-1">·</span>
                            <span>{item.specName}</span>
                            <span className="text-muted-foreground ml-1">({item.channelCount} 渠道)</span>
                          </div>
                          <span className="font-mono text-[10px] text-muted-foreground">{item.format}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {batchProgress && batchProgress.coveredList.length === 0 && batchProgress.missingList.length === 0 && (
                <Card className="p-6 text-center text-sm text-muted-foreground">暂无必做尺寸任务</Card>
              )}
            </TabsContent>

            <TabsContent value="session" className="space-y-3 mt-3">
              {sessionSummary && (
                <div className="grid grid-cols-4 gap-2">
                  <Card className="p-2.5 text-center border-emerald-200 bg-emerald-50">
                    <div className="text-lg font-bold text-emerald-600">{sessionSummary.passed}</div>
                    <div className="text-[10px] text-muted-foreground">本次新通过</div>
                  </Card>
                  <Card className="p-2.5 text-center border-slate-200 bg-slate-50">
                    <div className="text-lg font-bold text-slate-600">{sessionSummary.duplicate}</div>
                    <div className="text-[10px] text-muted-foreground">重复跳过</div>
                  </Card>
                  <Card className="p-2.5 text-center border-red-200 bg-red-50">
                    <div className="text-lg font-bold text-red-600">{sessionSummary.failed}</div>
                    <div className="text-[10px] text-muted-foreground">尺寸不符</div>
                  </Card>
                  <Card className="p-2.5 text-center">
                    <div className="text-lg font-bold">{sessionSummary.total}</div>
                    <div className="text-[10px] text-muted-foreground">本次上传</div>
                  </Card>
                </div>
              )}

              {passedResults.length > 0 && (
                <Card className="border-emerald-200">
                  <CardHeader className="py-2 px-4">
                    <CardTitle className="text-sm text-emerald-600 flex items-center gap-1">
                      <CheckCircle2 className="h-4 w-4" />本次新通过 ({passedResults.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="px-4 pb-3">
                    <div className="max-h-48 overflow-y-auto">
                      {passedResults.map((r, i) => (
                        <AcceptanceItem key={i} result={r} />
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {duplicateResults.length > 0 && (
                <Card className="border-slate-200">
                  <CardHeader className="py-2 px-4">
                    <CardTitle className="text-sm text-slate-600 flex items-center gap-1">
                      <Info className="h-4 w-4" />重复跳过 ({duplicateResults.length})
                    </CardTitle>
                    <CardDescription className="text-xs">这些尺寸此前已提交，无需重复补充</CardDescription>
                  </CardHeader>
                  <CardContent className="px-4 pb-3">
                    <div className="max-h-48 overflow-y-auto">
                      {duplicateResults.map((r, i) => (
                        <AcceptanceItem key={i} result={r} />
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {criticalResults.length > 0 && (
                <Card className="border-red-200">
                  <CardHeader className="py-2 px-4">
                    <CardTitle className="text-sm text-red-600 flex items-center gap-1">
                      <AlertOctagon className="h-4 w-4" />尺寸不符 ({criticalResults.length})
                    </CardTitle>
                    <CardDescription className="text-xs">这些文件尺寸不在本批次任务清单中</CardDescription>
                  </CardHeader>
                  <CardContent className="px-4 pb-3">
                    <div className="max-h-48 overflow-y-auto">
                      {criticalResults.map((r, i) => (
                        <AcceptanceItem key={i} result={r} />
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
            </TabsContent>
          </Tabs>

          {(batchProgress?.missingSizes || 0) > 0 || criticalResults.length > 0 ? (
            <Card className="p-4">
              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <div className="text-sm font-medium">继续补充</div>
                  <div className="text-xs text-muted-foreground">
                    {criticalResults.length > 0 && `本次 ${criticalResults.length} 个尺寸不符`}
                    {criticalResults.length > 0 && (batchProgress?.missingSizes || 0) > 0 && ' · '}
                    {(batchProgress?.missingSizes || 0) > 0 && `还需提交 ${batchProgress?.missingSizes} 个尺寸`}
                  </div>
                </div>
                <Button size="sm" className="h-8 text-xs" onClick={continueSupplement}>
                  <RefreshCw className="h-3.5 w-3.5 mr-1" />
                  继续上传下一批
                </Button>
              </div>
            </Card>
          ) : batchProgress && batchProgress.requiredSizes > 0 && (
            <Card className="p-4 border-emerald-200 bg-emerald-50">
              <div className="flex items-center gap-2 text-sm text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                全部必做尺寸已提交完成
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  )
}

// ========== Logs View ==========
function LogsView({ batchId, onRefresh }: {
  batchId: string
  onRefresh: () => void
}) {
  const [logs, setLogs] = useState<Array<{
    id: string; batchId: string | null; action: string; target: string;
    detail: string; meta: string; createdAt: string
  }>>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [actionFilter, setActionFilter] = useState<string>('all')

  const actionLabels: Record<string, { label: string; color: string; icon: string }> = {
    batch_create: { label: '创建批次', color: 'bg-blue-100 text-blue-700', icon: '📦' },
    task_create: { label: '生成任务', color: 'bg-indigo-100 text-indigo-700', icon: '📋' },
    task_status: { label: '状态变更', color: 'bg-amber-100 text-amber-700', icon: '🔄' },
    task_batch: { label: '批量操作', color: 'bg-purple-100 text-purple-700', icon: '⚡' },
    task_remark: { label: '备注修改', color: 'bg-cyan-100 text-cyan-700', icon: '💬' },
    task_delete: { label: '删除任务', color: 'bg-red-100 text-red-700', icon: '🗑️' },
    acceptance: { label: '素材验收', color: 'bg-emerald-100 text-emerald-700', icon: '✅' },
    import: { label: '规格导入', color: 'bg-orange-100 text-orange-700', icon: '📥' },
    export: { label: '数据导出', color: 'bg-slate-100 text-slate-700', icon: '📤' },
    other: { label: '其他', color: 'bg-gray-100 text-gray-700', icon: '📌' },
  }

  const fetchLogs = useCallback(async (filter?: string) => {
    setLoading(true)
    const params = new URLSearchParams({ limit: '200' })
    if (batchId && batchId !== 'undefined') params.set('batchId', batchId)
    if (filter && filter !== 'all') params.set('action', filter)
    const res = await fetch(`/api/logs?${params}`)
    const data = await res.json()
    setLogs(data.logs || [])
    setTotal(data.total || 0)
    setLoading(false)
  }, [batchId])

  useEffect(() => {
    const timer = window.setTimeout(() => { void fetchLogs() }, 0)
    return () => window.clearTimeout(timer)
  }, [fetchLogs])

  const handleFilter = (action: string) => {
    setActionFilter(action)
    fetchLogs(action)
  }

  const handleClear = async () => {
    if (!confirm('确定清空日志？')) return
    const token = promptAdminToken(batchId ? '清空当前批次操作轨迹' : '清空全部操作轨迹')
    if (!token) return
    const params = batchId ? `?batchId=${batchId}` : ''
    const res = await fetch(`/api/logs${params}`, {
      method: 'DELETE',
      headers: adminHeaders(token),
    })
    if (!res.ok) {
      alert(await readResponseError(res))
      return
    }
    fetchLogs(actionFilter)
    onRefresh()
  }

  // Group logs by date
  const groupedLogs = logs.reduce((acc, log) => {
    const date = new Date(log.createdAt).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
    if (!acc[date]) acc[date] = []
    acc[date].push(log)
    return acc
  }, {} as Record<string, typeof logs>)

  // Count by action type
  const actionCounts = logs.reduce((acc, log) => {
    acc[log.action] = (acc[log.action] || 0) + 1
    return acc
  }, {} as Record<string, number>)

  const formatTime = (dateStr: string) => {
    return new Date(dateStr).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  }

  return (
    <div className="max-w-6xl space-y-4 p-3 sm:p-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-extrabold text-zinc-950">更新日志</h2>
          <p className="mt-1 text-xs font-semibold text-zinc-500">产品更新记录 + 批次操作轨迹</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="h-8 bg-white text-xs font-bold" onClick={() => fetchLogs(actionFilter)}>
            <RefreshCw className="h-3 w-3 mr-1" />刷新
          </Button>
          <Button variant="outline" size="sm" className="h-8 bg-white text-xs font-bold text-red-600" onClick={handleClear}>
            <Trash2 className="h-3 w-3 mr-1" />清空操作轨迹
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden border-zinc-200/90 bg-[#fbfcff] shadow-[0_12px_32px_rgba(15,23,42,0.06)]">
        <CardHeader className="px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm">产品更新</CardTitle>
              <CardDescription className="mt-1 text-xs">这里记录系统功能和 UI 的更新，不会随批次操作日志清空</CardDescription>
            </div>
            <Badge variant="outline" className="border-zinc-200 bg-white text-[10px] font-bold text-zinc-600">
              {PRODUCT_CHANGELOG.length} 条
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <div className="space-y-3">
            {PRODUCT_CHANGELOG.map((entry, index) => (
              <div key={`${entry.version}-${entry.title}`} className="relative rounded-lg border border-zinc-200 bg-white p-3 shadow-sm">
                {index === 0 && (
                  <div className="absolute right-3 top-3 rounded-md bg-zinc-950 px-2 py-1 text-[10px] font-bold text-white">
                    最新
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 pr-12">
                  <Badge variant="outline" className="border-zinc-200 bg-zinc-50 text-[10px] font-bold text-zinc-600">
                    {entry.version}
                  </Badge>
                  <span className="text-xs font-bold text-zinc-400">{entry.date}</span>
                  <Badge
                    variant="outline"
                    className={`text-[10px] font-bold ${
                      entry.status === '测试中'
                        ? 'border-red-200 bg-red-50 text-red-700'
                        : entry.status === '已上线'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-blue-200 bg-blue-50 text-blue-700'
                    }`}
                  >
                    {entry.status}
                  </Badge>
                </div>
                <div className="mt-2 text-sm font-extrabold text-zinc-950">{entry.title}</div>
                <p className="mt-1 text-xs font-medium leading-relaxed text-zinc-500">{entry.summary}</p>
                <div className="mt-3 grid gap-1.5 sm:grid-cols-3">
                  {entry.items.map(item => (
                    <div key={item} className="flex gap-1.5 rounded-md bg-zinc-50 px-2 py-1.5 text-[11px] font-semibold leading-relaxed text-zinc-600">
                      <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-zinc-950">操作轨迹</h3>
          <p className="mt-1 text-xs font-semibold text-zinc-500">素材、任务、验收和导入导出记录 · 共 {total} 条</p>
        </div>
      </div>

      {/* Filter by action type */}
      <div className="flex flex-wrap gap-1.5">
        <Badge
          variant={actionFilter === 'all' ? 'default' : 'outline'}
          className="cursor-pointer text-xs"
          onClick={() => handleFilter('all')}
        >
          全部 ({total})
        </Badge>
        {Object.entries(actionLabels)
          .filter(([key]) => actionCounts[key])
          .map(([key, cfg]) => (
            <Badge
              key={key}
              variant={actionFilter === key ? 'default' : 'outline'}
              className="cursor-pointer text-xs"
              onClick={() => handleFilter(key)}
            >
              {cfg.icon} {cfg.label} ({actionCounts[key] || 0})
            </Badge>
          ))}
      </div>

      {/* Timeline */}
      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : logs.length === 0 ? (
        <Card className="p-8 text-center">
          <ScrollText className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
          <p className="text-sm font-semibold text-zinc-500">暂无操作轨迹</p>
          <p className="text-xs text-muted-foreground mt-1">任务生成、状态变更、素材验收等批次操作会显示在这里</p>
        </Card>
      ) : (
        <div className="space-y-4 max-h-[calc(100vh-280px)] overflow-auto">
          {Object.entries(groupedLogs).map(([date, dateLogs]) => (
            <div key={date}>
              <div className="flex items-center gap-2 mb-2">
                <div className="h-px bg-border flex-1" />
                <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">{date}</span>
                <div className="h-px bg-border flex-1" />
              </div>
              <div className="space-y-1.5 ml-1">
                {dateLogs.map(log => {
                  const cfg = actionLabels[log.action] || actionLabels.other
                  let metaInfo: Record<string, string | number> = {}
                  try { metaInfo = log.meta ? JSON.parse(log.meta) : {} } catch {}

                  return (
                    <div key={log.id} className="flex items-start gap-3 group hover:bg-muted/30 rounded-md px-2 py-1.5 -mx-2 transition-colors">
                      <div className="mt-1.5 shrink-0">
                        <div className="w-2 h-2 rounded-full bg-border group-hover:bg-primary/50 transition-colors" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant="outline" className={`text-[10px] px-1.5 py-0 border-0 ${cfg.color}`}>
                            {cfg.icon} {cfg.label}
                          </Badge>
                          {log.target && (
                            <span className="text-xs font-medium truncate max-w-60">{log.target}</span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{log.detail}</p>
                        {log.action === 'acceptance' && metaInfo && (
                          <div className="flex gap-3 mt-1">
                            <span className="text-[10px] text-emerald-600">通过 {metaInfo.pass}</span>
                            <span className="text-[10px] text-amber-600">警告 {metaInfo.normal}</span>
                            <span className="text-[10px] text-red-600">严重 {metaInfo.critical}</span>
                          </div>
                        )}
                        {log.action === 'task_batch' && metaInfo && (
                          <div className="mt-1">
                            <span className="text-[10px] text-purple-600">批量 {metaInfo.count} 个: {metaInfo.fromStatus} → {metaInfo.toStatus}</span>
                          </div>
                        )}
                        {log.action === 'batch_create' && metaInfo && (
                          <div className="flex gap-3 mt-1">
                            <span className="text-[10px] text-muted-foreground">任务 {metaInfo.taskCount}</span>
                            <span className="text-[10px] text-muted-foreground">渠道 {metaInfo.channelCount}</span>
                            <span className="text-[10px] text-muted-foreground">尺寸 {metaInfo.uniqueSizes}</span>
                          </div>
                        )}
                      </div>
                      <span className="text-[10px] text-muted-foreground shrink-0 font-mono">
                        {formatTime(log.createdAt)}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ========== Categorize View ==========
function CategorizeView() {
  const [data, setData] = useState<CategorizeData | null>(null)
  const [activeTab, setActiveTab] = useState<'overview' | 'types' | 'sizes' | 'priority'>('overview')
  const [expandedType, setExpandedType] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const res = await fetch('/api/specs/categorize')
      const d = await res.json()
      if (!cancelled) setData(d)
    })()
    return () => { cancelled = true }
  }, [])

  if (!data) return <div className="p-6"><Loader2 className="h-6 w-6 animate-spin" /></div>

  const { summary } = data

  return (
    <div className="p-4 space-y-4 max-w-7xl">
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Layers className="h-5 w-5" />智能归类
        </h2>
        <p className="text-xs text-muted-foreground">分析素材复用关系，帮你减少重复工作量</p>
      </div>

      {/* 工作量节省总览 */}
      <Card className="p-5 border-2 border-primary/20 bg-primary/[0.02]">
        <div className="text-center mb-4">
          <div className="text-4xl font-bold text-primary">{summary.savedPercent}%</div>
          <div className="text-sm text-muted-foreground mt-1">工作量可节省</div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { label: '素材规格总数', value: summary.totalSpecs, sub: `${summary.totalChannels}种类型` },
            { label: '实际需做素材', value: summary.uniqueAssets, sub: '去重后独立素材' },
            { label: '可复用素材', value: summary.reusableAssets, sub: '覆盖2+渠道' },
            { label: '减少重复', value: summary.savedWork, sub: '条规格可合并' },
          ].map(s => (
            <div key={s.label} className="text-center p-3 bg-card rounded-lg border">
              <div className="text-2xl font-bold">{s.value}</div>
              <div className="text-xs text-muted-foreground mt-1">{s.label}</div>
              <div className="text-[10px] text-muted-foreground/70">{s.sub}</div>
            </div>
          ))}
        </div>
      </Card>

      {/* Tab 切换 */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="overview" className="text-xs">按素材类型</TabsTrigger>
          <TabsTrigger value="sizes" className="text-xs">按共享尺寸</TabsTrigger>
          <TabsTrigger value="priority" className="text-xs">高优先必做</TabsTrigger>
          <TabsTrigger value="tip" className="text-xs">制作建议</TabsTrigger>
        </TabsList>

        {/* ========== 按素材类型归类 ========== */}
        <TabsContent value="overview" className="space-y-3 mt-3">
          <p className="text-xs text-muted-foreground">
            相同类型的素材，不同渠道只需要不同尺寸的变体。做一个「icon」可能只需要 5~6 种尺寸就能覆盖所有渠道。
          </p>
          <div className="max-h-[calc(100vh-380px)] overflow-y-auto space-y-2">
            {data.materialTypes.slice(0, 40).map(mt => (
              <Card key={mt.normalized} className="overflow-hidden">
                <button
                  className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-muted/50 transition-colors text-left"
                  onClick={() => setExpandedType(expandedType === mt.normalized ? null : mt.normalized)}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="font-medium text-sm shrink-0">{mt.name}</div>
                    <div className="flex gap-1.5 shrink-0">
                      <Badge variant="secondary" className="text-[10px] px-1.5">{mt.totalSpecs}条</Badge>
                      <Badge variant="outline" className="text-[10px] px-1.5">{mt.totalChannels}渠道</Badge>
                      <Badge className="text-[10px] px-1.5 bg-amber-100 text-amber-700 hover:bg-amber-100">{mt.uniqueSizes}种尺寸</Badge>
                    </div>
                  </div>
                  <ArrowRight className={`h-4 w-4 text-muted-foreground shrink-0 transition-transform ${expandedType === mt.normalized ? 'rotate-90' : ''}`} />
                </button>
                {expandedType === mt.normalized && (
                  <div className="border-t px-4 py-2 bg-muted/20">
                    <div className="text-[10px] text-muted-foreground mb-1.5">
                      ↓ 只需做 {mt.uniqueSizes} 个不同尺寸的变体，即可覆盖 {mt.totalSpecs} 条规格
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {mt.sizes.sort((a, b) => b.count - a.count).map((s, i) => (
                        <div key={i} className="flex items-center gap-1.5 bg-card border rounded px-2 py-1 text-[11px]">
                          <span className="font-mono text-muted-foreground">{s.w}x{s.h}</span>
                          <Badge variant="outline" className="text-[9px] px-1 py-0">{s.format}</Badge>
                          <span className="text-muted-foreground">→ {s.channels.length}渠道</span>
                          <span className="font-medium text-primary">{s.count}条</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* ========== 按共享尺寸归类 ========== */}
        <TabsContent value="sizes" className="space-y-3 mt-3">
          <p className="text-xs text-muted-foreground">
            同一尺寸可以被多种素材类型复用。做一个 512x512 的图，可以同时作为 icon、头像、小图用。
          </p>
          <div className="max-h-[calc(100vh-380px)] overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs h-8 w-28">尺寸</TableHead>
                  <TableHead className="text-xs h-8">可用的素材类型</TableHead>
                  <TableHead className="text-xs h-8 w-20 text-center">规格数</TableHead>
                  <TableHead className="text-xs h-8 w-20 text-center">渠道数</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.sharedSizes.map((s, i) => (
                  <TableRow key={i} className="text-xs">
                    <TableCell className="py-2 font-mono font-medium">{s.width}x{s.height}</TableCell>
                    <TableCell className="py-2">
                      <div className="flex flex-wrap gap-1">
                        {s.materialNames.slice(0, 8).map(n => (
                          <Badge key={n} variant="secondary" className="text-[10px] px-1.5">{n}</Badge>
                        ))}
                        {s.materialNames.length > 8 && (
                          <Badge variant="outline" className="text-[10px] px-1.5">+{s.materialNames.length - 8}</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="py-2 text-center font-medium">{s.totalSpecs}</TableCell>
                    <TableCell className="py-2 text-center">{s.channels.length}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {/* ========== 高优先级必做 ========== */}
        <TabsContent value="priority" className="space-y-3 mt-3">
          <p className="text-xs text-muted-foreground">
            必做 + 覆盖多个渠道的素材，优先安排制作。做一个就能投多个渠道，性价比最高。
          </p>
          <div className="max-h-[calc(100vh-380px)] overflow-y-auto space-y-2">
            {data.highPriority.map((item, i) => (
              <Card key={i} className="p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm">{item.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">{item.width}x{item.height}</span>
                      <Badge variant="outline" className="text-[10px] px-1.5">{item.format}</Badge>
                      <Badge className="text-[10px] px-1.5 bg-emerald-100 text-emerald-700 hover:bg-emerald-100">必做</Badge>
                    </div>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {item.channels.slice(0, 15).map(ch => (
                        <span key={ch} className="text-[10px] bg-muted px-1.5 py-0.5 rounded">{ch}</span>
                      ))}
                      {item.channels.length > 15 && (
                        <span className="text-[10px] text-muted-foreground">+{item.channels.length - 15}个渠道</span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-bold text-primary">{item.channels.length}</div>
                    <div className="text-[10px] text-muted-foreground">个渠道</div>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* ========== 制作建议 ========== */}
        <TabsContent value="tip" className="space-y-4 mt-3">
          <div className="space-y-3">
            <Card className="p-4 border-l-4 border-l-emerald-500">
              <div className="flex items-center gap-2 mb-2">
                <Zap className="h-4 w-4 text-emerald-600" />
                <span className="font-medium text-sm">核心建议：先做 icon</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                icon 是覆盖渠道最多、尺寸最标准化的素材类型。172 条 icon 规格只需要约 31 种尺寸变体。
                建议优先制作 512x512（覆盖62个渠道）和 200x200（覆盖31个渠道）这两个最通用的尺寸。
              </p>
            </Card>

            <Card className="p-4 border-l-4 border-l-amber-500">
              <div className="flex items-center gap-2 mb-2">
                <Target className="h-4 w-4 text-amber-600" />
                <span className="font-medium text-sm">五图/截图：统一为竖版</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                五图和截图类素材高度集中在 480x800 和 720x1280 两种竖版尺寸。
                建议以 720x1280 为主设计稿，等比缩放得到 480x800 版本，一次设计覆盖约 100+ 条规格。
              </p>
            </Card>

            <Card className="p-4 border-l-4 border-l-blue-500">
              <div className="flex items-center gap-2 mb-2">
                <Layers className="h-4 w-4 text-blue-600" />
                <span className="font-medium text-sm">Banner：按尺寸分组批量做</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Banner 尺寸最分散（237种），但其中 1920x1080 和 1280x720 覆盖了最多渠道。
                建议先做这两个横版通用尺寸，再针对大渠道补充特殊尺寸。
              </p>
            </Card>

            <Card className="p-4 border-l-4 border-l-purple-500">
              <div className="flex items-center gap-2 mb-2">
                <CheckCircle2 className="h-4 w-4 text-purple-600" />
                <span className="font-medium text-sm">制作流程优化</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                推荐工作流：① 在「任务生成器」选择全部渠道生成任务清单 →
                ② 在「智能归类」查看哪些可以合并做 →
                ③ 设计时按「高优先必做」排序 →
                ④ 做好一个尺寸后直接导出多个渠道的文件名版本 →
                ⑤ 用「素材验收」批量检查
              </p>
            </Card>

            <Card className="p-4">
              <div className="text-xs text-muted-foreground mb-3 font-medium">快速参考：最通用的 10 个素材尺寸</div>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                {[
                  { size: '512x512', label: 'icon', ch: '62渠道' },
                  { size: '480x800', label: '五图', ch: '69渠道' },
                  { size: '200x200', label: '小icon', ch: '38渠道' },
                  { size: '720x1280', label: '竖版图', ch: '38渠道' },
                  { size: '1920x1080', label: '横版banner', ch: '31渠道' },
                  { size: '1280x720', label: '视频封面', ch: '19渠道' },
                  { size: '1024x1024', label: '大icon', ch: '20渠道' },
                  { size: '750x420', label: '详情头图', ch: '15渠道' },
                  { size: '1080x1920', label: '竖版大图', ch: '14渠道' },
                  { size: '750x1334', label: '竖版截图', ch: '12渠道' },
                ].map(item => (
                  <div key={item.size} className="bg-muted/50 rounded-lg p-2 text-center">
                    <div className="font-mono text-sm font-medium">{item.size}</div>
                    <div className="text-[10px] text-muted-foreground">{item.label}</div>
                    <div className="text-[10px] text-primary font-medium">{item.ch}</div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ========== Helper Components ==========
function SeverityBadge({ severity }: { severity: string }) {
  const config: Record<string, { label: string; cls: string }> = {
    critical: { label: '尺寸不符', cls: 'bg-red-100 text-red-700 border-red-200' },
    duplicate: { label: '已提交', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
    normal: { label: '警告', cls: 'bg-amber-100 text-amber-700 border-amber-200' },
    ignore: { label: '新通过', cls: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
  }
  const c = config[severity] || config.ignore
  return <Badge variant="outline" className={`text-[10px] px-1.5 py-0 border ${c.cls}`}>{c.label}</Badge>
}

function StatusBadge({ status, clickable, onClick }: { status: string; clickable?: boolean; onClick?: () => void }) {
  const config: Record<string, { label: string; cls: string; icon?: string }> = {
    '待制作': { label: '待制作', cls: 'bg-slate-100 text-slate-700' },
    '制作中': { label: '制作中', cls: 'bg-blue-100 text-blue-700' },
    '已完成': { label: '已完成', cls: 'bg-emerald-100 text-emerald-700' },
    '异常': { label: '异常', cls: 'bg-red-100 text-red-700' },
  }
  const c = config[status] || config['待制作']
  if (clickable && onClick) {
    return (
      <Badge
        className={`text-[10px] px-1.5 py-0 cursor-pointer hover:opacity-80 transition-opacity ${c.cls}`}
        onClick={(e) => { e.stopPropagation(); onClick() }}
        title="点击切换状态"
      >
        {c.label}
      </Badge>
    )
  }
  return <Badge className={`text-[10px] px-1.5 py-0 ${c.cls}`}>{c.label}</Badge>
}

function PriorityBadge({ priority }: { priority: string }) {
  const config: Record<string, { cls: string }> = {
    '高': { cls: 'bg-red-100 text-red-700' },
    '普通': { cls: 'bg-slate-100 text-slate-600' },
    '低': { cls: 'bg-slate-50 text-slate-500' },
  }
  const c = config[priority] || config['普通']
  return <Badge className={`text-[10px] px-1.5 py-0 ${c.cls}`}>{priority}</Badge>
}

function AcceptanceItem({ result }: { result: AcceptanceResult }) {
  return (
    <div className="flex items-start justify-between text-xs border-b last:border-0 py-2 gap-2">
      <div className="min-w-0">
        <div className="font-mono truncate">{result.fileName}</div>
        <div className="text-muted-foreground mt-0.5">
          {result.matchedTaskCount
            ? `覆盖 ${result.matchedTaskCount} 项任务 · ${result.matchedChannels?.length || 0} 个渠道`
            : `匹配: ${result.specChannel} - ${result.specName}`}
          {result.fileWidth && result.fileHeight && ` · ${result.fileWidth}x${result.fileHeight}`}
          {result.fileFormat && ` ${result.fileFormat}`}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <SeverityBadge severity={result.severity} />
        <div className="text-[10px] text-muted-foreground mt-1 max-w-60">{result.message}</div>
      </div>
    </div>
  )
}
