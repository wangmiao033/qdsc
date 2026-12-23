'use client'

import { useRef, useState } from 'react'
import { Loader2, Sparkles, Upload } from 'lucide-react'
import type { MasterGroup } from '@/lib/banner-master-groups'
import type { BannerSource } from '@/lib/banner-crop-engine'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useToast } from '@/hooks/use-toast'

export function buildBannerMasterPrompt(group: MasterGroup, width: number, height: number) {
  const ratio = width / height
  let layoutRule = ''
  if (ratio >= 4.0) {
    layoutRule =
      '超扁细长横幅构图：画面非常扁，请主动精简掉原图最底部的多栏小字福利条，只保留核心主视觉与主标题，改为单行横向一字排开：左侧放游戏 Logo，中间放核心大字主标题与一句核心副标，右侧放主角/核心视觉元素与奖励宝箱；上下留足安全边距绝对不切字。'
  } else if (ratio >= 2.2) {
    layoutRule =
      '超宽横幅长条构图：请将游戏 Logo、主角与巨兽、大字标题与核心福利横向一字排开，画面紧凑饱满，左右各留约 8% 纯场景自然延伸，不要上下堆叠。'
  } else if (ratio >= 1.45) {
    layoutRule = '宽横版构图：所有 Logo、人物、巨兽和中文文字集中在画面中心 84% 安全区内，左右两侧各留约 8% 纯场景自然延伸。'
  } else if (ratio >= 1.08) {
    layoutRule =
      '方横版（4:3 / 3:2）构图：画面饱满协调，所有 Logo、主体角色和中文文字完整放在画面中心 85% 安全区内，边缘做原画风自然场景延伸。'
  } else if (ratio >= 0.92) {
    layoutRule =
      '正方形（1:1）构图：上方放游戏 Logo 与巨兽/背景，中间放主角与大字标题，下方放宝箱与福利卖点，所有核心内容完整放在中心 80% 安全区内，上下各留 10% 纯背景。'
  } else if (ratio <= 0.35) {
    layoutRule =
      '极瘦长竖条构图：画面非常窄，请将核心主标题改为竖排大字（或紧凑小两行），顶部放缩小的游戏 Logo，中间放主角与核心视觉主体，下方放奖励宝箱与简短核心卖点标签，左右两侧留足安全边距绝对不切字。'
  } else {
    layoutRule =
      '竖版构图：上方放游戏 Logo 与巨兽，中间放主角与大字标题，下方放宝箱与福利条，所有文字和核心主体放在垂直方向中间 80% 安全区内，上下各留约 10% 纯场景自然延伸。'
  }

  return `严格参考我上传的原图美术风格、角色、核心视觉元素与中文文案，重新构图直接输出一张宽高比为 ${width}:${height}（目标尺寸 ${width}×${height}，${group.label}）的高清 Banner 母版图。
要求：
1. 100% 保留原图画风和核心中文文案，文字必须清晰准确无错字。
2. ${layoutRule}
3. 严禁白边、黑边、透明边或高斯模糊补边，边缘必须是原画风的自然场景延伸。`
}

export function BannerAI({
  sources,
  missingGroupsSorted,
  addSources,
}: {
  sources: BannerSource[]
  missingGroupsSorted: MasterGroup[]
  addSources: (files: File[]) => Promise<void>
}) {
  const { toast } = useToast()
  const aiSeedInputRef = useRef<HTMLInputElement | null>(null)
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
  const runAiBannerFission = async () => {
    const seedFile = aiSeedFile || sources[0]?.file
    if (!seedFile) {
      toast({ title: '请先选择 1 张核心主图', description: '上传一张主 KV 图作为 AI 裂变参考图', variant: 'destructive' })
      return
    }
    const targets = aiFissionMode === 'top8' ? missingGroupsSorted.slice(0, 8) : missingGroupsSorted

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
        setAiFissionProgress((prev) => ({ ...prev, currentLabel: `${group.code} ${group.master}` }))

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
          const data = (await res.json()) as { base64?: string; error?: string }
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
          setAiFissionProgress((prev) => ({ ...prev, done: doneCount }))
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()))
    setIsAiFissionRunning(false)

    if (generatedFiles.length > 0) {
      await addSources(generatedFiles)
      toast({
        title: `AI 已裂变生成 ${generatedFiles.length}/${targets.length} 张母版`,
        description:
          errors.length > 0 ? `其中 ${errors.length} 张失败，可重试补齐` : '已自动归类填入工作台，请检查母版构图。',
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

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setAiFissionOpen(true)} disabled={!missingGroupsSorted.length}>
        <Sparkles className="size-4 text-indigo-600" />
        AI 补母版
      </Button>
      <Dialog
        open={aiFissionOpen}
        onOpenChange={(value) => {
          if (!isAiFissionRunning) setAiFissionOpen(value)
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-amber-500" />1 张核心主图 → AI 批量裂变 Banner 母版
            </DialogTitle>
            <DialogDescription className="text-xs">
              上传 1 张核心 KV 主图，自动按不同比例（超宽条 / 宽横 / 4:3 / 方图 /
              竖版）重构图并填入待补母版。会将参考图发送到 AI 服务，可能产生费用，请检查生成结果。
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
                onChange={(e) => setAiSeedFile(e.target.files?.[0] || null)}
              />
              <div className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-3 py-2.5">
                <span className="text-xs text-zinc-600 truncate">
                  {aiSeedFile
                    ? `已选：${aiSeedFile.name}`
                    : sources[0]
                      ? `默认复用已上传主图：${sources[0].name}`
                      : '尚未选择核心主图'}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs shrink-0"
                  onClick={() => aiSeedInputRef.current?.click()}
                >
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
                    3 并发自动生成全部缺口母版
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
                onChange={(e) => setAiApiKey(e.target.value)}
                placeholder="sk-..."
                className="h-8 text-xs font-mono rounded-lg"
              />
            </div>

            {isAiFissionRunning && (
              <div className="space-y-1.5 rounded-xl border bg-zinc-50 p-3">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>正在并发生成：{aiFissionProgress.currentLabel}</span>
                  <span className="font-mono">
                    {aiFissionProgress.done}/{aiFissionProgress.total}
                  </span>
                </div>
                <Progress
                  value={
                    aiFissionProgress.total > 0 ? Math.round((aiFissionProgress.done / aiFissionProgress.total) * 100) : 0
                  }
                  className="h-1.5"
                />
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
                  开始一键裂变生成（
                  {aiFissionMode === 'top8' ? Math.min(8, missingGroupsSorted.length) : missingGroupsSorted.length} 张母版）
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
