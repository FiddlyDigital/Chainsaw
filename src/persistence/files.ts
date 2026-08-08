/**
 * Reading and writing the project file.
 *
 * A project is one `.chainsaw.json` document — readable, diffable, and the same
 * bytes whether it came from the file picker or a download. Where the File
 * System Access API exists it is used so that Save writes back to the file the
 * performer opened; everywhere else it falls back to a download and a file
 * input, which works in every browser.
 */
import type { Project } from '../model/types'
import { migrate } from '../model/migrate'
import { formatErrors, validateProject } from '../model/validate'
import { BUNDLE_EXTENSION, isBundle, parseBundle, serializeBundle, type ParsedBundle } from './bundle'
import type { PaletteEntry } from './palette'

export const FILE_EXTENSION = '.chainsaw.json'

interface PickerWindow {
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>
  showOpenFilePicker?: (options: unknown) => Promise<FileSystemFileHandle[]>
}

export function hasFileSystemAccess(): boolean {
  const picker = globalThis as unknown as PickerWindow
  return typeof picker.showSaveFilePicker === 'function' && typeof picker.showOpenFilePicker === 'function'
}

/** Two-space JSON with a trailing newline, so `git diff` stays legible. */
export function serialize(project: Project): string {
  return `${JSON.stringify(project, null, 2)}\n`
}

export interface ParsedProject {
  project: Project
  /** What the file carried that this version cannot, for the caller to report. */
  dropped: string[]
  /** Sounds that travelled with the project, when it came as a bundle. */
  sounds?: ParsedBundle['sounds']
}

/**
 * Read a project file, whether it is a bare document or a bundle.
 *
 * Told apart by the document itself rather than by its name: a bundle carries
 * a `kind`, and anything without one is the plain project format it has always
 * been. So a file renamed on the way through a chat app still opens.
 */
export function parse(text: string): ParsedProject {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new Error(`not valid JSON: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
  if (isBundle(value)) {
    const { project, sounds } = parseBundle(value)
    return { project, dropped: [], sounds }
  }
  // Before validation, not after: the schema is closed, so a field this
  // version has dropped makes the whole file invalid rather than being ignored.
  const { document, dropped } = migrate(value)
  const result = validateProject(document)
  if (!result.ok) throw new Error(`not a valid Chainsaw project:\n${formatErrors(result.errors)}`)
  return { project: document as Project, dropped }
}

function fileName(project: Project): string {
  const safe = project.meta.name.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'untitled'
  return `${safe}${FILE_EXTENSION}`
}

const pickerOptions = (project: Project) => ({
  suggestedName: fileName(project),
  types: [{ description: 'Chainsaw project', accept: { 'application/json': ['.json'] } }],
})

/** Ask for a location and write there. Returns the handle for later plain saves. */
export async function saveAs(project: Project): Promise<FileSystemFileHandle | null> {
  const picker = globalThis as unknown as PickerWindow
  if (picker.showSaveFilePicker) {
    const handle = await picker.showSaveFilePicker(pickerOptions(project))
    await writeTo(handle, project)
    return handle
  }
  download(project)
  return null
}

export async function writeTo(handle: FileSystemFileHandle, project: Project): Promise<void> {
  const writable = await handle.createWritable()
  await writable.write(serialize(project))
  await writable.close()
}

export function download(project: Project): void {
  save(serialize(project), fileName(project))
}

function save(text: string, name: string): void {
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

/**
 * Write the project and the sounds it names as one file.
 *
 * A download rather than the file picker: a bundle is a thing you hand to
 * somebody, not a thing you keep saving over. Saving stays the plain document,
 * which is small, diffable, and what the autosave and the file handle expect.
 */
export async function downloadBundle(project: Project, sounds: PaletteEntry[]): Promise<void> {
  const text = await serializeBundle(project, sounds)
  save(text, `${fileName(project).replace(FILE_EXTENSION, '')}${BUNDLE_EXTENSION}`)
}

export interface OpenedProject extends ParsedProject {
  handle: FileSystemFileHandle | null
}

/** Open via the picker where available, otherwise via a transient file input. */
export async function openProject(): Promise<OpenedProject | null> {
  const picker = globalThis as unknown as PickerWindow
  if (picker.showOpenFilePicker) {
    const [handle] = await picker.showOpenFilePicker({
      multiple: false,
      types: [{ description: 'Chainsaw project', accept: { 'application/json': ['.json'] } }],
    })
    if (!handle) return null
    const file = await handle.getFile()
    return { ...parse(await file.text()), handle }
  }
  const file = await pickFile()
  if (!file) return null
  return { ...parse(await file.text()), handle: null }
}

function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true })
    input.addEventListener('cancel', () => resolve(null), { once: true })
    input.click()
  })
}
