import { describe, expect, it } from 'vitest'
import { demoProject, emptyProject, makeSlot } from '../model/defaults'
import { decodeBlob, encodeBlob, isBundle, parseBundle, serializeBundle, soundsToBundle } from './bundle'
import type { PaletteEntry } from './palette'

function entry(name: string, bytes: number[], type = 'audio/wav'): PaletteEntry {
  const blob = new Blob([new Uint8Array(bytes)], { type })
  return { name, blob, size: blob.size, added: '2026-01-01T00:00:00.000Z' }
}

describe('encodeBlob / decodeBlob', () => {
  it('round-trips bytes unchanged', async () => {
    const bytes = [0, 1, 2, 250, 251, 255, 128, 64]
    const data = await encodeBlob(new Blob([new Uint8Array(bytes)]))
    const back = new Uint8Array(await decodeBlob({ name: 'x', type: 'audio/wav', data }).arrayBuffer())
    expect([...back]).toEqual(bytes)
  })

  it('survives a blob bigger than the argument limit', async () => {
    // `String.fromCharCode(...bytes)` throws somewhere around 100k arguments,
    // and a sample is far past that — which is the whole reason it is chunked.
    const bytes = new Uint8Array(300_000).map((_, i) => i % 256)
    const data = await encodeBlob(new Blob([bytes]))
    const back = new Uint8Array(await decodeBlob({ name: 'x', type: '', data }).arrayBuffer())
    expect(back.length).toBe(bytes.length)
    expect(back[299_999]).toBe(bytes[299_999])
  })

  it('keeps the type, so the file is still the kind of file it was', async () => {
    const data = await encodeBlob(new Blob([new Uint8Array([1])]))
    expect(decodeBlob({ name: 'x', type: 'audio/ogg', data }).type).toBe('audio/ogg')
  })
})

describe('soundsToBundle', () => {
  it('carries only what the project names', () => {
    const palette = [entry('kick', [1]), entry('unused', [2]), entry('snare', [3])]
    // A bundle is a piece of music, not a backup of somebody's sample library.
    expect(soundsToBundle(palette, new Set(['kick', 'snare'])).map((sound) => sound.name)).toEqual(['kick', 'snare'])
  })
})

describe('serializeBundle / parseBundle', () => {
  it('round-trips a project and its sounds', async () => {
    const project = demoProject()
    const text = await serializeBundle(project, [entry('kick', [9, 8, 7])])
    const parsed = parseBundle(JSON.parse(text))

    expect(parsed.project).toEqual(project)
    expect(parsed.sounds).toHaveLength(1)
    expect(parsed.sounds[0].name).toBe('kick')
    expect([...new Uint8Array(await parsed.sounds[0].blob.arrayBuffer())]).toEqual([9, 8, 7])
  })

  it('is recognisable without being parsed', async () => {
    expect(isBundle(JSON.parse(await serializeBundle(emptyProject(), [])))).toBe(true)
    // A bare project file is not one, which is how opening tells them apart.
    expect(isBundle(emptyProject())).toBe(false)
    expect(isBundle(null)).toBe(false)
  })

  it('refuses anything that is not a bundle', () => {
    expect(() => parseBundle({ project: emptyProject() })).toThrow(/not a Chainsaw bundle/)
  })

  it('validates the project inside exactly as a bare file is validated', () => {
    // Otherwise a bundle would be a way to smuggle in a document that the
    // schema would refuse on its own.
    const bad = { kind: 'chainsaw.bundle.v1', project: { ...emptyProject(), slots: { 'bad id': makeSlot({}) } }, sounds: [] }
    expect(() => parseBundle(bad)).toThrow(/not valid/)
  })

  it('loses one unreadable sound rather than the hand-off', () => {
    const bundle = {
      kind: 'chainsaw.bundle.v1',
      project: emptyProject(),
      sounds: [
        { name: 'good', type: 'audio/wav', data: 'AAEC' },
        { name: 'broken', type: 'audio/wav', data: '!!not base64!!' },
        { name: 'alsoBroken' },
      ],
    }
    const parsed = parseBundle(bundle)
    expect(parsed.sounds.map((sound) => sound.name)).toEqual(['good'])
    // The project still opens; the missing-sounds warning names what did not.
    expect(parsed.project).toBeDefined()
  })
})
