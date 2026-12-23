'use client'

import { Crop, GitBranch, Layers, Package } from 'lucide-react'
import BannerCropBatchView from '@/components/banner-crop-batch-view'
import BannerMasterPackView from '@/components/banner-master-pack-view'
import BannerMasterWorkbenchView from '@/components/banner-master-workbench-v2-view'
import BannerCropView from '@/components/banner-crop-view'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { BannerBatch } from '@/lib/banner-project'

const modes = [
  ['workbench', Layers, '母版工作台'],
  ['single', Crop, '单张裁剪'],
  ['masterPack', GitBranch, '特殊配对'],
  ['pack', Package, '旧版出包'],
] as const

export default function BannerCropSuiteView(props: { batch?: BannerBatch; initialSize?: string; onRefresh: () => void }) {
  return (
    <Tabs defaultValue="workbench" className="w-full gap-0">
      <TabsList className="h-12 w-full justify-start rounded-none border-0 border-b bg-white px-2 py-0 shadow-none sm:gap-3 sm:px-5">
        {modes.map(([key, Icon, label]) => (
          <TabsTrigger
            key={key}
            value={key}
            className="h-full gap-1.5 rounded-none border-0 border-b-2 border-transparent px-1 text-xs text-slate-500 data-[state=active]:border-indigo-600 data-[state=active]:text-indigo-700 data-[state=active]:shadow-none sm:flex-none sm:px-3 sm:text-sm"
          >
            <Icon className="hidden sm:block" />
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="workbench" forceMount className="data-[state=inactive]:hidden">
        <BannerMasterWorkbenchView key={props.batch?.id || 'local'} {...props} />
      </TabsContent>
      <TabsContent value="single">
        <BannerCropView />
      </TabsContent>
      <TabsContent value="masterPack">
        <BannerMasterPackView />
      </TabsContent>
      <TabsContent value="pack">
        <BannerCropBatchView />
      </TabsContent>
    </Tabs>
  )
}
