/**
 * Which sounds a project asks for, and which of them are not here.
 *
 * The palette is device-local by design, so a project that arrives from
 * somewhere else — a file, a repository, a phone — can name sounds this browser
 * has never had. Nothing used to say so: superdough logs an unknown sound
 * through Strudel's logger and plays silence, so the symptom is a track that
 * does not sound, with no clue which name is at fault.
 *
 * Read from the code rather than from playback, so it can be answered before a
 * note is played and for slots that are not in any scene.
 */
import type { Project } from '../model/types'

/**
 * `s("…")` and `sound("…")`, with the quoted argument captured.
 *
 * A preceding dot is allowed, because `.s(…)` chained onto a pattern is the
 * usual way to name a sound — `n("0 2").s("piano")`. The cost is that a method
 * called `s` on something else would be read as a sound too; the benefit is
 * every pattern anyone actually writes. A preceding word character is not
 * allowed, which is what keeps `samples(…)` from looking like `s(…)`.
 */
const CALLS = /(?:^|[^\w$])(?:s|sound)\s*\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g

/**
 * The sound names a mini-notation string mentions.
 *
 * Everything that is not a name is dropped rather than guessed at: `*4` and
 * `!2` are counts, `~` is a rest, and `bd:3` names `bd` with a variant index.
 * A number on its own is a number — `s("1")` picks a sound by index, not by
 * name, and there is nothing to be missing.
 */
export function soundsIn(code: string): string[] {
  const found = new Set<string>()
  for (const match of code.matchAll(CALLS)) {
    for (const token of match[2].split(/[^\w:.-]+/)) {
      const name = token.split(':')[0].trim()
      if (!name || /^[\d.]+$/.test(name)) continue
      found.add(name.toLowerCase())
    }
  }
  return [...found]
}

export interface SoundUse {
  name: string
  /** The slots, instruments or prebake that mention it, for the message. */
  where: string[]
}

/** Every sound the project names, with where each one is named. */
export function soundsUsed(project: Project): SoundUse[] {
  const uses = new Map<string, Set<string>>()
  const note = (code: string | undefined, where: string) => {
    for (const name of soundsIn(code ?? '')) {
      const places = uses.get(name) ?? new Set<string>()
      places.add(where)
      uses.set(name, places)
    }
  }

  for (const [id, slot] of Object.entries(project.slots)) note(slot.code, id)
  for (const [id, instrument] of Object.entries(project.instruments)) note(instrument.base, id)
  // The prebake can wrap a sound in a helper, and that reference is as real as
  // one in a slot.
  note(project.prebake, 'prebake')

  return [...uses.entries()]
    .map(([name, where]) => ({ name, where: [...where].sort() }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * The sounds the project names that nothing has registered.
 *
 * `available` is what superdough actually answers to, which is the only honest
 * source: it covers the built-in kit, the palette, anything a bank import
 * brought in and anything the prebake registered. It is only populated once the
 * audio context has started, so a caller with nothing to compare against should
 * not ask.
 */
export function missingSounds(project: Project, available: Set<string>): SoundUse[] {
  return soundsUsed(project).filter((use) => !available.has(use.name))
}
