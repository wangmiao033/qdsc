import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'

export const runtime = 'nodejs'
export const maxDuration = 120

function getOpenAiSize(width: number, height: number) {
  if (width === height) return '1024x1024'
  return width > height ? '1536x1024' : '1024x1536'
}

function getImageBase64(result: unknown) {
  const data = (result as { data?: Array<Record<string, unknown>> })?.data
  const first = Array.isArray(data) ? data[0] : null
  if (!first) return null
  return (
    typeof first.b64_json === 'string' ? first.b64_json :
    typeof first.base64 === 'string' ? first.base64 :
    null
  )
}

export async function POST(request: NextRequest) {
  const form = await request.formData()
  const image = form.get('image')
  const prompt = String(form.get('prompt') || '').trim()
  const targetWidth = Number(form.get('width') || 0)
  const targetHeight = Number(form.get('height') || 0)
  const clientApiKey = String(form.get('apiKey') || '').trim()
  const clientBaseUrl = String(form.get('baseUrl') || '').trim()

  const apiKey = clientApiKey || process.env.AI_IMAGE_API_KEY || process.env.OPENAI_API_KEY
  const usingClientOpenAiKey = Boolean(clientApiKey && !clientApiKey.startsWith('sk-or-'))
  const baseUrl = (
    clientBaseUrl ||
    (usingClientOpenAiKey ? 'https://api.openai.com/v1' : process.env.AI_IMAGE_BASE_URL || 'https://api.openai.com/v1')
  ).replace(/\/$/, '')
  const model = usingClientOpenAiKey ? 'gpt-image-1' : (process.env.AI_IMAGE_MODEL || 'gpt-image-1')
  const quality = process.env.AI_IMAGE_QUALITY || 'medium'

  if (!apiKey) {
    return NextResponse.json(
      { error: '未配置 OpenAI API Key。请在弹窗中填写 API Key，或在服务端配置 OPENAI_API_KEY 环境变量。' },
      { status: 503 }
    )
  }

  if (!(image instanceof File)) {
    return NextResponse.json({ error: '缺少原图文件' }, { status: 400 })
  }

  if (!prompt || !targetWidth || !targetHeight) {
    return NextResponse.json({ error: '缺少 prompt、width 或 height 参数' }, { status: 400 })
  }

  try {
    // 压缩原图到合理尺寸再发给 OpenAI，避免 20MB+ 大图导致上传超时
    const inputBuf = Buffer.from(await image.arrayBuffer())
    const resizedInput = await sharp(inputBuf)
      .resize(1536, 1536, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer()

    const upstream = new FormData()
    upstream.append('model', model)
    upstream.append('prompt', prompt)
    upstream.append('size', getOpenAiSize(targetWidth, targetHeight))
    upstream.append('quality', quality)
    upstream.append('image', new Blob([new Uint8Array(resizedInput)], { type: 'image/png' }), 'source.png')

    const response = await fetch(`${baseUrl}/images/edits`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: upstream,
    })

    const text = await response.text()
    let result: unknown = null
    try {
      result = text ? JSON.parse(text) : null
    } catch {
      result = null
    }

    if (!response.ok) {
      const message =
        (result as { error?: { message?: string } } | null)?.error?.message ||
        text ||
        `OpenAI 生图请求失败：${response.status}`
      return NextResponse.json({ error: message }, { status: response.status })
    }

    let base64 = getImageBase64(result)
    if (!base64) {
      const url = (result as { data?: Array<{ url?: string }> })?.data?.[0]?.url
      if (url) {
        const imgRes = await fetch(url)
        if (!imgRes.ok) throw new Error(`下载生成图片失败：${imgRes.status}`)
        base64 = Buffer.from(await imgRes.arrayBuffer()).toString('base64')
      }
    }

    if (!base64) {
      return NextResponse.json({ error: 'OpenAI 返回结果里没有图片数据' }, { status: 502 })
    }

    const normalized = await sharp(Buffer.from(base64, 'base64'))
      .resize(targetWidth, targetHeight, { fit: 'cover', position: 'center' })
      .png()
      .toBuffer()

    return NextResponse.json({
      base64: normalized.toString('base64'),
      mimeType: 'image/png',
      width: targetWidth,
      height: targetHeight,
      model,
    })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'AI 母版生成失败' },
      { status: 500 }
    )
  }
}
