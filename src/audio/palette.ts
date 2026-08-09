/**
 * Making the palette playable.
 *
 * Rather than writing a sample player, this hands superdough's own one a set of
 * `blob:` URLs. `samples({ kick: [url] })` registers exactly what a bank loaded
 * from the network registers, so a palette sound gets the whole vocabulary for
 * free — `n` to pick a variant, `speed`, `cut`, `clip`, `begin`/`end`, the ADSR
 * — and `loadBuffer` fetches a `blob:` URL as happily as an https one. The only
 * difference is where the bytes came from, which is the point.
 *
 * The object URLs are this module's to keep and to revoke. They are per
 * document: a reload makes new ones, and the palette in IndexedDB is what
 * survives.
 */
import { samples, soundMap } from '@strudel/webaudio'
import { listSounds, type PaletteEntry } from '../persistence/palette'

/** Live object URLs, by sound name, so a replaced sound can free its old one. */
const urls = new Map<string, string>()

function revoke(name: string): void {
  const url = urls.get(name)
  if (url) {
    URL.revokeObjectURL(url)
    urls.delete(name)
  }
}

/**
 * Register `entries` as playable sounds, replacing anything of the same name.
 *
 * Returns the names registered, which is what the UI shows as available.
 */
export function registerPaletteSounds(entries: PaletteEntry[]): string[] {
  const map: Record<string, string[]> = {}
  for (const entry of entries) {
    revoke(entry.name)
    const url = URL.createObjectURL(entry.blob)
    urls.set(entry.name, url)
    map[entry.name] = [url]
  }
  if (Object.keys(map).length === 0) return []
  // No base URL: these are already absolute `blob:` URLs.
  void samples(map, '')
  return Object.keys(map)
}

/** Read the palette out of IndexedDB and register all of it. */
export async function loadPalette(): Promise<string[]> {
  return registerPaletteSounds(await listSounds())
}

/**
 * Forget one sound's object URL.
 *
 * superdough has no way to *un*-register a sound — its map only grows — so a
 * deleted sound stays callable until the page is reloaded, at which point it is
 * gone from IndexedDB and never registered again. Revoking the URL is what
 * stops it also holding the bytes in memory for the rest of the session.
 */
export function forgetPaletteSound(name: string): void {
  revoke(name)
}

/**
 * Every sound superdough currently answers to.
 *
 * The authoritative list, and the only honest one: it covers the built-in kit,
 * the palette, anything a bank import brought in, and anything the prebake
 * registered — none of which a static list could know. Empty until the audio
 * context has started, because that is when registration happens, so an empty
 * result means "not known yet" rather than "nothing".
 */
export function registeredSounds(): string[] {
  return Object.keys(soundMap.get() ?? {})
}
