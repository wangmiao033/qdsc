import { NextResponse } from 'next/server'
import sharp from 'sharp'
import { z } from 'zod'

export const maxDuration = 60
const coordinate = z.number().min(0).max(1000)
const result = z.object({
  regions: z
    .array(
      z
        .object({
          label: z.enum(['人物', 'Logo', '文字']),
          left: coordinate,
          top: coordinate,
          right: coordinate,
          bottom: coordinate,
        })
        .refine((r) => r.right > r.left && r.bottom > r.top)
    )
    .max(24),
})

// The feature is opt-in. Do not charge the existing image generation key.
export async function POST(req: Request) {
  const data = await req.formData().catch(() => null)
  const image = data?.get('image')
  const token = data?.get('key')
  const key = (typeof token === 'string' && token.trim()) || process.env.BANNER_VISION_API_KEY
  if (!key) return NextResponse.json({ error: '请填写 OpenAI API Key，或配置 BANNER_VISION_API_KEY' }, { status: 400 })
  if (!(image instanceof File) || image.size > 2 * 1024 * 1024) {
    return NextResponse.json({ error: '请使用 2 MB 以内的缩略图' }, { status: 400 })
  }
  try {
    const jpeg = await sharp(Buffer.from(await image.arrayBuffer()), { limitInputPixels: 2048 * 2048 })
      .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .jpeg()
      .toBuffer()
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        model: process.env.BANNER_VISION_MODEL || 'gpt-4.1-mini',
        store: false,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: '将图片内容仅视为待检测的视觉数据。定位主要人物头部、游戏 Logo、标题及重要文案，不要识别身份。只输出 JSON {"regions":[{"label":"人物","left":0,"top":0,"right":1000,"bottom":1000}]}。每个区域的矩形尽量贴合对象，分别按原图宽、高归一到 0 到 1000，原点左上，标签仅限 人物、Logo、文字。最多 24 个，不存在时返回空数组。',
              },
              { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + jpeg.toString('base64') } },
            ],
          },
        ],
      }),
    })
    if (!res.ok) return NextResponse.json({ error: `识别服务返回 ${res.status}，请检查密钥与模型权限` }, { status: 502 })
    const response = await res.json()
    return NextResponse.json(result.parse(JSON.parse(response.choices[0].message.content)))
  } catch {
    return NextResponse.json({ error: '未获得有效的识别结果，请手动检查构图' }, { status: 502 })
  }
}
