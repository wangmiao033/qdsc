'use client'

import { useState } from 'react'
import { ScanText } from 'lucide-react'
import type { Region } from '@/lib/banner-geometry'
import type { BannerSource } from '@/lib/banner-crop-engine'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

export function RegionCheck({ source, onDone }: { source: BannerSource; onDone: (boxes: Region[]) => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function detect(data: FormData) {
    setBusy(true)
    setMessage('')
    try {
      const image = new Image()
      image.src = source.previewUrl
      await image.decode()
      const scale = Math.min(1, 1024 / Math.max(source.width, source.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(source.width * scale))
      canvas.height = Math.max(1, Math.round(source.height * scale))
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
      const thumbnail = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
      if (!thumbnail) throw new Error('图片读取失败')
      data.set('image', thumbnail, 'thumbnail.jpg')
      const res = await fetch('/api/banner-regions', { method: 'POST', body: data })
      const result = await res.json()
      if (!res.ok) throw new Error(result.error || '识别失败，请稍后重试')
      onDone(result.regions)
      setOpen(false)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '识别失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) setOpen(v)
      }}
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setMessage('')
          setOpen(true)
        }}
      >
        <ScanText />
        AI 安全区
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>检测人物、Logo 和文字</DialogTitle>
          <DialogDescription>
            仅在点击检测后，经本站发送当前母版的缩略图到 OpenAI，可能产生费用。检测框为估计值，请人工核对。密钥不会写入草稿。
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void detect(new FormData(e.currentTarget))
          }}
        >
          <Input
            type="password"
            name="key"
            autoComplete="off"
            aria-label="OpenAI API Key"
            placeholder="OpenAI API Key（已配置专用服务密钥可留空）"
          />
          {message && (
            <p role="alert" className="text-sm text-red-700">
              {message}
            </p>
          )}
          <Button className="w-full" type="submit" disabled={busy}>
            {busy ? '正在识别…' : '发送缩略图并检测'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
