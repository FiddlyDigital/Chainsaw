/**
 * Reading a Strudel sample map, so a bank can be pulled into the palette.
 *
 * Strudel's own `samples('github:tidalcycles/dirt-samples')` resolves the same
 * shorthand and then leaves the sounds on the network for ever. This resolves
 * it too, but only to find out what is in there and where the files are — the
 * downloading and the storing are the caller's, and happen once.
 *
 * The map format is superdough's: an object whose keys are sound names and
 * whose values are a URL, a list of URLs (one per `n`), or an object keyed by
 * note name. `_base` overrides the base URL the map itself was loaded from.
 */

export interface BankSound {
  name: string
  /** Absolute URLs, in `n` order. */
  urls: string[]
}

/** Rewrite the shorthands `samples()` accepts into a URL that can be fetched. */
export function resolveBankUrl(source: string): string {
  const trimmed = source.trim()
  if (trimmed.startsWith('github:')) {
    const [user, repo, branch = 'main', ...rest] = trimmed.slice('github:'.length).split('/')
    const path = rest.length > 0 ? rest.join('/') : 'strudel.json'
    return `https://raw.githubusercontent.com/${user}/${repo}/${branch}/${path}`
  }
  if (trimmed.startsWith('shabda:')) {
    return `https://shabda.ndre.gr/${trimmed.slice('shabda:'.length)}.json?strudel=1`
  }
  return trimmed
}

/**
 * `path` against `root`, or null if the pair is not a URL at all.
 *
 * One unusable entry in someone else's map should cost that entry, not the
 * whole bank — `new URL` throws, and a bank of two hundred sounds is not worth
 * losing to one of them.
 */
function absolute(path: string, root: string): string | null {
  try {
    return new URL(path, root).href
  } catch {
    return null
  }
}

/** The base a relative sample path in `url`'s map resolves against. */
export function baseOf(url: string): string {
  return url.slice(0, url.lastIndexOf('/') + 1)
}

/**
 * Flatten a sample map into names and absolute URLs.
 *
 * Everything that is not a list of sample paths is skipped rather than guessed
 * at: `_base` is configuration, and a nested object keyed by note name is a
 * pitched instrument whose shape the palette has nowhere to put yet.
 */
export function bankSounds(map: Record<string, unknown>, base: string): BankSound[] {
  const root = typeof map._base === 'string' ? map._base : base
  const sounds: BankSound[] = []
  for (const [name, value] of Object.entries(map)) {
    if (name.startsWith('_')) continue
    const paths = typeof value === 'string' ? [value] : Array.isArray(value) ? value : []
    const urls = paths
      .filter((path): path is string => typeof path === 'string')
      .map((path) => absolute(path, root))
      .filter((url): url is string => url !== null)
    if (urls.length > 0) sounds.push({ name, urls })
  }
  return sounds.sort((a, b) => a.name.localeCompare(b.name))
}

/** Fetch and flatten the map at `source`, whatever shorthand it was written in. */
export async function fetchBank(source: string): Promise<BankSound[]> {
  const url = resolveBankUrl(source)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} ${response.statusText || 'could not fetch'} — ${url}`)
  const map = (await response.json()) as Record<string, unknown>
  if (typeof map !== 'object' || map === null) throw new Error(`${url} is not a sample map`)
  return bankSounds(map, baseOf(url))
}
