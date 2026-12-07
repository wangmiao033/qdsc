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

function extractBase64FromDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/)
  return match ? match[1] : null
}

async function generateViaOpenRouter({
  apiKey,
  model,
  prompt,
  resizedInput,
}: {
  apiKey: string
  model: string
  prompt: string
  resizedInput: Buffer
}) {
  const dataUrl = `data:image/png;base64,${resizedInput.toString('base64')}`
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.NEXT_PUBLIC_SITE_URL || 'https://qdsc.hnchpower.cn',
      'X-Title': 'QDSC Banner Master AI',
    },
    body: JSON.stringify({
      model,
      modalities: ['image', 'text'],
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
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
      `OpenRouter 生图请求失败：${response.status}`
    throw new Error(message)
  }

  const msg = (result as {
    choices?: Array<{
      message?: {
        images?: Array<{ image_url?: { url?: string }; url?: string }>
        content?: string | Array<{ type?: string; image_url?: { url?: string } }>
      }
    }>
  })?.choices?.[0]?.message

  // 1) OpenRouter 标准 images 字段
  const imgUrl = msg?.images?.[0]?.image_url?.url || msg?.images?.[0]?.url
  if (imgUrl) {
    const b64 = extractBase64FromDataUrl(imgUrl)
    if (b64) return b64
    const imgRes = await fetch(imgUrl)
    if (!imgRes.ok) throw new Error(`下载 OpenRouter 图片失败：${imgRes.status}`)
    return Buffer.from(await imgRes.arrayBuffer()).toString('base64')
  }

  // 2) 兼容多模态 content 数组
  if (Array.isArray(msg?.content)) {
    for (const part of msg.content) {
      const url = part?.image_url?.url
      if (url) {
        const b64 = extractBase64FromDataUrl(url)
        if (b64) return b64
      }
    }
  }

  throw new Error('OpenRouter 返回结果里没有图片数据')
}

async function generateViaGemini({
  apiKey,
  model,
  prompt,
  resizedInput,
}: {
  apiKey: string
  model: string
  prompt: string
  resizedInput: Buffer
}) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: 'image/png',
                data: resizedInput.toString('base64'),
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ['IMAGE', 'TEXT'],
      },
    }),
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
      `Gemini 生图请求失败：${response.status}`
    throw new Error(message)
  }

  const parts = (result as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ inlineData?: { data?: string }; inline_data?: { data?: string } }>
      }
    }>
  })?.candidates?.[0]?.content?.parts

  if (Array.isArray(parts)) {
    for (const part of parts) {
      const data = part?.inlineData?.data || part?.inline_data?.data
      if (data) return data
    }
  }

  throw new Error('Gemini 返回结果里没有图片数据')
}

export async function POST(request: NextRequest) {
  const form = await request.formData()
  const image = form.get('image')
  const prompt = String(form.get('prompt') || '').trim()
  const targetWidth = Number(form.get('width') || 0)
  const targetHeight = Number(form.get('height') || 0)
  const clientApiKey = String(form.get('apiKey') || '').trim()
  const clientBaseUrl = String(form.get('baseUrl') || '').trim()

  const apiKey = clientApiKey || process.env.AI_IMAGE_API_KEY || process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY

  if (!apiKey) {
    return NextResponse.json(
      { error: '未配置 API Key。请在弹窗中填写 OpenRouter (sk-or-...) / Gemini (AIza...) / OpenAI (sk-...) Key。' },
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
    const inputBuf = Buffer.from(await image.arrayBuffer())
    const resizedInput = await sharp(inputBuf)
      .resize(1536, 1536, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer()

    let base64: string | null = null
    let usedModel = ''

    const isOpenRouter = apiKey.startsWith('sk-or-') || clientBaseUrl.includes('openrouter.ai') || (!clientApiKey && (process.env.AI_IMAGE_BASE_URL || '').includes('openrouter.ai'))
    const isGemini = apiKey.startsWith('AIza')

    if (isOpenRouter) {
      usedModel = process.env.OPENROUTER_IMAGE_MODEL || 'google/gemini-2.5-flash-image-preview'
      base64 = await generateViaOpenRouter({ apiKey, model: usedModel, prompt, resizedInput })
    } else if (isGemini) {
      usedModel = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image-preview'
      base64 = await generateViaGemini({ apiKey, model: usedModel, prompt, resizedInput })
    } else {
      const usingClientOpenAiKey = Boolean(clientApiKey)
      const baseUrl = (
        clientBaseUrl ||
        (usingClientOpenAiKey ? 'https://api.openai.com/v1' : process.env.AI_IMAGE_BASE_URL || 'https://api.openai.com/v1')
      ).replace(/\/$/, '')
      usedModel = usingClientOpenAiKey ? 'gpt-image-2.6-sunburst' : (process.env.AI_IMAGE_MODEL || 'gpt-image-2.6-sunburst')
      const quality = process.env.AI_IMAGE_QUALITY || 'medium'

      const upstream = new FormData()
      upstream.append('model', usedModel)
      upstream.append('prompt', prompt)
      upstream.append('size', usedModel.startsWith('gpt-image-2') ? 'auto' : getOpenAiSize(targetWidth, targetHeight))
      upstream.append('quality', quality)
      upstream.append('image', new Blob([new Uint8Array(resizedInput)], { type: 'image/png' }), 'source.png')

      const response = await fetch(`${baseUrl}/images/edits`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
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

      base64 = getImageBase64(result)
      if (!base64) {
        const url = (result as { data?: Array<{ url?: string }> })?.data?.[0]?.url
        if (url) {
          const imgRes = await fetch(url)
          if (!imgRes.ok) throw new Error(`下载生成图片失败：${imgRes.status}`)
          base64 = Buffer.from(await imgRes.arrayBuffer()).toString('base64')
        }
      }
    }

    if (!base64) {
      return NextResponse.json({ error: 'AI 返回结果里没有图片数据' }, { status: 502 })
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
      model: usedModel,
    })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'AI 母版生成失败' },
      { status: 500 }
    )
  }
}
