import { describe, expect, it } from 'vitest'
import { emptyProject, makeSlot } from '../model/defaults'
import { missingSounds, soundsIn, soundsUsed } from './soundRefs'

/**
 * Finding the sound names in a pattern.
 *
 * Read out of the code rather than out of playback, so the answer is available
 * before anything is played and for slots no scene has ever fired. That means
 * meeting mini-notation on its own terms: what looks like a name and is not is
 * as important as what is.
 */
describe('soundsIn', () => {
  it('finds the plain cases', () => {
    expect(soundsIn('s("bd")')).toEqual(['bd'])
    expect(soundsIn('sound("kick")')).toEqual(['kick'])
    expect(soundsIn("s('kick')")).toEqual(['kick'])
  })

  it('finds every name in a mini-notation string', () => {
    expect(soundsIn('s("bd*4, hh*8")').sort()).toEqual(['bd', 'hh'])
    expect(soundsIn('s("<bd sd> [hh oh]")').sort()).toEqual(['bd', 'hh', 'oh', 'sd'])
  })

  it('takes the name off a variant index', () => {
    expect(soundsIn('s("bd:3 hh:12")').sort()).toEqual(['bd', 'hh'])
  })

  it('is not fooled by counts, rests or numbers', () => {
    // `*4` and `!2` are counts, `~` is a rest, and `s("1")` picks by index —
    // none of them is a name that can be missing.
    expect(soundsIn('s("bd*4 ~ sd!2")').sort()).toEqual(['bd', 'sd'])
    expect(soundsIn('s("1 2 3")')).toEqual([])
  })

  it('finds a chained call', () => {
    expect(soundsIn('n("0 2").s("piano").room(0.4)')).toEqual(['piano'])
  })

  it('ignores a call that is not this one', () => {
    // `bank` and `note` are not sound lookups, and a name merely *ending* in
    // `s` is not `s` — which is what stops `samples(…)` being read as one.
    expect(soundsIn('note("c e g").bank("tr909")')).toEqual([])
    expect(soundsIn('samples("github:x/y")')).toEqual([])
  })

  it('is case-insensitive, because superdough lowercases what it registers', () => {
    expect(soundsIn('s("BD")')).toEqual(['bd'])
  })
})

describe('soundsUsed', () => {
  it('gathers slots, instruments and the prebake, saying where each came from', () => {
    const project = {
      ...emptyProject(),
      slots: { A1: makeSlot({ code: 's("bd*4")' }), B1: makeSlot({ code: 's("bd hh")' }) },
      instruments: { keys: { base: 's("piano")' } },
      prebake: 'register(\'wide\', (pat) => pat.s("noise"))',
    }

    expect(soundsUsed(project)).toEqual([
      { name: 'bd', where: ['A1', 'B1'] },
      { name: 'hh', where: ['B1'] },
      { name: 'noise', where: ['prebake'] },
      { name: 'piano', where: ['keys'] },
    ])
  })
})

describe('missingSounds', () => {
  const project = {
    ...emptyProject(),
    slots: { A1: makeSlot({ code: 's("bd*4, mykick")' }) },
  }

  it('reports only what nothing has registered', () => {
    expect(missingSounds(project, new Set(['bd', 'hh']))).toEqual([{ name: 'mykick', where: ['A1'] }])
  })

  it('says nothing when everything is there', () => {
    expect(missingSounds(project, new Set(['bd', 'mykick']))).toEqual([])
  })
})
