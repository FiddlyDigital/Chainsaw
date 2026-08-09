/**
 * Turning a file name into a name a pattern can say.
 *
 * `s("…")` goes through the mini-notation parser, and superdough lowercases a
 * sound's key and replaces whitespace with underscores when it registers it. A
 * sound whose name a pattern cannot write, or that registers under something
 * other than what the palette shows, is a sound nobody can play — so the
 * sanitising happens once, here, on the way in.
 */

/** Names the built-in kit already answers to, which must not be shadowed. */
export const RESERVED = new Set([
  'bd',
  'sd',
  'sn',
  'hh',
  'oh',
  'cp',
  'rim',
  'lt',
  'mt',
  'ht',
  'cr',
  'rd',
  'click',
  'white',
  'pink',
  'brown',
  'sine',
  'square',
  'triangle',
  'sawtooth',
])

/** The name part of a file name, without its extension or its path. */
export function baseName(fileName: string): string {
  return fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')
}

/**
 * A usable sound name for `fileName`, avoiding everything in `taken`.
 *
 * Lowercased, non-word characters collapsed to underscores, and prefixed if it
 * would otherwise start with a digit — `909` is a number to the mini-notation
 * parser, not a word.
 *
 * A name already spoken for gets the next number, and the built-in kit counts
 * as spoken for: dropping in a `bd.wav` must not silence the demo project's
 * own kick. One rule for both, so `bd` and a second `kick` are numbered the
 * same way — the alternative was two rules that met in the middle and produced
 * `bd_1_2`.
 */
export function soundName(fileName: string, taken: Iterable<string> = []): string {
  const used = new Set([...taken, ...RESERVED])
  let base = baseName(fileName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')

  if (!base) base = 'sound'
  if (/^[0-9]/.test(base)) base = `s${base}`

  if (!used.has(base)) return base
  for (let i = 2; ; i += 1) {
    const candidate = `${base}_${i}`
    if (!used.has(candidate)) return candidate
  }
}
