import { type Project, emptyProject } from './banner-project'

// Keep File/Blob values in IndexedDB. Object URLs only live in the current tab.
let database: Promise<IDBDatabase> | undefined
function open() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('qdsc-banner', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('drafts')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }
  return database
}

const volatile = new Map<string, Project>()

export async function loadDraft(key: string) {
  const cached = volatile.get(key)
  if (cached) return cached
  const db = await open()
  return new Promise<Project>((resolve, reject) => {
    const read = db.transaction('drafts').objectStore('drafts').get(key)
    read.onsuccess = () => resolve(read.result || emptyProject)
    read.onerror = () => reject(read.error)
  })
}

export async function saveDraft(key: string, value: Project) {
  const snapshot = { ...value, sources: value.sources.map((s) => ({ ...s, previewUrl: '' })) }
  volatile.set(key, snapshot)
  const db = await open()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('drafts', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    const store = tx.objectStore('drafts')
    if (value === emptyProject) store.delete(key)
    else store.put(snapshot, key)
  })
  if (volatile.get(key) === snapshot) volatile.delete(key)
}
