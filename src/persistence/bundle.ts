/**
 * A project and the sounds it needs, in one file.
 *
 * A `.chainsaw.json` names sounds; the palette that holds them is device-local.
 * That is right for a library — nobody wants a hundred megabytes of drum
 * samples in every project file — and wrong for handing a piece to someone
 * else, where the names resolve to nothing and the set plays silence.
 *
 * So a bundle is the same document with the sounds it actually names carried
 * alongside it, base64 in JSON. Base64 rather than a zip because it needs no
 * dependency, opens in a text editor, and round-trips through everything that
 * already handles the project file — at the cost of a third more bytes, which
 * for a hand-off is the cheaper side of the trade.
 *
 * Only the sounds the project *names* travel. A bundle is a piece of music, not
 * a backup of somebody's sample library.
 */
import type { Project } from '../model/types'
import { migrate } from '../model/migrate'
import { formatErrors, validateProject } from '../model/validate'
import type { PaletteEntry } from './palette'

export const BUNDLE_EXTENSION = '.chainsawbundle.json'
export const BUNDLE_KIND = 'chainsaw.bundle.v1'

export interface BundleSound {
  name: string
  /** The blob's MIME type, so it decodes back into the same kind of file. */
  type: string
  /** base64, without a data: prefix. */
  data: string
}

export interface Bundle {
  kind: typeof BUNDLE_KIND
  project: Project
  sounds: BundleSound[]
}

/** Whether a parsed JSON document is a bundle rather than a bare project. */
export function isBundle(value: unknown): value is Bundle {
  return typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === BUNDLE_KIND
}

/**
 * base64 for a blob's bytes.
 *
 * In chunks: `String.fromCharCode(...bytes)` on a whole megabyte-sized sample
 * overflows the argument limit and throws, which is exactly the size a bundle
 * is made of.
 */
export async function encodeBlob(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

export function decodeBlob(sound: BundleSound): Blob {
  const binary = atob(sound.data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: sound.type || 'application/octet-stream' })
}

/** The palette entries a project names, which are the ones worth carrying. */
export function soundsToBundle(entries: PaletteEntry[], used: Set<string>): PaletteEntry[] {
  return entries.filter((entry) => used.has(entry.name))
}

export async function serializeBundle(project: Project, entries: PaletteEntry[]): Promise<string> {
  const sounds: BundleSound[] = []
  for (const entry of entries) {
    sounds.push({ name: entry.name, type: entry.blob.type, data: await encodeBlob(entry.blob) })
  }
  return `${JSON.stringify({ kind: BUNDLE_KIND, project, sounds } satisfies Bundle, null, 2)}\n`
}

export interface ParsedBundle {
  project: Project
  sounds: { name: string; blob: Blob }[]
}

/**
 * Read a bundle, validating the project inside it exactly as a bare file is
 * validated — a bundle is not a way to smuggle in a document that would
 * otherwise be refused.
 */
export function parseBundle(value: unknown): ParsedBundle {
  if (!isBundle(value)) throw new Error('not a Chainsaw bundle')
  const { document } = migrate((value as Bundle).project)
  const result = validateProject(document)
  if (!result.ok) throw new Error(`the bundle's project is not valid:\n${formatErrors(result.errors)}`)

  const sounds: { name: string; blob: Blob }[] = []
  for (const sound of Array.isArray(value.sounds) ? value.sounds : []) {
    if (typeof sound?.name !== 'string' || typeof sound?.data !== 'string') continue
    try {
      sounds.push({ name: sound.name, blob: decodeBlob(sound) })
    } catch {
      // One unreadable sound should cost that sound, not the whole hand-off:
      // the project still opens, and the missing-sounds warning names it.
    }
  }
  return { project: document as Project, sounds }
}
