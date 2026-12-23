import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { allowedFormats } from '@/lib/banner-project'
import { categorizeAssetSize } from '@/lib/crop-utils'

const payload = z.object({
  batchId: z.string().min(1),
  files: z
    .array(
      z.object({
        taskId: z.string().min(1),
        width: z.number().int().positive(),
        height: z.number().int().positive(),
        bytes: z.number().int().positive(),
        format: z.enum(['jpg', 'png', 'webp']),
        fileName: z.string().min(1).max(512),
      })
    )
    .min(1)
    .max(1000),
})

// The general acceptance endpoint covers every task of the same dimensions.
// Channel exports must update only the explicitly selected and validated task IDs.
export async function POST(req: Request) {
  const input = payload.safeParse(await req.json().catch(() => null))
  if (!input.success) return NextResponse.json({ error: '无效的成品信息' }, { status: 400 })
  const { batchId, files } = input.data
  const ids = files.map((f) => f.taskId)
  if (new Set(ids).size !== files.length) {
    return NextResponse.json({ error: '任务重复，请刷新批次' }, { status: 400 })
  }
  try {
    const result = await db.$transaction(async (tx) => {
      const tasks = await tx.taskItem.findMany({ where: { batchId, id: { in: ids } } })
      const accepted: typeof files = []
      for (const file of files) {
        const task = tasks.find((t) => t.id === file.taskId)
        if (
          !task ||
          task.specWidth !== file.width ||
          task.specHeight !== file.height ||
          categorizeAssetSize(task.specName, task.specWidth, task.specHeight) !== '横幅' ||
          !allowedFormats(task.specFormat).includes(file.format) ||
          !file.fileName.toLowerCase().endsWith('.' + file.format) ||
          (task.specMaxSize > 0 && file.bytes > task.specMaxSize * 1024)
        ) {
          return { error: '批次、规格或文件大小不匹配，请刷新后重试' }
        }
        if (task.status !== '已完成') accepted.push(file)
      }
      if (!accepted.length) return { count: 0 }
      await tx.taskItem.updateMany({
        where: { batchId, id: { in: accepted.map((f) => f.taskId) } },
        data: { status: '已完成' },
      })
      await tx.acceptanceResult.createMany({
        data: accepted.map((f) => ({
          batchId,
          taskItemId: f.taskId,
          fileName: f.fileName,
          fileWidth: f.width,
          fileHeight: f.height,
          fileFormat: f.format.toUpperCase(),
          fileSize: Math.ceil(f.bytes / 1024),
          severity: 'ignore',
          message: 'Banner 渠道任务规格核对通过',
        })),
      })
      await tx.activityLog.create({
        data: {
          batchId,
          action: 'acceptance',
          target: 'Banner 母版工作台',
          detail: `提交验收并完成 ${accepted.length} 个渠道任务`,
          meta: JSON.stringify({ pass: accepted.length, normal: 0, critical: 0, taskIds: accepted.map((f) => f.taskId) }),
        },
      })
      return { count: accepted.length }
    })
    return NextResponse.json(result, { status: 'error' in result ? 409 : 200 })
  } catch {
    return NextResponse.json({ error: '未能保存验收结果，请稍后重试' }, { status: 500 })
  }
}
