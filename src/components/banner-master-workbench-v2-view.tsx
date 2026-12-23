'use client'

import { useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Copy,
  Download,
  FileArchive,
  FolderOpen,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import JSZip from 'jszip'
import { saveAs } from 'file-saver'
import { MASTER_GROUPS } from '@/lib/banner-master-groups'
import {
  drawBannerCrop,
  findBestMasterGroup,
  formatBytes,
  readBannerSource,
  type BannerSource,
  type BannerCropSettings,
} from '@/lib/banner-crop-engine'
import { cropRect, normalizeSearch } from '@/lib/banner-geometry'
import {
  emptyProject,
  planTarget,
  outputPath,
  standardTargets,
  targetFromTask,
  type BannerBatch,
  type Edit,
  type Plan,
} from '@/lib/banner-project'
import { categorizeAssetSize } from '@/lib/crop-utils'
import { useBannerDraft } from '@/hooks/use-banner-draft'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { RegionCheck } from './banner-region-check'
import { BannerAI, buildBannerMasterPrompt } from './banner-ai'
import { BannerPreview, ProductImage } from './banner-preview'

const panel = 'min-w-0 rounded-xl border border-slate-200 bg-white shadow-xs'
const field =
  'h-9 min-w-0 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800 focus:border-indigo-500'
const primary = 'bg-indigo-600 text-white hover:bg-indigo-700'
const display = (key: string) => key.replace('x', '×')
const percent = (loss: number) => (loss * 100).toFixed(1) + '%'
const pageSize = 24
const filters = ['全部', '待补母版', '待生成', '需复核', '已生成', '特殊尺寸'] as const
type Filter = (typeof filters)[number]

function statusOf(p: Plan) {
  if (p.error) return p.error
  if (!p.source) return '待补母版'
  if (p.reviewed) return '已复核'
  if (p.clipped.length) return '可能切到主体'
  if (p.risk) return p.settings.cropMode === 'cover' && p.loss > 0.08 ? '高风险' : '需复核'
  return p.blob ? '已生成' : '待生成'
}

function matches(p: Plan, filter: Filter) {
  switch (filter) {
    case '待补母版':
      return !p.source
    case '待生成':
      return p.source && !p.blob
    case '需复核':
      return p.risk
    case '已生成':
      return !!p.blob
    case '特殊尺寸':
      return p.width / p.height >= 4 || p.width / p.height <= 0.45
    default:
      return true
  }
}

function UploadArt() {
  return (
    <svg viewBox="0 0 192 116" fill="none" className="mb-3 w-40 max-w-full" aria-hidden="true">
      <rect x="45" y="18" width="110" height="77" rx="9" fill="#c7d2fe" transform="rotate(11 100 56)" />
      <rect x="31" y="15" width="115" height="80" rx="9" fill="white" stroke="#a5b4fc" transform="rotate(-9 88 55)" />
      <rect x="39" y="20" width="114" height="78" rx="8" fill="#e0e7ff" stroke="white" strokeWidth="5" />
      <circle cx="119" cy="43" r="11" fill="#fbbf77" />
      <path d="M39 76 71 44 94 66 110 55 153 81V91Q153 98 146 98H46Q39 98 39 91Z" fill="#a5b4fc" />
      <path d="M39 85 64 70 88 82 122 62 153 78V91Q153 98 146 98H46Q39 98 39 91Z" fill="#6366f1" />
      <path
        d="M49 45V31H63 M129 31H143V45 M49 74V88H63 M129 88H143V74"
        stroke="white"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="151" cy="87" r="20" fill="#4f46e5" stroke="white" strokeWidth="4" />
      <path d="M151 79V95M143 87H159" stroke="white" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

export default function BannerMasterWorkbenchView({
  batch,
  initialSize,
  onRefresh,
}: {
  batch?: BannerBatch
  initialSize?: string
  onRefresh: () => void
}) {
  const { toast } = useToast()
  const { project, status, commit, undo, live, trackUrl } = useBannerDraft(batch?.id || 'local')
  const { sources, settings, products, edits, channels } = project
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState(initialSize || '')
  const [filter, setFilter] = useState<Filter>('全部')
  const [selected, setSelected] = useState(initialSize || '')
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState('')
  const [dragging, setDragging] = useState(false)
  const [failures, setFailures] = useState<Record<string, string>>({})
  const [dialog, setDialog] = useState<'channels' | 'sync' | 'clear' | 'remove' | 'optimize' | 'undo'>()
  const [conflict, setConflict] = useState<{ incoming: BannerSource[]; previous: BannerSource }[]>()
  const [checked, setChecked] = useState<string[]>([])
  const [detail, setDetail] = useState<Plan>()
  const tasks = useMemo(
    () => (batch?.tasks || []).filter((t) => categorizeAssetSize(t.specName, t.specWidth, t.specHeight) === '横幅'),
    [batch]
  )
  const available = useMemo(() => Array.from(new Set(tasks.map((t) => t.specChannel))).sort(), [tasks])
  const channelMode = channels.length > 0
  const byGroup = useMemo(() => new Map(sources.map((s) => [findBestMasterGroup(s).id, s])), [sources])
  const plans = useMemo(() => {
    const targets = channelMode ? tasks.filter((t) => channels.includes(t.specChannel)).map(targetFromTask) : standardTargets
    return targets.map((t) => planTarget(t, project, byGroup.get(t.group.id)))
  }, [project, byGroup, tasks, channels, channelMode])
  const ready = plans.filter((p) => p.blob)
  const pending = plans.filter((p) => p.source && !p.blob && !p.error)
  const missing = plans.filter((p) => !p.source)
  const review = plans.filter((p) => p.risk)
  const candidates = plans.filter((p) => p.candidate)
  const eligible = ready.filter((p) => p.task && p.task.status !== '已完成' && !p.risk)
  const groups = MASTER_GROUPS.map((group) => ({
    group,
    items: plans.filter((p) => p.group === group),
    source: byGroup.get(group.id),
  }))
    .filter((g) => g.items.length > 0)
    .sort((a, b) => b.items.length - a.items.length)
  const needed = groups.filter((g) => !g.source && g.items.some((p) => !p.source)).map((g) => g.group)
  const keyword = normalizeSearch(query)
  const filtered = plans.filter(
    (p) =>
      matches(p, filter) &&
      (!keyword ||
        [
          p.key,
          p.group.master,
          p.group.code,
          p.group.label,
          p.group.ratioLabel,
          p.group.usage,
          p.source?.name,
          p.task?.specChannel,
          p.task?.specName,
        ].some((v) => v && normalizeSearch(v).includes(keyword)))
  )
  const visible = groups
    .map((g) => ({ ...g, matches: filtered.filter((p) => p.group === g.group) }))
    .filter((g) => g.matches.length)
  const current =
    filtered.find((p) => p.id === selected) ?? filtered.find((p) => p.key === keyword) ?? visible[0]?.matches[0]
  const activeGroup = visible.find((g) => g.group === current?.group)
  const lastPage = Math.max(0, Math.ceil(filtered.length / pageSize) - 1)
  const currentPage = Math.min(page, lastPage)
  const locked = !!busy || status === '载入中'
  const unit = channelMode ? '项' : '张'
  const errorCount = plans.filter((p) => p.error || failures[p.id]).length

  function select(id: string) {
    setSelected(id)
    setPage(
      Math.floor(
        Math.max(
          0,
          filtered.findIndex((p) => p.id === id)
        ) / pageSize
      )
    )
  }
  function resetView(nextFilter: Filter = '全部', text = '') {
    setFilter(nextFilter)
    setQuery(text)
    setSelected('')
    setPage(0)
  }
  function focusItem(item: Plan) {
    resetView()
    setSelected(item.id)
    setPage(Math.floor(plans.indexOf(item) / pageSize))
  }
  function changeSettings(patch: Partial<BannerCropSettings>) {
    setFailures({})
    commit({ ...project, settings: { ...settings, ...patch } })
  }
  function changeEdit(item: Plan, patch: Edit) {
    if (filter === '已生成' && ('sourceId' in patch || 'position' in patch)) focusItem(item)
    setFailures({})
    commit({ ...project, edits: { ...edits, [item.id]: { ...edits[item.id], ...patch } } })
  }
  function acceptSources(next: BannerSource[], focus?: BannerSource) {
    const removed = sources.filter((s) => !next.includes(s))
    const stale = new Set(removed.map((s) => s.id))
    const retained = Object.fromEntries(Object.entries(products).filter(([, v]) => !stale.has(v.sourceId)))
    const replacedGroups = new Set(removed.map((s) => findBestMasterGroup(s).id))
    const nextEdits = Object.fromEntries(
      Object.entries(edits).filter(([id, v]) => {
        if (v.sourceId) return !stale.has(v.sourceId)
        const task = tasks.find((t) => t.id === id)
        const target = task ? targetFromTask(task) : standardTargets.find((t) => t.id === id)
        return !target || !replacedGroups.has(target.group.id)
      })
    )
    const regions = Object.fromEntries(Object.entries(project.regions || {}).filter(([id]) => !stale.has(id)))
    commit({ ...project, sources: next, products: retained, edits: nextEdits, regions }, 'checkpoint')
    setFailures({})
    const target = focus && plans.find((p) => p.group === findBestMasterGroup(focus) && p.key === keyword)
    const first = target || (focus && plans.find((p) => p.group === findBestMasterGroup(focus)))
    if (first) focusItem(first)
    else if (focus) toast({ title: '母版已保留，本次渠道没有对应目标', description: '可切换到全部尺寸查看。' })
  }

  async function addSources(files: File[]) {
    if (locked || !files.length || !live.current) return
    const next = [...sources]
    const collisions = new Map<string, { incoming: BannerSource[]; previous: BannerSource }>()
    const errors: string[] = []
    let first: BannerSource | undefined
    for (const [i, file] of files.entries()) {
      setBusy(`读取 ${i + 1}/${files.length}`)
      try {
        const source = await readBannerSource(file)
        if (!live.current) {
          URL.revokeObjectURL(source.previewUrl)
          break
        }
        const id = findBestMasterGroup(source).id
        const previous = next.find((s) => findBestMasterGroup(s).id === id)
        if (previous) {
          const entry = collisions.get(id) ?? { previous, incoming: [] }
          entry.incoming.push(source)
          collisions.set(id, entry)
        } else {
          first ??= source
          next.push(source)
        }
      } catch {
        errors.push(file.name)
      }
    }
    setBusy('')
    if (!live.current) {
      next.filter((s) => !sources.includes(s)).forEach((s) => URL.revokeObjectURL(s.previewUrl))
      for (const c of collisions.values()) c.incoming.forEach((s) => URL.revokeObjectURL(s.previewUrl))
      return
    }
    if (first) acceptSources(next, first)
    if (collisions.size) {
      for (const c of collisions.values()) c.incoming.forEach((s) => trackUrl(s.previewUrl))
      setConflict([...collisions.values()])
    }
    if (errors.length)
      toast({ title: `${errors.length} 个文件无法读取`, description: errors.slice(0, 3).join('、'), variant: 'destructive' })
  }

  function resolveConflicts(replace: boolean) {
    if (!conflict) return
    const next = [...sources]
    for (const { previous, incoming } of conflict) {
      const chosen = replace ? incoming.at(-1) : undefined
      if (chosen) next[next.indexOf(previous)] = chosen
      incoming.filter((s) => s !== chosen).forEach((s) => URL.revokeObjectURL(s.previewUrl))
    }
    if (replace) acceptSources(next, conflict[0].incoming.at(-1))
    setConflict(undefined)
  }

  async function generate(list: Plan[], download = false) {
    if (locked) return
    const next = { ...products }
    const errors = { ...failures }
    try {
      for (const [index, p] of list.entries()) {
        if (!live.current) return
        setBusy(`生成中 ${index + 1}/${list.length}`)
        if (!p.source || p.error) continue
        try {
          const blob = await drawBannerCrop(p.source, { ...p, label: p.key }, p.settings)
          next[p.id] = { blob, signature: p.signature, sourceId: p.source.id }
          delete errors[p.id]
        } catch (e) {
          errors[p.id] = e instanceof Error ? e.message : '生成失败'
        }
      }
      if (!live.current) return
      if (list.length) commit({ ...project, products: next })
      setFailures(errors)
      const completed = plans.map((p) => ({
        ...p,
        blob: next[p.id]?.signature === p.signature ? next[p.id].blob : undefined,
      }))
      const count = completed.filter((p) => p.blob).length
      const failed = list.filter((p) => errors[p.id])
      if (download && count) {
        setBusy('正在打包…')
        const zip = new JSZip()
        const paths = new Set<string>()
        const manifest = completed.map((p) => {
          const path = p.blob ? outputPath(p, paths) : ''
          if (p.blob) zip.file(path, p.blob)
          return {
            渠道: p.task?.specChannel,
            任务: p.task?.specName,
            尺寸: p.key,
            文件: path,
            来源: p.source?.name,
            字节数: p.blob?.size,
            限制KB: p.settings.maxKB || undefined,
            状态: p.blob ? (p.risk ? '待复核' : '已生成') : p.error || errors[p.id] || (p.source ? '待生成' : '待补母版'),
          }
        })
        if (channelMode || count < plans.length) zip.file('交付清单.json', JSON.stringify(manifest, null, 2))
        const file = await zip.generateAsync({ type: 'blob' })
        if (live.current) saveAs(file, `banner_${channelMode ? 'channels' : 'master'}_${count}of${plans.length}.zip`)
      }
      toast({
        title: `${download && count ? '已导出' : '已生成'} ${count}/${plans.length} ${unit}`,
        description: failed.length
          ? `${failed.length} 项失败 · ${failed[0].key} ${errors[failed[0].id]}`
          : `仍缺 ${plans.length - count} ${unit} · ${review.length} 项需复核`,
        variant: failed.length ? 'destructive' : 'default',
      })
    } catch (e) {
      toast({ title: '打包失败，可重新下载', description: String(e), variant: 'destructive' })
    } finally {
      setBusy('')
    }
  }

  async function submit() {
    if (!batch || !eligible.length) return
    setDialog(undefined)
    setBusy('正在提交…')
    try {
      const paths = new Set<string>()
      const names = new Map(ready.map((p) => [p.id, outputPath(p, paths)]))
      const response = await fetch('/api/acceptance/banner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId: batch.id,
          files: eligible.map((p) => ({
            taskId: p.id,
            fileName: names.get(p.id),
            width: p.width,
            height: p.height,
            format: p.settings.outputFormat,
            bytes: p.blob!.size,
          })),
        }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || '提交失败')
      toast({ title: `已同步 ${result.count} 项至生产看板和素材验收` })
      onRefresh()
    } catch (e) {
      toast({ title: '验收未完成', description: String(e), variant: 'destructive' })
    } finally {
      setBusy('')
    }
  }

  const chooseFiles = () => inputRef.current?.click()
  const downloadText =
    ready.length === plans.length && ready.length ? '下载完整 ZIP' : `下载 ${ready.length}/${plans.length} ${unit} · 部分包`
  const picker = (
    <input
      ref={inputRef}
      type="file"
      hidden
      multiple
      accept="image/*"
      onChange={(e) => {
        void addSources(Array.from(e.target.files || []))
        e.target.value = ''
      }}
    />
  )
  return (
    <div
      className="mx-auto max-w-[1780px] space-y-4 p-3 text-sm text-slate-900 sm:p-5"
      onDragOver={(e) => {
        e.preventDefault()
        if (!locked && !conflict && !dialog) setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (!conflict && !dialog) void addSources(Array.from(e.dataTransfer.files))
      }}
    >
      {picker}
      {dragging && (
        <div className="pointer-events-none fixed inset-4 z-50 grid place-items-center rounded-xl border-2 border-dashed border-indigo-500 bg-indigo-50/95 text-xl font-bold text-indigo-700">
          松开以导入母版
        </div>
      )}
      <fieldset disabled={locked} inert={locked} className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold">Banner 母版工作台</h1>
            <p role="status" className={cn('mt-1 text-xs text-slate-500', /失败|无法/.test(status) && 'text-red-600')}>
              {busy || status} · {batch ? '按批次保存' : '独立草稿'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {undo && (
              <Button size="sm" variant="ghost" onClick={() => setDialog('undo')}>
                <Undo2 />
                撤销
              </Button>
            )}
            {!!sources.length && (
              <Button size="sm" variant="ghost" aria-label="清空本次" title="清空本次" onClick={() => setDialog('clear')}>
                <Trash2 />
              </Button>
            )}
            <BannerAI sources={sources} missingGroupsSorted={needed} addSources={addSources} />
            <Button size="sm" className={primary} onClick={chooseFiles}>
              <Plus />
              上传母版
            </Button>
          </div>
        </div>

        <div className={cn(panel, 'grid grid-cols-2 divide-x divide-slate-100 px-1 py-2 sm:grid-cols-4')}>
          {(
            [
              ['已上传母版', sources.length, MASTER_GROUPS.length, '全部', 'bg-indigo-500'],
              ['已覆盖目标', plans.length - missing.length, plans.length, '待补母版', 'bg-cyan-500'],
              ['已生成', ready.length, plans.length, '已生成', 'bg-emerald-500'],
              ['需复核', review.length, plans.length, '需复核', 'bg-amber-500'],
            ] as const
          ).map(([label, n, total, value, color]) => (
            <button
              key={label}
              className="rounded-lg px-3 py-2 text-left hover:bg-slate-50 sm:px-5"
              onClick={() => resetView(value)}
              title={value === '待补母版' ? '查看未覆盖目标' : '筛选' + value}
            >
              <div className="flex items-baseline justify-between gap-1 text-xs text-slate-500">
                {label}
                <span className="tabular-nums">
                  <strong className="text-base text-slate-900 sm:text-lg">{n}</strong> / {total}
                </span>
              </div>
              <div className="mt-1.5 h-1 rounded-full bg-slate-100">
                <div className={cn('h-full rounded-full', color)} style={{ width: (total ? (n / total) * 100 : 0) + '%' }} />
              </div>
            </button>
          ))}
        </div>

        <div className="grid min-w-0 items-start gap-4 min-[1120px]:grid-cols-[224px_minmax(0,1fr)_230px] min-[1420px]:grid-cols-[264px_minmax(0,1fr)_264px]">
          <aside className={cn(panel, 'order-3 min-[1120px]:order-1')}>
            <div className="space-y-3 p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-bold">
                  <Layers size={16} />
                  母版任务
                </h2>
                <span className="text-xs text-slate-500">{visible.length} 组</span>
              </div>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 size-4 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => resetView('全部', e.target.value)}
                  className={cn(field, 'pl-8 pr-7')}
                  placeholder="搜索尺寸、母版、渠道"
                  aria-label="搜索尺寸、母版、渠道"
                />
                {query && (
                  <button className="absolute right-2 top-2.5" aria-label="清空搜索" onClick={() => resetView()}>
                    <X size={15} />
                  </button>
                )}
              </div>
              <select
                className={field}
                aria-label="筛选任务"
                value={filter}
                onChange={(e) => resetView(e.target.value as Filter, query)}
              >
                {filters.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </div>
            <div className="max-h-[320px] overflow-y-auto border-t border-slate-100 p-2 min-[1120px]:max-h-[450px]">
              {visible.map(({ group, matches: items, source }) => {
                const active = group.id === current?.group.id
                return (
                  <button
                    key={group.id}
                    aria-pressed={active}
                    onClick={() => select((items.find((i) => i.key === keyword) || items[0]).id)}
                    className={cn(
                      'mb-1 flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2 py-2 text-left hover:bg-slate-50',
                      active && 'border-indigo-200 bg-indigo-50 hover:bg-indigo-50'
                    )}
                  >
                    <span
                      className={cn(
                        'grid size-9 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-500',
                        active && 'bg-white text-indigo-600'
                      )}
                    >
                      {source ? (
                        <img alt="" className="size-9 rounded-md object-contain" src={source.previewUrl} />
                      ) : (
                        <span
                          style={{
                            aspectRatio: group.master.replace('x', '/'),
                            width: Math.min(
                              24,
                              (24 * Number(group.master.split('x')[0])) / Number(group.master.split('x')[1])
                            ),
                            maxHeight: 24,
                          }}
                          className="rounded-xs border-[1.5px] border-current"
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block font-semibold tabular-nums', active && 'text-indigo-700')}>
                        {display(group.master)}
                      </span>
                      <span className="block truncate text-[11px] text-slate-500">
                        {group.label.replace(/^.*?\d+×\d+\s*/, '').replace(/母版$/, '') || group.ratioLabel}
                      </span>
                    </span>
                    <span className={cn('text-xs tabular-nums text-slate-500', source && 'text-emerald-700')}>
                      {items.filter((p) => p.blob).length}/{items.length}
                    </span>
                  </button>
                )
              })}
              {!visible.length && (
                <button className="p-2 text-xs text-indigo-600" onClick={() => resetView()}>
                  无匹配，查看全部任务
                </button>
              )}
            </div>
          </aside>

          <section className={cn(panel, 'order-1 p-4 min-[1120px]:order-2')}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-bold">
                <ImagePlus size={17} />
                {current?.source ? '裁剪预览' : '导入母版'}
              </h2>
              {current && (
                <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">
                  {current.group.ratioLabel}
                </span>
              )}
            </div>
            {!current ? (
              <div className="grid min-h-52 place-content-center gap-3 text-center">
                <p>{channelMode && !plans.length ? '所选渠道已无可用任务' : '当前筛选没有匹配的目标'}</p>
                <Button variant="outline" onClick={() => resetView()}>
                  清除筛选
                </Button>
              </div>
            ) : (
              <>
                {current.source ? (
                  <>
                    <div className="mb-3 flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs text-slate-500" title={current.source.name}>
                          {current.source.name} · {current.source.width}×{current.source.height}
                        </div>
                        <div className="mt-1 text-base font-bold">
                          {display(current.key)}{' '}
                          <span className="text-xs font-normal text-slate-600">
                            {current.task?.specChannel} {current.task?.specName}
                          </span>
                        </div>
                      </div>
                      <Button variant="outline" size="sm" onClick={chooseFiles}>
                        换图
                      </Button>
                      <Button variant="ghost" size="icon" aria-label="移除母版" onClick={() => setDialog('remove')}>
                        <Trash2 size={15} />
                      </Button>
                    </div>
                    <BannerPreview
                      key={current.id + current.source.id}
                      item={current}
                      onPosition={(position) => changeEdit(current, { position, reviewed: undefined })}
                    />
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={cn(
                          'rounded px-2 py-1',
                          current.risk ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'
                        )}
                      >
                        {settings.cropMode === 'cover' ? '裁切' : '留边'} {percent(current.loss)}
                        {current.scale > 1.000001 && ' · 放大 ' + current.scale.toFixed(2) + ' 倍'}
                      </span>
                      {current.task && (
                        <span>
                          {current.settings.outputFormat.toUpperCase()}{' '}
                          {current.settings.maxKB ? '≤ ' + current.settings.maxKB + ' KB' : ''}
                        </span>
                      )}
                      {edits[current.id]?.position && (
                        <button
                          className="text-indigo-700"
                          onClick={() => changeEdit(current, { position: undefined, reviewed: undefined })}
                        >
                          重置焦点
                        </button>
                      )}
                      <button
                        className="ml-auto flex items-center gap-1 text-indigo-700"
                        onClick={() => changeEdit(current, { reviewed: current.reviewed ? undefined : current.reviewKey })}
                      >
                        <ShieldCheck size={14} />
                        {current.reviewed ? '撤销复核' : '确认构图'}
                      </button>
                    </div>
                    {current.regions && (
                      <p className={cn('mt-2 text-xs text-slate-500', current.clipped.length && 'text-amber-800')}>
                        {current.clipped.length
                          ? '可能裁到' + [...new Set(current.clipped.map((r) => r.label))].join('、') + '，请检查裁框。'
                          : current.regions.length
                            ? '已检测 ' + current.regions.length + ' 处区域，请核对构图。'
                            : '未检测到主体，请人工复核。'}
                      </p>
                    )}
                    {current.candidate && (
                      <button
                        className="mt-2 w-full rounded-lg bg-indigo-50 p-2 text-left text-xs text-indigo-700"
                        onClick={() =>
                          changeEdit(current, { sourceId: current.candidate!.id, position: undefined, reviewed: undefined })
                        }
                      >
                        试用 {current.candidate.width}×{current.candidate.height} 母版，预计裁切降至{' '}
                        {percent(cropRect(current.candidate, current, current.settings.position).loss)} →
                      </button>
                    )}
                    {edits[current.id]?.sourceId && (
                      <button
                        className="mt-2 text-xs text-indigo-700"
                        onClick={() =>
                          changeEdit(current, { sourceId: undefined, position: undefined, reviewed: undefined })
                        }
                      >
                        恢复原母版
                      </button>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <RegionCheck
                        source={current.source}
                        onDone={(boxes) =>
                          commit({ ...project, regions: { ...project.regions, [current.source!.id]: boxes } })
                        }
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!!current.error}
                        onClick={() => void generate([current])}
                      >
                        {current.blob ? '重新生成此图' : '仅生成此图'}
                      </Button>
                      {current.blob && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => saveAs(current.blob!, outputPath(current, new Set()).split('/').pop())}
                        >
                          <Download />
                          {formatBytes(current.blob.size)}
                        </Button>
                      )}
                    </div>
                    {(current.error || failures[current.id]) && (
                      <p className="mt-2 text-xs text-red-700">{current.error || failures[current.id]}</p>
                    )}
                  </>
                ) : (
                  <button
                    onClick={chooseFiles}
                    className="flex min-h-[290px] w-full flex-col items-center justify-center rounded-xl border border-dashed border-indigo-300 bg-indigo-50/45 px-3 py-5 transition hover:border-indigo-500 hover:bg-indigo-50 min-[1120px]:min-h-[330px]"
                  >
                    <UploadArt />
                    <span className="text-base font-bold">拖入母版，或点击选择图片</span>
                    <span className="mt-2 text-xs leading-5 text-slate-500">支持多选，按尺寸与比例自动归类</span>
                    <span className="mt-5 flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
                      <Upload size={16} />
                      选择母版
                    </span>
                  </button>
                )}
                <div className="mt-4 flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">
                      {!current.source && '建议上传 '}
                      {current.group.label}
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      {current.group.usage} · {activeGroup?.matches.length} 个目标
                    </p>
                  </div>
                  <button
                    title="复制话术"
                    aria-label="复制话术"
                    className="rounded-md p-2 text-slate-500 hover:bg-slate-100"
                    onClick={async () => {
                      try {
                        const [w, h] = current.group.master.split('x').map(Number)
                        await navigator.clipboard.writeText(buildBannerMasterPrompt(current.group, w, h))
                        toast({ title: '已复制母版制作话术' })
                      } catch {
                        toast({ title: '无法复制，请检查浏览器剪贴板权限', variant: 'destructive' })
                      }
                    }}
                  >
                    <Copy size={15} />
                  </button>
                </div>
                <div className="mt-3 flex max-h-32 flex-wrap gap-1.5 overflow-auto">
                  {activeGroup?.matches.map((p) => (
                    <button
                      key={p.id}
                      title={statusOf(p) + ' ' + (p.task?.specChannel || '')}
                      onClick={() => select(p.id)}
                      className={cn(
                        'rounded-md border border-slate-200 px-2 py-1 text-[11px] tabular-nums text-slate-600 hover:border-indigo-500',
                        p.risk && 'border-amber-300 text-amber-800',
                        current.id === p.id && 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      )}
                    >
                      {p.blob && '✓ '}
                      {display(p.key)} {p.task?.specChannel}
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>

          <section className={cn(panel, 'order-3 space-y-4 p-4 max-[1119px]:order-2')}>
            <h2 className="flex items-center gap-2 font-bold">
              <Settings2 size={17} />
              输出设置
            </h2>
            <div className="space-y-1.5 text-xs text-slate-600">
              <p>交付范围 · 按渠道出包</p>
              <button
                title="按渠道出包"
                className={cn(field, 'flex items-center gap-2 font-medium hover:border-indigo-400')}
                onClick={() => {
                  setChecked(channels)
                  setDialog('channels')
                }}
              >
                <FolderOpen size={15} className="text-indigo-600" />
                {channelMode ? `${channels.length} 个渠道 · ${plans.length} 项` : '全部尺寸 · ' + plans.length}
                <ChevronRight size={14} className="ml-auto" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs text-slate-600 min-[1120px]:grid-cols-1">
              <label className="grid gap-1.5">
                裁剪模式
                <select
                  value={settings.cropMode}
                  className={field}
                  onChange={(e) => changeSettings({ cropMode: e.target.value as BannerCropSettings['cropMode'] })}
                >
                  <option value="cover">等比填充裁剪</option>
                  <option value="contain">完整留边</option>
                </select>
              </label>
              {settings.cropMode === 'cover' ? (
                <label className="grid gap-1.5">
                  默认裁剪焦点
                  <select
                    value={settings.focalPoint}
                    className={field}
                    onChange={(e) => changeSettings({ focalPoint: e.target.value as BannerCropSettings['focalPoint'] })}
                  >
                    <option value="center">居中</option>
                    <option value="top">靠上</option>
                    <option value="bottom">靠下</option>
                    <option value="left">靠左</option>
                    <option value="right">靠右</option>
                  </select>
                </label>
              ) : (
                <label className="grid gap-1.5">
                  留边颜色
                  <input
                    className={field}
                    type="color"
                    value={settings.backgroundColor}
                    onChange={(e) => changeSettings({ backgroundColor: e.target.value })}
                  />
                </label>
              )}
              <label className="grid gap-1.5">
                {channelMode ? '首选格式（渠道优先）' : '输出格式'}
                <select
                  value={settings.outputFormat}
                  className={field}
                  onChange={(e) => changeSettings({ outputFormat: e.target.value as BannerCropSettings['outputFormat'] })}
                >
                  <option value="jpg">JPG</option>
                  <option value="png">PNG</option>
                  <option value="webp">WebP</option>
                </select>
              </label>
              <label className="grid gap-1.5">
                体积上限 (KB)
                <input
                  className={field}
                  type="number"
                  placeholder="不限制"
                  min="1"
                  step="1"
                  value={settings.maxKB || ''}
                  onChange={(e) => {
                    const value = e.target.value
                    changeSettings({ maxKB: Math.max(0, Math.floor(Number(value))) })
                  }}
                />
              </label>
            </div>
            {(channelMode || settings.outputFormat !== 'png') && (
              <label className="block text-xs text-slate-600">
                <span className="flex justify-between">
                  <span>JPG / WebP 质量</span>
                  <b>{settings.quality}%</b>
                </span>
                <input
                  className="mt-2 h-1.5 w-full accent-indigo-600"
                  type="range"
                  min={50}
                  max={100}
                  value={settings.quality}
                  onChange={(e) => changeSettings({ quality: Number(e.target.value) })}
                />
              </label>
            )}
            <div className="space-y-2 border-t border-slate-100 pt-3 text-xs leading-5 text-slate-500">
              <p>
                待生成 <b className="text-slate-800">{pending.length}</b> {unit} · 未覆盖{' '}
                <b className="text-slate-800">{missing.length}</b> {unit}
              </p>
              {channelMode && <p>按任务要求分渠道打包。超限或格式不支持的文件将跳过并列入清单。</p>}
              {(!!settings.maxKB || channelMode) && <p>JPG / WebP 自动降质达标，PNG 超限会提示。</p>}
              {errorCount > 0 && (
                <p role="alert" className="text-red-700">
                  {errorCount} 项异常，详见下方列表
                </p>
              )}
              <Button
                className={cn(primary, 'w-full')}
                disabled={!pending.length && !ready.length}
                onClick={() => void generate(pending, true)}
              >
                {busy ? <Loader2 className="animate-spin" /> : <FileArchive />}
                {busy ||
                  (pending.length
                    ? `生成并导出（${pending.length + ready.length}/${plans.length}）`
                    : ready.length
                      ? downloadText
                      : '生成并导出')}
              </Button>
              <Button variant="outline" className="w-full" disabled={!pending.length} onClick={() => void generate(pending)}>
                仅生成
              </Button>
              {!!pending.length && !!ready.length && (
                <Button variant="outline" className="w-full" onClick={() => void generate([], true)}>
                  {downloadText}
                </Button>
              )}
              {channelMode && (
                <Button variant="outline" className="w-full" disabled={!eligible.length} onClick={() => setDialog('sync')}>
                  提交验收（{eligible.length}）
                </Button>
              )}
            </div>
          </section>
        </div>

        <section className={cn(panel, 'p-4')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">
              尺寸与成品 <span className="ml-1 text-xs font-normal text-slate-500">{filtered.length} 项</span>
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {!!candidates.length && (
                <Button variant="outline" size="sm" onClick={() => setDialog('optimize')}>
                  优化母版匹配（{candidates.length}）
                </Button>
              )}
              {(['全部', '需复核', '已生成'] as const).map((f) => (
                <button
                  key={f}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs',
                    filter === f ? 'bg-indigo-50 font-bold text-indigo-700' : 'text-slate-500'
                  )}
                  onClick={() => resetView(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          {review.length > 0 && (
            <p className="mt-3 flex items-center gap-1 text-xs text-amber-800">
              <CircleAlert size={14} />
              {new Set(review.map((p) => p.group.id)).size} 组 · {review.length} 项需复核，包含
              {settings.cropMode === 'cover' ? '裁切' : '留边'}超过 3%、需要放大或可能切到主体的图片。
            </p>
          )}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-6">
            {filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((item) => (
              <button
                key={item.id}
                className={cn(
                  'min-w-0 rounded-lg border border-slate-200 p-2 text-left hover:border-indigo-400',
                  item.id === current?.id && 'border-indigo-400'
                )}
                onClick={() => {
                  if (item.blob) setDetail(item)
                  else {
                    select(item.id)
                    document.querySelector('main')?.scrollTo({ top: 0 })
                  }
                }}
              >
                <div className="grid h-24 place-items-center overflow-hidden rounded-md bg-slate-50 text-slate-400">
                  {item.blob ? (
                    <div className="h-24 w-full">
                      <ProductImage blob={item.blob} label={item.key} />
                    </div>
                  ) : item.source ? (
                    <div
                      className="relative w-full overflow-hidden"
                      style={{
                        maxWidth: (96 * item.width) / item.height,
                        aspectRatio: item.width / item.height,
                        background: settings.backgroundColor,
                      }}
                    >
                      <img
                        src={item.source.previewUrl}
                        alt={item.key}
                        className="absolute size-full"
                        style={{
                          objectFit: settings.cropMode,
                          objectPosition:
                            settings.cropMode === 'cover'
                              ? `${item.settings.position.x * 100}% ${item.settings.position.y * 100}%`
                              : 'center',
                        }}
                      />
                    </div>
                  ) : (
                    <span
                      className="grid place-items-center rounded-sm border border-dashed border-slate-300 bg-white text-[10px]"
                      style={{
                        aspectRatio: item.width / item.height,
                        width: Math.min(95, (70 * item.width) / item.height),
                        maxWidth: '95%',
                      }}
                    />
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-xs">
                  <b>{display(item.key)}</b>
                  {item.blob && <Check size={14} className="text-emerald-600" />}
                  <span
                    className={cn(
                      'text-slate-500',
                      item.risk && 'text-amber-700',
                      (item.error || failures[item.id]) && 'text-red-700'
                    )}
                  >
                    {failures[item.id] || statusOf(item)}
                  </span>
                </div>
                {item.task && (
                  <p className="mt-1 truncate text-[11px] text-slate-500">
                    {item.task.specChannel} · {item.task.specName} · {item.task.specFormat}
                  </p>
                )}
              </button>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-end gap-3 text-xs text-slate-600">
            <Button size="sm" variant="outline" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>
              <ChevronLeft />
              上一页
            </Button>
            <span>
              {currentPage + 1} / {lastPage + 1}
            </span>
            <Button size="sm" variant="outline" disabled={currentPage >= lastPage} onClick={() => setPage(currentPage + 1)}>
              下一页
              <ChevronRight />
            </Button>
          </div>
        </section>
      </fieldset>

      <Dialog open={!!detail} onOpenChange={() => setDetail(undefined)}>
        {detail?.blob && (
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>成品 · {display(detail.key)}</DialogTitle>
              <DialogDescription>
                {detail.task?.specChannel} {detail.source?.name} · {formatBytes(detail.blob.size)} · {statusOf(detail)}
              </DialogDescription>
            </DialogHeader>
            <div className="h-[55vh]">
              <ProductImage blob={detail.blob} label={detail.key} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  focusItem(detail)
                  setDetail(undefined)
                  document.querySelector('main')?.scrollTo({ top: 0 })
                }}
              >
                调整构图
              </Button>
              <Button variant="outline" onClick={() => saveAs(detail.blob!, outputPath(detail, new Set()).split('/').pop())}>
                下载此图
              </Button>
              {detail.risk && (
                <Button
                  variant="outline"
                  onClick={() => {
                    changeEdit(detail, { reviewed: detail.reviewKey })
                    setDetail(undefined)
                  }}
                >
                  确认构图
                </Button>
              )}
            </div>
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={!!conflict} onOpenChange={() => resolveConflicts(false)}>
        <DialogContent className="max-h-[90dvh] overflow-auto">
          <DialogHeader>
            <DialogTitle>已有同类母版</DialogTitle>
            <DialogDescription>替换后，使用旧图的成品需重新生成。同组多张时使用最后一张，可撤销。</DialogDescription>
          </DialogHeader>
          {conflict?.map(({ previous, incoming }) => (
            <div key={previous.id} className="grid grid-cols-2 gap-3 text-xs">
              {[previous, incoming[incoming.length - 1]].map((s, i) => (
                <div key={s.id} className="min-w-0">
                  <img src={s.previewUrl} className="mb-1 h-24 w-full rounded-lg bg-slate-100 object-contain" alt={s.name} />
                  <p className="truncate">
                    {i ? '新图' : '原图'} · {s.name}
                  </p>
                  {s.width}×{s.height} ·{' '}
                  {i
                    ? '共 ' + incoming.length + ' 张新图'
                    : '影响 ' + ready.filter((p) => p.source === previous).length + ' 张成品'}
                </div>
              ))}
            </div>
          ))}
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => resolveConflicts(false)}>
              保留原图
            </Button>
            <Button onClick={() => resolveConflicts(true)}>确认替换</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!dialog} onOpenChange={() => setDialog(undefined)}>
        <DialogContent className="max-h-[90dvh] overflow-auto">
          <DialogHeader>
            <DialogTitle>
              {
                {
                  channels: '选择交付范围',
                  sync: '提交验收',
                  clear: '清空本次',
                  remove: '移除母版',
                  optimize: '优化母版匹配',
                  undo: '撤销上次母版操作',
                }[dialog || 'clear']
              }
            </DialogTitle>
            <DialogDescription>
              {dialog === 'channels' &&
                (available.length
                  ? '可多选当前批次的横幅任务。取消全部勾选可恢复标准尺寸。'
                  : '当前批次没有横幅任务，可在生产看板创建任务。')}
              {dialog === 'sync' &&
                `将 ${eligible.length} 项成品的文件信息提交到「${batch?.batchName}」验收并标记完成。不会上传图片，待复核或已完成的任务将跳过。`}
              {dialog === 'clear' && '将删除本批次在当前浏览器保存的母版、成品和设置。'}
              {dialog === 'remove' && `移除 ${current?.source?.name}，使用该图的成品将失效。`}
              {dialog === 'undo' && '将恢复上次导入、移除或优化匹配前的完整草稿，后续调整也会撤销。'}
              {dialog === 'optimize' &&
                '以下目标可改用已上传的其他母版，预计裁切降至 8% 以内且无需放大。请先核对素材内容。只对列出的尺寸生效，可撤销。'}
            </DialogDescription>
          </DialogHeader>
          {dialog === 'channels' && (
            <>
              <div className="flex gap-3 text-xs text-indigo-700">
                <button onClick={() => setChecked(available)}>全选渠道</button>
                <button onClick={() => setChecked([])}>恢复全部尺寸</button>
              </div>
              <div className="grid max-h-72 grid-cols-2 gap-2 overflow-auto">
                {available.map((c) => (
                  <label key={c} className="flex items-center gap-2 rounded-md border p-2 text-xs">
                    <input
                      type="checkbox"
                      checked={checked.includes(c)}
                      onChange={(e) => setChecked(e.target.checked ? [...checked, c] : checked.filter((v) => v !== c))}
                    />
                    {c} ({tasks.filter((t) => t.specChannel === c).length})
                  </label>
                ))}
              </div>
              <Button
                onClick={() => {
                  commit({ ...project, channels: checked })
                  setFailures({})
                  resetView()
                  setDialog(undefined)
                }}
              >
                应用 ·{' '}
                {checked.length ? tasks.filter((t) => checked.includes(t.specChannel)).length + ' 项任务' : '全部尺寸'}
              </Button>
            </>
          )}
          {dialog === 'optimize' && (
            <div className="max-h-80 overflow-auto text-xs">
              {candidates.map((p) => (
                <div key={p.id} className="border-b py-2">
                  <b>
                    {p.task?.specChannel} {display(p.key)}
                  </b>{' '}
                  · {p.source?.name} → {p.candidate!.name}
                  <p>
                    {percent(p.loss)} → {percent(cropRect(p.candidate!, p, p.settings.position).loss)}
                  </p>
                </div>
              ))}
            </div>
          )}
          {dialog === 'sync' && (
            <div className="max-h-72 overflow-auto text-xs">
              {eligible.map((p) => (
                <p key={p.id}>
                  {p.task?.specChannel} · {p.task?.specName} · {display(p.key)} · {formatBytes(p.blob!.size)}
                </p>
              ))}
            </div>
          )}
          {dialog !== 'channels' && (
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setDialog(undefined)}>
                取消
              </Button>
              <Button
                onClick={() => {
                  if (dialog === 'sync') return void submit()
                  if (dialog === 'clear') {
                    commit(emptyProject, 'clear')
                    resetView()
                  }
                  if (dialog === 'remove') acceptSources(sources.filter((s) => s !== current?.source))
                  if (dialog === 'undo' && undo) {
                    commit(undo, 'clear')
                    resetView()
                  }
                  if (dialog === 'optimize') {
                    const changes = { ...edits }
                    for (const p of candidates) changes[p.id] = { sourceId: p.candidate!.id }
                    commit({ ...project, edits: changes }, 'checkpoint')
                    resetView('需复核')
                  }
                  setFailures({})
                  setDialog(undefined)
                }}
              >
                确认{dialog === 'sync' ? '提交' : ''}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
