/**
 * The sound palette: audio files kept in IndexedDB, on this device.
 *
 * Strudel's own `samples()` fetches over the network every time — the map from
 * `github:tidalcycles/dirt-samples` comes from raw.githubusercontent.com, and
 * each hit is a plain `fetch` whose result is cached in a module-level object
 * that a reload throws away. Nothing touches IndexedDB or the Cache API. For an
 * app that installs and runs offline, that means a project sounds different
 * depending on the wifi, and silent on a stage with none.
 *
 * So the bytes live here instead. Whatever route a sound arrives by — a file
 * picker, a drop, an import from a bank — it lands in this store, and playback
 * only ever reads from it. Fetching is something that happens once, when asked
 * for, rather than every time a pattern plays.
 *
 * This is device-local and deliberately **not** part of the project document:
 * it is a library, like the MIDI output preference, not part of the piece. A
 * project refers to a sound by name and finds it here or does not.
 */

export interface PaletteEntry {
  /** The name a pattern uses: `s("kick")`. */
  name: string
  blob: Blob
  /** Bytes, kept alongside so a listing does not have to read every blob. */
  size: number
  /** ISO timestamp, for ordering the palette by when things arrived. */
  added: string
  /** Where it came from, when it did not come from a file picker. */
  source?: string
}

const DB_NAME = 'chainsaw.palette'
const STORE = 'sounds'
const VERSION = 1

let db: Promise<IDBDatabase> | undefined

/** Whether this browser will store a palette at all. */
export function paletteSupported(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openPalette(): Promise<IDBDatabase> {
  db ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: 'name' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('could not open the sound palette'))
    // Private-mode Firefox and a few locked-down browsers block the open
    // indefinitely rather than failing it.
    request.onblocked = () => reject(new Error('the sound palette is open in another tab'))
  })
  return db
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openPalette().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE, mode)
        const request = work(transaction.objectStore(STORE))
        request.onsuccess = () => resolve(request.result)
        // Quota is the one that will actually happen: a bank of samples is
        // tens of megabytes and the browser may simply refuse.
        request.onerror = () => reject(request.error ?? new Error('the sound palette rejected the write'))
        transaction.onabort = () => reject(transaction.error ?? new Error('the sound palette ran out of room'))
      }),
  )
}

/** Every sound in the palette, oldest first. */
export async function listSounds(): Promise<PaletteEntry[]> {
  if (!paletteSupported()) return []
  const all = await run<PaletteEntry[]>('readonly', (store) => store.getAll() as IDBRequest<PaletteEntry[]>)
  return all.sort((a, b) => a.added.localeCompare(b.added) || a.name.localeCompare(b.name))
}

/** Add or replace one sound. Replacing keeps the name and swaps the bytes. */
export async function putSound(entry: Omit<PaletteEntry, 'size' | 'added'> & { added?: string }): Promise<PaletteEntry> {
  const stored: PaletteEntry = {
    ...entry,
    size: entry.blob.size,
    added: entry.added ?? new Date().toISOString(),
  }
  await run('readwrite', (store) => store.put(stored))
  return stored
}

export async function removeSound(name: string): Promise<void> {
  await run('readwrite', (store) => store.delete(name))
}

export async function clearSounds(): Promise<void> {
  await run('readwrite', (store) => store.clear())
}

/**
 * How much room the palette is using, and how much there is.
 *
 * Both numbers come from the browser's estimate for the whole origin rather
 * than from the palette alone, which is the number that decides whether the
 * next import succeeds.
 */
export async function paletteUsage(): Promise<{ used: number; quota: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null
  const { usage, quota } = await navigator.storage.estimate()
  return { used: usage ?? 0, quota: quota ?? 0 }
}
