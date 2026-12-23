'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Crosshair, Eye, Scan, WandSparkles } from 'lucide-react'
import type { Plan } from '@/lib/banner-project'
import { cropRect, type Position } from '@/lib/banner-geometry'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function ProductImage({ blob, label }: { blob: Blob; label: string }) {
  const ref = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const value = URL.createObjectURL(blob)
    if (ref.current) ref.current.src = value
    return () => URL.revokeObjectURL(value)
  }, [blob])
  return <img ref={ref} alt={label} className="size-full object-contain" />
}

// Choose the crop window with the most local contrast. Runs on a thumbnail only.
async function suggestPosition(item: Plan) {
  const image = new Image()
  image.src = item.source!.previewUrl
  await image.decode()
  const canvas = document.createElement('canvas')
  const width = (canvas.width = 160)
  const height = (canvas.height = 160)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0, width, height)
  const { data } = ctx.getImageData(0, 0, width, height)
  const horizontal = item.rect!.sw < item.source!.width - 0.001
  const weights = Array<number>(160).fill(0)
  for (let y = 1; y < height; y++) {
    for (let x = 1; x < width; x++) {
      const offset = (y * width + x) * 4
      for (let c = offset; c < offset + 3; c++) {
        weights[horizontal ? x : y] += Math.abs(data[c] - data[c - 4]) + Math.abs(data[c] - data[c - width * 4])
      }
    }
  }
  const trim = Math.round(item.loss * weights.length)
  let best = -Infinity
  let pos = 0.5
  for (let start = 0; start <= trim && trim > 0; start++) {
    const score = weights.slice(start, weights.length - trim + start).reduce((sum, v) => sum + v, 0)
    if (score > best || (score === best && Math.abs(start / trim - 0.5) < Math.abs(pos - 0.5))) {
      best = score
      pos = start / trim
    }
  }
  return horizontal ? { x: pos, y: 0.5 } : { x: 0.5, y: pos }
}

export function BannerPreview({ item, onPosition }: { item: Plan; onPosition: (p: Position) => void }) {
  const [drag, setDrag] = useState<Position>()
  const [overlay, setOverlay] = useState(true)
  const [auto, setAuto] = useState('')
  const { source, settings } = item
  if (!source) return null
  const cover = settings.cropMode === 'cover'
  const pos = drag ?? settings.position
  const rect = cropRect(source, item, pos)
  const isCrop = cover && overlay
  const ratio = isCrop ? source.width / source.height : item.width / item.height
  const adjustable = cover && item.loss > 0.0001

  function move(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const clamp = (n: number) => Math.max(0, Math.min(n, 1))
    const x = (event.clientX - box.left) / box.width
    const y = (event.clientY - box.top) / box.height
    return {
      x: rect.sw < source!.width - 0.001 ? clamp((x - rect.sw / source!.width / 2) / rect.loss) : 0.5,
      y: rect.sh < source!.height - 0.001 ? clamp((y - rect.sh / source!.height / 2) / rect.loss) : 0.5,
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 pb-3 text-xs">
        <button
          className={cn(
            'flex items-center gap-1.5 rounded-md px-2 py-1.5',
            isCrop && 'bg-indigo-50 font-semibold text-indigo-700'
          )}
          disabled={!cover}
          onClick={() => setOverlay(true)}
        >
          <Scan size={15} />
          原图裁框
        </button>
        <button
          className={cn(
            'flex items-center gap-1.5 rounded-md px-2 py-1.5',
            !isCrop && 'bg-indigo-50 font-semibold text-indigo-700'
          )}
          onClick={() => setOverlay(false)}
        >
          <Eye size={15} />
          成品效果
        </button>
        <Button
          className="ml-auto h-7 text-xs"
          variant="outline"
          disabled={!adjustable || auto === '分析中'}
          onClick={async () => {
            setAuto('分析中')
            try {
              const p = await suggestPosition(item)
              setOverlay(true)
              onPosition(p)
              setAuto('已按画面细节调整，请核对文字和人物')
            } catch {
              setAuto('分析失败，请手动调整')
            }
          }}
        >
          <WandSparkles size={14} />
          智能取景
        </Button>
      </div>
      <div className="grid h-[clamp(210px,32vh,400px)] place-items-center overflow-hidden rounded-lg bg-slate-100 bg-[radial-gradient(#cbd5e1_0.8px,transparent_0.8px)] bg-size-[14px_14px] p-3">
        <div
          className={cn(
            'relative max-h-full w-full select-none overflow-hidden',
            adjustable && isCrop && 'cursor-crosshair touch-none'
          )}
          style={{
            aspectRatio: ratio,
            maxWidth: `calc((clamp(210px,32vh,400px) - 24px) * ${ratio})`,
            background: settings.backgroundColor,
          }}
          onPointerDown={(e) => {
            if (!isCrop || !adjustable) return
            e.currentTarget.setPointerCapture(e.pointerId)
            setDrag(move(e))
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) setDrag(move(e))
          }}
          onPointerCancel={() => setDrag(undefined)}
          onPointerUp={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            onPosition(move(e))
            setDrag(undefined)
            setAuto('')
          }}
        >
          <img
            alt={source.name}
            draggable={false}
            src={source.previewUrl}
            className="absolute inset-0 size-full"
            style={{
              objectFit: cover ? 'cover' : 'contain',
              objectPosition: cover ? `${pos.x * 100}% ${pos.y * 100}%` : 'center',
            }}
          />
          {isCrop &&
            item.regions?.map((r, i) => (
              <span
                key={i}
                title={r.label}
                className={cn('absolute border-2 border-emerald-400', item.clipped.includes(r) && 'border-amber-400')}
                style={{
                  left: r.left / 10 + '%',
                  top: r.top / 10 + '%',
                  width: (r.right - r.left) / 10 + '%',
                  height: (r.bottom - r.top) / 10 + '%',
                }}
              />
            ))}
          {isCrop && (
            <div
              className="pointer-events-none absolute grid place-items-center border-2 border-white shadow-[0_0_0_100vmax_rgba(10,15,35,0.65)]"
              style={{
                left: (rect.sx / source.width) * 100 + '%',
                top: (rect.sy / source.height) * 100 + '%',
                width: (rect.sw / source.width) * 100 + '%',
                height: (rect.sh / source.height) * 100 + '%',
              }}
            >
              <span className="absolute inset-[6%] border border-dashed border-white/80" />
              {adjustable && <Crosshair className="text-white drop-shadow" />}
            </div>
          )}
        </div>
      </div>
      <p className="mt-2 text-xs leading-5 text-slate-500">
        {auto ||
          (isCrop
            ? adjustable
              ? '拖动裁框调整当前尺寸，虚线为 6% 安全边距。'
              : '与原图比例一致，虚线为 6% 安全边距。'
            : '按实际比例预览，下载前请检查标题和角色边缘。')}
      </p>
    </div>
  )
}
