import { MASTER_GROUPS, findMasterGroupForTargetSize, type MasterGroup } from './banner-master-groups'
import { alignment, cropRect, clippedRegions, type Region, type Position } from './banner-geometry'
import {
  sanitizeName,
  getUniquePath,
  type BannerSource,
  type BannerCropSettings,
  type OutputFormat,
} from './banner-crop-engine'

export interface BannerTask {
  id: string
  specChannel: string
  specName: string
  specWidth: number
  specHeight: number
  specFormat: string
  specMaxSize: number
  suggestedFileName: string
  status: string
}

export type BannerBatch = { id: string; gameName: string; batchName: string; tasks: BannerTask[] }
export interface Target {
  id: string
  key: string
  width: number
  height: number
  group: MasterGroup
  task?: BannerTask
}

export const standardTargets: Target[] = MASTER_GROUPS.flatMap((group) =>
  group.sizes.map((key) => {
    const [width, height] = key.split('x').map(Number)
    return { id: key, key, width, height, group }
  })
)

export function targetFromTask(task: BannerTask): Target {
  const { specWidth: width, specHeight: height } = task
  return {
    id: task.id,
    key: `${width}x${height}`,
    width,
    height,
    task,
    group: findMasterGroupForTargetSize(width, height),
  }
}

export interface Edit {
  sourceId?: string
  position?: Position
  reviewed?: string
}
export type Product = { signature: string; blob: Blob; sourceId: string }
export interface Project {
  regions?: Record<string, Region[]>
  sources: BannerSource[]
  settings: BannerCropSettings
  edits: Record<string, Edit>
  products: Record<string, Product>
  channels: string[]
}
export const emptyProject: Project = {
  sources: [],
  products: {},
  edits: {},
  channels: [],
  settings: {
    cropMode: 'cover',
    focalPoint: 'center',
    outputFormat: 'jpg',
    quality: 92,
    backgroundColor: '#000000',
    maxKB: 0,
  },
}

export function allowedFormats(spec: string) {
  return [
    ...new Set((spec.toLowerCase().match(/\b(?:png|jpe?g|webp)\b/g) || []).map((s) => (s === 'jpeg' ? 'jpg' : s))),
  ] as OutputFormat[]
}

export function planTarget(target: Target, project: Project, original?: BannerSource) {
  const edit = project.edits[target.id]
  const source = project.sources.find((s) => s.id === edit?.sourceId) ?? original
  const formats = target.task ? allowedFormats(target.task.specFormat) : []
  const settings = { ...project.settings, position: edit?.position ?? alignment(project.settings.focalPoint) }
  if (formats.length && !formats.includes(settings.outputFormat)) settings.outputFormat = formats[0]
  const limit = target.task?.specMaxSize || 0
  if (limit > 0) settings.maxKB = Math.min(limit, settings.maxKB || limit)
  const signature = JSON.stringify([source?.id, target.key, settings])
  const product = project.products[target.id]
  const rect = source && cropRect(source, target, settings.position)
  const cover = settings.cropMode === 'cover'
  const scale =
    source && rect ? (cover ? rect.scale : Math.min(target.width / source.width, target.height / source.height)) : 0
  const loss = rect?.loss ?? 0
  const regions = source && project.regions?.[source.id]
  const clipped = cover && source && rect && regions ? clippedRegions(source, rect, regions) : []
  const reviewKey = JSON.stringify([signature, regions])
  const reviewed = edit?.reviewed === reviewKey
  const risk = source && !reviewed && (loss > 0.03 || scale > 1.000001 || clipped.length > 0)
  let candidate: BannerSource | undefined
  if (cover && loss > 0.08 && !reviewed && !edit?.position) {
    let best = 0.08
    for (const item of project.sources) {
      const alternate = cropRect(item, target, settings.position)
      if (alternate.scale <= 1 && alternate.loss <= best) {
        best = alternate.loss
        candidate = item
      }
    }
  }
  const error =
    target.task && !formats.length
      ? '不支持渠道格式 ' + target.task.specFormat
      : target.width <= 0 || target.height <= 0 || target.width * target.height > 40000000
        ? '请检查目标尺寸'
        : ''
  const blob = !error && product?.signature === signature ? product.blob : undefined
  return {
    ...target,
    regions,
    clipped,
    reviewKey,
    settings,
    source,
    original,
    signature,
    blob,
    rect,
    loss,
    scale,
    risk,
    reviewed,
    candidate,
    error,
  }
}

export type Plan = ReturnType<typeof planTarget>

export function outputPath(item: Plan, used: Set<string>) {
  const ext = item.settings.outputFormat
  if (!item.task) return item.key + '.' + ext
  const folder = sanitizeName(item.task.specChannel).replace(/^\.+$/, '_')
  const base = item.task.suggestedFileName.replace(/\.[^.]+$/, '').replace(/_待制作$/, '') || item.key
  return getUniquePath(folder + '/' + sanitizeName(base) + '.' + ext, used)
}
