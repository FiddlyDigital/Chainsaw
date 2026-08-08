import { describe, expect, it } from 'vitest'
import { bankSounds, baseOf, resolveBankUrl } from './sampleBank'

/**
 * Reading a bank is the part that has to match Strudel exactly: a shorthand
 * resolved differently here would download something other than what the same
 * string plays in the stock REPL, which is a difference nobody would think to
 * look for.
 */
describe('resolveBankUrl', () => {
  it('resolves the github shorthand the way superdough does', () => {
    // Default branch and default file, as `githubPath(url, 'strudel.json')`.
    expect(resolveBankUrl('github:tidalcycles/dirt-samples')).toBe(
      'https://raw.githubusercontent.com/tidalcycles/dirt-samples/main/strudel.json',
    )
    expect(resolveBankUrl('github:me/kit/dev')).toBe('https://raw.githubusercontent.com/me/kit/dev/strudel.json')
    expect(resolveBankUrl('github:me/kit/main/sub/dir.json')).toBe('https://raw.githubusercontent.com/me/kit/main/sub/dir.json')
  })

  it('resolves shabda', () => {
    expect(resolveBankUrl('shabda:bass')).toBe('https://shabda.ndre.gr/bass.json?strudel=1')
  })

  it('leaves a plain URL alone', () => {
    expect(resolveBankUrl('https://example.invalid/kit/strudel.json')).toBe('https://example.invalid/kit/strudel.json')
    expect(resolveBankUrl('  https://example.invalid/a.json  ')).toBe('https://example.invalid/a.json')
  })
})

describe('baseOf', () => {
  it('is the directory the map came from', () => {
    expect(baseOf('https://example.invalid/kit/strudel.json')).toBe('https://example.invalid/kit/')
  })
})

describe('bankSounds', () => {
  const base = 'https://example.invalid/kit/'

  it('takes a single path and a list, in n order', () => {
    expect(bankSounds({ bd: 'bd/kick.wav', hh: ['hh/1.wav', 'hh/2.wav'] }, base)).toEqual([
      { name: 'bd', urls: ['https://example.invalid/kit/bd/kick.wav'] },
      { name: 'hh', urls: ['https://example.invalid/kit/hh/1.wav', 'https://example.invalid/kit/hh/2.wav'] },
    ])
  })

  it('honours the map`s own _base over where it was found', () => {
    const sounds = bankSounds({ _base: 'https://cdn.invalid/samples/', bd: 'kick.wav' }, base)
    expect(sounds).toEqual([{ name: 'bd', urls: ['https://cdn.invalid/samples/kick.wav'] }])
  })

  it('keeps an absolute path absolute', () => {
    expect(bankSounds({ bd: 'https://other.invalid/kick.wav' }, base)[0].urls).toEqual(['https://other.invalid/kick.wav'])
  })

  it('skips what it cannot represent rather than guessing', () => {
    // A nested map keyed by note is a pitched instrument; the palette has
    // nowhere to put that yet, and inventing a flattening would produce sounds
    // that play the wrong note.
    const sounds = bankSounds({ piano: { c4: 'p/c4.wav' }, bd: 'bd.wav' }, base)
    expect(sounds.map((sound) => sound.name)).toEqual(['bd'])
  })

  it('gives up on a map whose own base is not a URL, rather than throwing', () => {
    // Almost any string is a valid *relative* URL against a real base, so the
    // way `new URL` actually throws is a `_base` that is not one. Somebody
    // else wrote this file; a bank of two hundred sounds should not be lost to
    // an exception on the way in.
    expect(() => bankSounds({ _base: 'not-a-base', bd: 'bd.wav' }, base)).not.toThrow()
    expect(bankSounds({ _base: 'not-a-base', bd: 'bd.wav' }, base)).toEqual([])
  })

  it('is sorted, so a listing does not reshuffle between fetches', () => {
    expect(bankSounds({ sn: 'b.wav', bd: 'a.wav' }, base).map((s) => s.name)).toEqual(['bd', 'sn'])
  })
})
