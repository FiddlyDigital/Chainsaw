import { describe, expect, it } from 'vitest'
import { baseName, soundName } from './soundName'

/**
 * A file name is not a sound name. `s("…")` goes through the mini-notation
 * parser, and superdough lowercases what it registers — so anything that is
 * not settled here shows up as a sound nobody can play, or one registered
 * under a name the palette does not display.
 */
describe('baseName', () => {
  it('drops the path and the extension', () => {
    expect(baseName('/home/me/samples/Kick 01.wav')).toBe('Kick 01')
    expect(baseName('C:\\drums\\snare.aiff')).toBe('snare')
    expect(baseName('loop')).toBe('loop')
  })
})

describe('soundName', () => {
  it('makes a name a pattern can say', () => {
    expect(soundName('My Kick 01.wav')).toBe('my_kick_01')
    expect(soundName('hi-hat (closed).wav')).toBe('hi_hat_closed')
  })

  it('will not start with a digit, which the parser reads as a number', () => {
    expect(soundName('909 kick.wav')).toBe('s909_kick')
  })

  it('falls back rather than producing an empty name', () => {
    expect(soundName('---.wav')).toBe('sound')
    expect(soundName('.wav')).toBe('sound')
  })

  it('does not shadow the built-in kit', () => {
    // Taking `bd` would leave the demo project silent on its own kick.
    expect(soundName('bd.wav')).toBe('bd_2')
    expect(soundName('SD.WAV')).toBe('sd_2')
  })

  it('numbers a collision rather than replacing what is there', () => {
    expect(soundName('kick.wav', ['kick'])).toBe('kick_2')
    expect(soundName('kick.wav', ['kick', 'kick_2'])).toBe('kick_3')
    // Case and punctuation collapse to the same name, so `Kick.wav` collides
    // with `kick.wav` — which is the case that would silently overwrite.
    expect(soundName('Kick.wav', ['kick'])).toBe('kick_2')
  })

  it('numbers the built-in kit the same way as anything else', () => {
    // One rule rather than two: the reserved name and a user collision both
    // step to the next number, so nothing can produce `bd_1_2`.
    expect(soundName('bd.wav', ['bd_2'])).toBe('bd_3')
    expect(soundName('sound.wav', ['sound'])).toBe('sound_2')
  })
})
