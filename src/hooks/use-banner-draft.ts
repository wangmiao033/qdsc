import { useEffect, useRef, useState } from 'react'
import { loadDraft, saveDraft } from '@/lib/banner-drafts'
import { emptyProject, type Project } from '@/lib/banner-project'

export function useBannerDraft(key: string) {
  const [project, setProject] = useState(emptyProject)
  const [undo, setUndo] = useState<Project>()
  const [status, setStatus] = useState('载入中')
  const revision = useRef(0)
  const urls = useRef(new Set<string>())
  const live = useRef(false)

  useEffect(() => {
    let stopped = false
    live.current = true
    const owned = urls.current
    loadDraft(key)
      .then((saved) => {
        if (stopped) return
        const sources = saved.sources.map((source) => {
          const previewUrl = URL.createObjectURL(source.file)
          owned.add(previewUrl)
          return { ...source, previewUrl }
        })
        setProject({ ...saved, sources })
        setStatus(sources.length ? '本机草稿已恢复' : '本机自动保存')
      })
      .catch(() => {
        if (!stopped) setStatus('无法读取本机草稿')
      })
    return () => {
      stopped = true
      live.current = false
      for (const url of owned) URL.revokeObjectURL(url)
      owned.clear()
    }
  }, [key])

  function commit(next: Project, history: 'keep' | 'checkpoint' | 'clear' = 'keep') {
    if (!live.current) return
    const previous = history === 'checkpoint' ? project : history === 'clear' ? undefined : undo
    setUndo(previous)
    const keep = new Set([...next.sources, ...(previous?.sources ?? [])].map((s) => s.previewUrl))
    for (const url of urls.current) {
      if (!keep.has(url)) URL.revokeObjectURL(url)
    }
    urls.current.clear()
    for (const url of keep) urls.current.add(url)
    setProject(next)
    const id = ++revision.current
    setStatus('正在保存…')
    saveDraft(key, next)
      .then(() => {
        if (id === revision.current) setStatus('已保存到本机')
      })
      .catch(() => {
        if (id === revision.current) setStatus('本机保存失败，请先导出')
      })
  }

  useEffect(() => {
    if (!status.includes('失败') && status !== '正在保存…') return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [status])

  function trackUrl(url: string) {
    urls.current.add(url)
  }
  return { project, status, commit, undo, live, trackUrl }
}
