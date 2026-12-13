import type { LoadedSkin, NoteSkin, Skin, SkinDiagnosis } from '@cytoid/notes'
import type { OfficialSkinDefinition } from '~/utils/official-skins'
import { compileSkin, diagnoseSkin, loadSkinResources } from '@cytoid/notes'
import { designs as flatDesigns, flatSkin } from '@cytoid/skin-flat'
import JSZip from 'jszip'
import { computed, ref, shallowRef } from 'vue'
import { OFFICIAL_SKINS } from '~/utils/official-skins'

export interface SkinAssetInfo {
  path: string
  bytes: number
  width: number
  height: number
  dataURL: string
}

export interface SkinEntry {
  key: string
  id: string
  name: string
  source: 'official' | 'custom'
  originLabel: string
  tagline?: string
  description?: string
  author?: string
  version?: string
  tags?: string[]
  rawJson: unknown
  document: Skin | null
  loaded: LoadedSkin | null
  compiled: NoteSkin | null
  diagnosis: SkinDiagnosis
  assets: SkinAssetInfo[]
  totalAssetBytes: number
  rawFiles?: Map<string, Uint8Array>
  dirHandle?: FileSystemDirectoryHandle
  dirSignature?: string
  loadedAt: number
}

function scheduleDispose(loaded: LoadedSkin | null | undefined) {
  if (!loaded)
    return
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(() => loaded.dispose()))
  }
  else {
    setTimeout(() => loaded.dispose(), 50)
  }
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^\.\//, '')
}

/** `meta` is an opaque JSON object (PR #110 `SkinJson.cs`), so every read is narrowed by hand. */
function metaRecord(meta: unknown): Record<string, unknown> | undefined {
  return meta && typeof meta === 'object' && !Array.isArray(meta) ? meta as Record<string, unknown> : undefined
}

function metaString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function metaTags(value: unknown): string[] | undefined {
  if (!Array.isArray(value))
    return undefined
  const tags = value.filter((tag): tag is string => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean)
  return tags.length > 0 ? tags : undefined
}

/** Registry entry whose built-in skin is synchronously importable. */
type AvailableOfficialSkin = OfficialSkinDefinition & {
  builtin: NonNullable<OfficialSkinDefinition['builtin']>
}

function hasBuiltin(def: OfficialSkinDefinition): def is AvailableOfficialSkin {
  return def.status === 'available' && def.builtin != null
}

function makeOfficialEntry(def: AvailableOfficialSkin): SkinEntry {
  const { document, compiled } = def.builtin
  return {
    key: `official:${def.id}`,
    id: document.id,
    name: document.name,
    source: 'official',
    originLabel: 'Official · Built-in',
    tagline: def.tagline,
    description: def.description,
    author: def.author,
    version: metaString(metaRecord(document.meta)?.version),
    tags: def.tags,
    rawJson: document,
    document,
    loaded: null,
    compiled,
    diagnosis: diagnoseSkin(document, { fallback: false }),
    assets: [],
    totalAssetBytes: 0,
    loadedAt: 0,
  }
}

function findSkinJsonPath(paths: string[]): string | null {
  const clean = paths
    .map(normalizePath)
    .filter(p => !p.startsWith('__MACOSX/') && !p.split('/').some(seg => seg.startsWith('.')))
  const exactRoot = clean.find(p => p.toLowerCase() === 'skin.json')
  if (exactRoot)
    return exactRoot
  const rootSkinJson = clean.find(p => !p.includes('/') && p.toLowerCase().endsWith('.skin.json'))
  if (rootSkinJson)
    return rootSkinJson
  const nestedExact = clean.find(p => p.toLowerCase().endsWith('/skin.json'))
  if (nestedExact)
    return nestedExact
  const nestedSkin = clean.find(p => p.toLowerCase().endsWith('.skin.json'))
  if (nestedSkin)
    return nestedSkin
  const anyJson = clean.find(p => p.toLowerCase().endsWith('.json'))
  return anyJson ?? null
}

function extractAssets(loaded: LoadedSkin, byteSizes: Map<string, number>): { assets: SkinAssetInfo[], totalAssetBytes: number } {
  const assets: SkinAssetInfo[] = []
  let totalAssetBytes = 0
  for (const [path, image] of loaded.images.entries()) {
    let bytes = byteSizes.get(path)
    if (bytes === undefined && image.src.startsWith('data:')) {
      const comma = image.src.indexOf(',')
      bytes = comma >= 0 ? Math.floor((image.src.length - comma - 1) * 0.75) : 0
    }
    const size = bytes ?? 0
    totalAssetBytes += size
    assets.push({
      path,
      bytes: size,
      width: image.width,
      height: image.height,
      dataURL: image.src,
    })
  }
  assets.sort((a, b) => a.path.localeCompare(b.path))
  return { assets, totalAssetBytes }
}

const initialOfficialEntries = OFFICIAL_SKINS.filter(hasBuiltin).map(makeOfficialEntry)

/** Official Flat stays the default skin and the fallback target for invalid custom skins. */
export const DEFAULT_OFFICIAL_SKIN_KEY = 'official:flat'

export const skinEntries = shallowRef<SkinEntry[]>(initialOfficialEntries)
export const activeSkinKey = ref<string>(DEFAULT_OFFICIAL_SKIN_KEY)
export const fallbackToFlat = ref<boolean>(true)
export const skinLoading = ref<boolean>(false)
export const skinLoadError = ref<string>('')
export const watchingDirectory = ref<boolean>(false)

export const activeSkinEntry = computed<SkinEntry>(() =>
  skinEntries.value.find(e => e.key === activeSkinKey.value) ?? skinEntries.value[0]!,
)

/** Always resolves to a renderable NoteSkin (falls back to official Flat when an invalid custom skin is being inspected). */
export const activeSkin = computed<NoteSkin>(() => activeSkinEntry.value.compiled ?? flatDesigns)

export const officialSkin = flatDesigns
export const officialSkinDocument = flatSkin

export const isCustomSkinActive = computed(() => activeSkinEntry.value.source === 'custom')
export const customSkinEntries = computed(() => skinEntries.value.filter(e => e.source === 'custom'))
export const officialSkinEntries = computed(() => skinEntries.value.filter(e => e.source === 'official'))

function upsertEntry(entry: SkinEntry, select = true) {
  const existing = skinEntries.value.find(e => e.key === entry.key)
  if (existing && existing.loaded && existing.loaded !== entry.loaded)
    scheduleDispose(existing.loaded)
  const next = existing
    ? skinEntries.value.map(e => (e.key === entry.key ? entry : e))
    : [...skinEntries.value, entry]
  skinEntries.value = next
  if (select)
    activeSkinKey.value = entry.key
}

export function selectSkin(key: string) {
  if (skinEntries.value.some(e => e.key === key))
    activeSkinKey.value = key
}

export function removeCustomSkin(key: string) {
  const target = skinEntries.value.find(e => e.key === key)
  if (!target || target.source !== 'custom')
    return
  if (activeSkinKey.value === key)
    activeSkinKey.value = DEFAULT_OFFICIAL_SKIN_KEY
  skinEntries.value = skinEntries.value.filter(e => e.key !== key)
  scheduleDispose(target.loaded)
}

export function setFallbackToFlat(enabled: boolean) {
  fallbackToFlat.value = enabled
  // Re-diagnose and recompile all custom entries against the updated fallback setting,
  // preserving any prior image/resource loading errors so broken skins stay invalid.
  skinEntries.value = skinEntries.value.map((entry) => {
    if (entry.source !== 'custom')
      return entry
    const resourceErrors = entry.diagnosis.errors.filter(e => e.code === 'resource')
    const baseDiagnosis = diagnoseSkin(entry.rawJson, { fallback: enabled })
    const diagnosis: SkinDiagnosis = resourceErrors.length > 0
      ? {
          ...baseDiagnosis,
          valid: false,
          errors: [...baseDiagnosis.errors, ...resourceErrors],
        }
      : baseDiagnosis
    let compiled: NoteSkin | null = null
    if (diagnosis.valid && entry.loaded) {
      try {
        compiled = compileSkin(entry.loaded, enabled ? flatDesigns : undefined)
      }
      catch {
        compiled = null
      }
    }
    else if (diagnosis.valid && entry.document && baseDiagnosis.stats.imagePaths.length === 0) {
      try {
        compiled = compileSkin(entry.document, enabled ? flatDesigns : undefined)
      }
      catch {
        compiled = null
      }
    }
    return { ...entry, diagnosis, compiled }
  })
}

interface BuildEntryParams {
  key?: string
  rawJson: unknown
  source: 'official' | 'custom'
  originLabel: string
  fallbackName: string
  resolve?: (path: string) => Promise<Uint8Array>
  baseURL?: string | URL
  rawFiles?: Map<string, Uint8Array>
  dirHandle?: FileSystemDirectoryHandle
  dirSignature?: string
}

async function buildSkinEntry(params: BuildEntryParams): Promise<SkinEntry> {
  const diagnosis = diagnoseSkin(params.rawJson, { fallback: fallbackToFlat.value })
  const doc = diagnosis.skin
  const byteSizes = new Map<string, number>()

  let loaded: LoadedSkin | null = null
  let compiled: NoteSkin | null = null
  let resourceError: string | null = null

  if (doc && !diagnosis.errors.some(e => e.code !== 'missing-required-slots' && e.code !== 'missing-feedback-slots')) {
    try {
      loaded = await loadSkinResources(doc, {
        baseURL: params.baseURL,
        resolve: params.resolve
          ? async (path) => {
            const bytes = await params.resolve!(path)
            byteSizes.set(path, bytes.byteLength)
            return bytes
          }
          : undefined,
      })
      if (diagnosis.valid) {
        compiled = compileSkin(loaded, fallbackToFlat.value ? flatDesigns : undefined)
      }
    }
    catch (err) {
      resourceError = err instanceof Error ? err.message : String(err)
      if (loaded) {
        loaded.dispose()
        loaded = null
      }
    }
  }

  const finalDiagnosis: SkinDiagnosis = resourceError
    ? {
        ...diagnosis,
        valid: false,
        errors: [
          ...diagnosis.errors,
          { code: 'resource', severity: 'error', message: resourceError },
        ],
      }
    : diagnosis

  const { assets, totalAssetBytes } = loaded
    ? extractAssets(loaded, byteSizes)
    : { assets: [], totalAssetBytes: 0 }

  const rawObj = params.rawJson && typeof params.rawJson === 'object' ? params.rawJson as Record<string, unknown> : null
  const id = doc?.id ?? (typeof rawObj?.id === 'string' ? rawObj.id : params.fallbackName.replace(/\.[^.]+$/, ''))
  const name = doc?.name ?? (typeof rawObj?.name === 'string' ? rawObj.name : params.fallbackName)
  const key = params.key ?? (params.source === 'official' ? `official:${id}` : `custom:${id}:${Date.now().toString(36)}`)
  const meta = metaRecord(doc?.meta)

  return {
    key,
    id,
    name,
    source: params.source,
    originLabel: params.originLabel,
    description: metaString(meta?.description),
    author: metaString(meta?.author),
    version: metaString(meta?.version),
    tags: metaTags(meta?.tags),
    rawJson: params.rawJson,
    document: doc,
    loaded,
    compiled,
    diagnosis: finalDiagnosis,
    assets,
    totalAssetBytes,
    rawFiles: params.rawFiles,
    dirHandle: params.dirHandle,
    dirSignature: params.dirSignature,
    loadedAt: Date.now(),
  }
}

export async function importSkinFromJsonText(text: string, filename = 'custom.skin.json', options?: { key?: string, originLabel?: string }): Promise<SkinEntry> {
  skinLoading.value = true
  skinLoadError.value = ''
  try {
    let rawJson: unknown
    try {
      rawJson = JSON.parse(text)
    }
    catch (err) {
      throw new Error(`Invalid JSON in ${filename}: ${err instanceof Error ? err.message : String(err)}`)
    }
    const rawFiles = new Map<string, Uint8Array>([['skin.json', new TextEncoder().encode(text)]])
    const entry = await buildSkinEntry({
      key: options?.key,
      rawJson,
      source: 'custom',
      originLabel: options?.originLabel ?? `JSON · ${filename}`,
      fallbackName: filename,
      rawFiles,
    })
    upsertEntry(entry, true)
    return entry
  }
  catch (err) {
    skinLoadError.value = err instanceof Error ? err.message : String(err)
    throw err
  }
  finally {
    skinLoading.value = false
  }
}

export async function importSkinFromZip(file: Blob, filename = 'skin.cytoidskin', options?: { key?: string, originLabel?: string }): Promise<SkinEntry> {
  skinLoading.value = true
  skinLoadError.value = ''
  try {
    const zip = await JSZip.loadAsync(file)
    const filePaths = Object.values(zip.files)
      .filter(f => !f.dir)
      .map(f => f.name)

    const skinPath = findSkinJsonPath(filePaths)
    if (!skinPath)
      throw new Error('No skin.json found in archive.')

    const slash = skinPath.lastIndexOf('/')
    const prefix = slash >= 0 ? skinPath.slice(0, slash + 1) : ''

    const lookup = new Map<string, JSZip.JSZipObject>()
    for (const obj of Object.values(zip.files)) {
      if (obj.dir)
        continue
      const norm = normalizePath(obj.name)
      if (prefix && !norm.startsWith(prefix))
        continue
      const rel = prefix ? norm.slice(prefix.length) : norm
      lookup.set(rel, obj)
    }

    const skinObj = lookup.get(prefix ? skinPath.slice(prefix.length) : skinPath)
    if (!skinObj)
      throw new Error(`Unable to read ${skinPath} from archive.`)

    const text = await skinObj.async('string')
    let rawJson: unknown
    try {
      rawJson = JSON.parse(text)
    }
    catch (err) {
      throw new Error(`Invalid JSON in ${skinPath}: ${err instanceof Error ? err.message : String(err)}`)
    }

    const rawFiles = new Map<string, Uint8Array>()
    rawFiles.set('skin.json', new TextEncoder().encode(text))

    const entry = await buildSkinEntry({
      key: options?.key,
      rawJson,
      source: 'custom',
      originLabel: options?.originLabel ?? `Package · ${filename}`,
      fallbackName: filename,
      rawFiles,
      resolve: async (relPath) => {
        const normalized = normalizePath(relPath)
        const target = lookup.get(normalized)
        if (!target)
          throw new Error(`Image "${relPath}" not found inside ${filename}`)
        const bytes = await target.async('uint8array')
        rawFiles.set(normalized, bytes)
        return bytes
      },
    })
    upsertEntry(entry, true)
    return entry
  }
  catch (err) {
    skinLoadError.value = err instanceof Error ? err.message : String(err)
    throw err
  }
  finally {
    skinLoading.value = false
  }
}

export async function importSkinFromFile(file: File): Promise<SkinEntry> {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.json'))
    return importSkinFromJsonText(await file.text(), file.name)
  return importSkinFromZip(file, file.name)
}

export async function importSkinFromFileList(files: FileList | File[], folderName = 'Local folder'): Promise<SkinEntry> {
  skinLoading.value = true
  skinLoadError.value = ''
  try {
    const list = Array.from(files)
    if (list.length === 0)
      throw new Error('No files selected.')
    if (list.length === 1 && !list[0]!.webkitRelativePath)
      return await importSkinFromFile(list[0]!)

    const withPaths = list.map(f => ({
      file: f,
      path: normalizePath(f.webkitRelativePath || f.name),
    }))
    const skinPath = findSkinJsonPath(withPaths.map(x => x.path))
    if (!skinPath)
      throw new Error('No skin.json found in selected folder.')

    const slash = skinPath.lastIndexOf('/')
    const prefix = slash >= 0 ? skinPath.slice(0, slash + 1) : ''
    const byRel = new Map<string, File>()
    for (const item of withPaths) {
      if (prefix && !item.path.startsWith(prefix))
        continue
      byRel.set(prefix ? item.path.slice(prefix.length) : item.path, item.file)
    }

    const skinFile = byRel.get(prefix ? skinPath.slice(prefix.length) : skinPath)!
    const text = await skinFile.text()
    let rawJson: unknown
    try {
      rawJson = JSON.parse(text)
    }
    catch (err) {
      throw new Error(`Invalid JSON in ${skinPath}: ${err instanceof Error ? err.message : String(err)}`)
    }

    const rawFiles = new Map<string, Uint8Array>([['skin.json', new TextEncoder().encode(text)]])
    const labelName = prefix ? prefix.replace(/\/$/, '').split('/').pop() || folderName : folderName
    const entry = await buildSkinEntry({
      rawJson,
      source: 'custom',
      originLabel: `Folder · ${labelName}`,
      fallbackName: labelName,
      rawFiles,
      resolve: async (relPath) => {
        const normalized = normalizePath(relPath)
        const target = byRel.get(normalized)
        if (!target)
          throw new Error(`Image "${relPath}" not found in folder "${labelName}"`)
        const bytes = new Uint8Array(await target.arrayBuffer())
        rawFiles.set(normalized, bytes)
        return bytes
      },
    })
    upsertEntry(entry, true)
    return entry
  }
  catch (err) {
    skinLoadError.value = err instanceof Error ? err.message : String(err)
    throw err
  }
  finally {
    skinLoading.value = false
  }
}

async function readDirectoryFiles(dir: FileSystemDirectoryHandle, prefix = ''): Promise<Map<string, File>> {
  const result = new Map<string, File>()
  for await (const [name, handle] of (dir as unknown as AsyncIterable<[string, FileSystemHandle]>)) {
    if (name.startsWith('.') || name === '__MACOSX')
      continue
    const rel = prefix ? `${prefix}/${name}` : name
    if (handle.kind === 'file') {
      result.set(rel, await (handle as FileSystemFileHandle).getFile())
    }
    else if (handle.kind === 'directory') {
      const sub = await readDirectoryFiles(handle as FileSystemDirectoryHandle, rel)
      for (const [k, v] of sub)
        result.set(k, v)
    }
  }
  return result
}

function directorySignature(files: Map<string, File>): string {
  return [...files.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, f]) => `${path}:${f.size}:${f.lastModified}`)
    .join('|')
}

export function supportsDirectoryPicker(): boolean {
  return import.meta.client && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
}

export async function importSkinFromDirectoryPicker(): Promise<SkinEntry | null> {
  if (!supportsDirectoryPicker())
    throw new Error('Directory picker is not supported in this browser.')
  const picker = (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker
  let handle: FileSystemDirectoryHandle
  try {
    handle = await picker()
  }
  catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError')
      return null
    throw err
  }
  return loadFromDirectoryHandle(handle)
}

export async function loadFromDirectoryHandle(handle: FileSystemDirectoryHandle, existingKey?: string): Promise<SkinEntry> {
  skinLoading.value = true
  skinLoadError.value = ''
  try {
    const files = await readDirectoryFiles(handle)
    const skinPath = findSkinJsonPath([...files.keys()])
    if (!skinPath)
      throw new Error(`No skin.json found in "${handle.name}".`)

    const slash = skinPath.lastIndexOf('/')
    const prefix = slash >= 0 ? skinPath.slice(0, slash + 1) : ''
    const byRel = new Map<string, File>()
    for (const [path, file] of files) {
      if (prefix && !path.startsWith(prefix))
        continue
      byRel.set(prefix ? path.slice(prefix.length) : path, file)
    }

    const skinFile = byRel.get(prefix ? skinPath.slice(prefix.length) : skinPath)!
    const text = await skinFile.text()
    let rawJson: unknown
    try {
      rawJson = JSON.parse(text)
    }
    catch (err) {
      throw new Error(`Invalid JSON in ${skinPath}: ${err instanceof Error ? err.message : String(err)}`)
    }

    const rawFiles = new Map<string, Uint8Array>([['skin.json', new TextEncoder().encode(text)]])
    const entry = await buildSkinEntry({
      key: existingKey,
      rawJson,
      source: 'custom',
      originLabel: `Live Folder · ${handle.name}`,
      fallbackName: handle.name,
      rawFiles,
      dirHandle: handle,
      dirSignature: directorySignature(files),
      resolve: async (relPath) => {
        const normalized = normalizePath(relPath)
        const target = byRel.get(normalized)
        if (!target)
          throw new Error(`Image "${relPath}" not found in "${handle.name}"`)
        const bytes = new Uint8Array(await target.arrayBuffer())
        rawFiles.set(normalized, bytes)
        return bytes
      },
    })
    upsertEntry(entry, true)
    return entry
  }
  catch (err) {
    skinLoadError.value = err instanceof Error ? err.message : String(err)
    throw err
  }
  finally {
    skinLoading.value = false
  }
}

export async function reloadActiveDirectorySkin(): Promise<boolean> {
  const entry = activeSkinEntry.value
  if (!entry.dirHandle)
    return false
  await loadFromDirectoryHandle(entry.dirHandle, entry.key)
  return true
}

let watchTimer: number | null = null

export function setDirectoryWatch(enabled: boolean) {
  watchingDirectory.value = enabled
  if (watchTimer != null) {
    window.clearInterval(watchTimer)
    watchTimer = null
  }
  if (!enabled || !import.meta.client)
    return
  watchTimer = window.setInterval(async () => {
    const entry = activeSkinEntry.value
    if (!entry.dirHandle || skinLoading.value)
      return
    try {
      const files = await readDirectoryFiles(entry.dirHandle)
      const sig = directorySignature(files)
      if (sig !== entry.dirSignature)
        await loadFromDirectoryHandle(entry.dirHandle, entry.key)
    }
    catch {
      // Ignore transient read errors while user is saving files.
    }
  }, 1200)
}

export async function importSkinFromUrl(url: string): Promise<SkinEntry> {
  skinLoading.value = true
  skinLoadError.value = ''
  try {
    const resolved = new URL(url, import.meta.client ? window.location.href : 'http://localhost')
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:')
      throw new Error('Only http:// and https:// skin URLs are supported.')
    const res = await fetch(resolved)
    if (!res.ok)
      throw new Error(`Failed to fetch skin (${res.status} ${res.statusText})`)
    const lowerPath = resolved.pathname.toLowerCase()
    const contentType = res.headers.get('content-type') || ''
    if (lowerPath.endsWith('.zip') || lowerPath.endsWith('.cytoidskin') || contentType.includes('zip')) {
      const blob = await res.blob()
      const name = resolved.pathname.split('/').pop() || 'remote.cytoidskin'
      return await importSkinFromZip(blob, name, { originLabel: `URL · ${resolved.host}` })
    }
    const text = await res.text()
    let rawJson: unknown
    try {
      rawJson = JSON.parse(text)
    }
    catch (err) {
      throw new Error(`Invalid JSON from URL: ${err instanceof Error ? err.message : String(err)}`)
    }
    const entry = await buildSkinEntry({
      rawJson,
      source: 'custom',
      originLabel: `URL · ${resolved.host}`,
      fallbackName: resolved.pathname.split('/').pop() || 'remote.skin.json',
      baseURL: resolved,
    })
    upsertEntry(entry, true)
    return entry
  }
  catch (err) {
    skinLoadError.value = err instanceof Error ? err.message : String(err)
    throw err
  }
  finally {
    skinLoading.value = false
  }
}

export async function exportSkinAsPackage(entry: SkinEntry): Promise<Blob> {
  const zip = new JSZip()
  if (entry.rawFiles && entry.rawFiles.size > 0) {
    for (const [path, bytes] of entry.rawFiles.entries())
      zip.file(path, bytes)
  }
  else {
    zip.file('skin.json', `${JSON.stringify(entry.document ?? entry.rawJson, null, 2)}\n`)
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
