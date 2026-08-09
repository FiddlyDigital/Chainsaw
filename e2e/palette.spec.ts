import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

/**
 * The sound palette: audio files kept in IndexedDB on this device.
 *
 * Every interesting property here belongs to the browser rather than to us —
 * whether the bytes survive a reload, whether superdough will fetch a `blob:`
 * URL the way it fetches an https one, whether the sound is still there with
 * the network cut. None of that is visible from a unit test, so all of it is
 * driven here.
 */

/** A tiny valid WAV, so the tests carry no binary fixtures around. */
function wavBytes(): number[] {
  const rate = 8000
  const samples = 800 // a tenth of a second
  const header = [
    0x52,
    0x49,
    0x46,
    0x46, // RIFF
    0,
    0,
    0,
    0, // size, patched below
    0x57,
    0x41,
    0x56,
    0x45, // WAVE
    0x66,
    0x6d,
    0x74,
    0x20, // fmt
    16,
    0,
    0,
    0, // chunk size
    1,
    0, // PCM
    1,
    0, // mono
    rate & 0xff,
    (rate >> 8) & 0xff,
    0,
    0,
    rate & 0xff,
    (rate >> 8) & 0xff,
    0,
    0, // byte rate
    1,
    0, // block align
    8,
    0, // bits
    0x64,
    0x61,
    0x74,
    0x61, // data
    samples & 0xff,
    (samples >> 8) & 0xff,
    0,
    0,
  ]
  const body: number[] = []
  for (let i = 0; i < samples; i += 1) {
    // A quiet decaying square, so it is audible if anything ever listens.
    body.push(128 + Math.round(60 * Math.sin(i / 6) * (1 - i / samples)))
  }
  const total = header.length + body.length - 8
  header[4] = total & 0xff
  header[5] = (total >> 8) & 0xff
  return [...header, ...body]
}

async function addSound(page: Page, name: string) {
  await page.setInputFiles('input[type="file"]', {
    name,
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavBytes()),
  })
}

const palette = (page: Page) => page.locator('.palette .entry.sound')

// No `deleteDatabase` here: an init script runs on every navigation, reloads
// included, so clearing the palette in one would wipe the very thing the
// reload is meant to prove survived. Playwright gives each test its own
// context, and IndexedDB is per-context, so it starts empty anyway.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.clear()
    // The download-and-file-input path: the one Firefox and Safari take, and
    // the only one a headless browser can complete, since the File System
    // Access picker needs a human.
    delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker
    delete (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker
  })
})

/** Drive the app's own file input, which it creates when Open is pressed. */
async function openFile(page: Page, path: string) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'open' }).click()
  await (await chooser).setFiles(path)
}

test('a file picked from disk becomes a sound with a name', async ({ page }) => {
  await page.goto('.')
  await expect(page.locator('.palette-empty')).toBeVisible()

  await addSound(page, 'My Kick 01.wav')

  // The file name becomes something a pattern can actually say.
  await expect(palette(page)).toHaveCount(1)
  await expect(palette(page).first()).toContainText('my_kick_01')
  await expect(page.locator('.notice')).toContainText('added my_kick_01')
})

test('it survives a reload, which is the whole point of not using the network', async ({ page }) => {
  await page.goto('.')
  await addSound(page, 'kick.wav')
  await expect(palette(page)).toHaveCount(1)

  await page.reload()

  await expect(palette(page).first()).toContainText('kick')
})

/**
 * Record every URL the page fetches, so a test can say whether the sampler
 * actually went and got the bytes.
 *
 * Watching the console does not work: superdough reports an unknown sound
 * through Strudel's own logger rather than `console`, so a test that only
 * listens for console errors passes just as happily for a sound that does not
 * exist — which the first version of this test did.
 */
async function watchFetches(page: Page) {
  await page.addInitScript(() => {
    const fetched: string[] = []
    ;(window as unknown as { __fetched: string[] }).__fetched = fetched
    const real = window.fetch
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      fetched.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      return real(input, init)
    }
  })
  return () => page.evaluate(() => (window as unknown as { __fetched: string[] }).__fetched)
}

async function playScratch(page: Page, code: string) {
  const editor = page.locator('.code-editor .cm-content')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(code)
  await page.keyboard.press('ControlOrMeta+Enter')
}

test('and it plays: superdough fetches the blob like any other URL', async ({ page }) => {
  const fetched = await watchFetches(page)
  await page.goto('.')
  await addSound(page, 'kick.wav')
  await expect(palette(page)).toHaveCount(1)

  // The scratch pad is the shortest route to the scheduler.
  await playScratch(page, 's("kick*4")')
  await page.waitForTimeout(2_500)

  await expect(page.locator('.inline-error')).toHaveCount(0)
  // The sampler went and got it, which is the thing a registration is for.
  expect((await fetched()).filter((url) => url.startsWith('blob:'))).not.toHaveLength(0)
})

test('…and does not, for a sound nobody added', async ({ page }) => {
  // The control for the test above: same steps, a name that was never stored.
  // Without this, "no blob was fetched" and "everything is fine" look alike.
  const fetched = await watchFetches(page)
  await page.goto('.')
  await addSound(page, 'kick.wav')
  await expect(palette(page)).toHaveCount(1)

  await playScratch(page, 's("nosuchsound*4")')
  await page.waitForTimeout(2_500)

  expect((await fetched()).filter((url) => url.startsWith('blob:'))).toHaveLength(0)
})

test('a name that is already taken gets its own rather than replacing one', async ({ page }) => {
  await page.goto('.')
  await addSound(page, 'kick.wav')
  await addSound(page, 'kick.wav')

  await expect(palette(page)).toHaveCount(2)
  await expect(palette(page).nth(0)).toContainText('kick')
  await expect(palette(page).nth(1)).toContainText('kick_2')
})

test('a name the built-in kit already answers to does not shadow it', async ({ page }) => {
  await page.goto('.')
  await addSound(page, 'bd.wav')

  // `bd` is the built-in kick. The palette takes `bd_2` so both stay playable.
  await expect(palette(page).first()).toContainText('bd_2')
})

test('deleting one takes it out of the palette and off the disk', async ({ page }) => {
  await page.goto('.')
  await addSound(page, 'kick.wav')
  await expect(palette(page)).toHaveCount(1)

  await page.getByRole('button', { name: 'Delete sound kick' }).click()
  await expect(palette(page)).toHaveCount(0)

  await page.reload()
  await expect(palette(page)).toHaveCount(0)
  await expect(page.locator('.palette-empty')).toBeVisible()
})

test('the palette works with the network cut, which a CDN cannot', async ({ page, context }) => {
  const fetched = await watchFetches(page)
  await page.goto('.')
  await addSound(page, 'kick.wav')
  await expect(palette(page)).toHaveCount(1)

  // Install the service worker, then take the network away entirely.
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.reload()

  await expect(palette(page).first()).toContainText('kick')
  await playScratch(page, 's("kick*2")')
  await page.waitForTimeout(2_000)
  await expect(page.locator('.inline-error')).toHaveCount(0)
  expect((await fetched()).filter((url) => url.startsWith('blob:'))).not.toHaveLength(0)

  await context.setOffline(false)
})

/**
 * Importing a bank.
 *
 * The network is stubbed rather than reached: a test that downloads from
 * raw.githubusercontent.com is a test that fails when GitHub is slow, and this
 * is about what the app does with a sample map, not about GitHub.
 */
async function stubBank(page: Page, map: Record<string, unknown>) {
  await page.route('https://raw.githubusercontent.com/**/strudel.json', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(map) }),
  )
  await page.route('https://raw.githubusercontent.com/**/*.wav', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/wav', body: Buffer.from(wavBytes()) }),
  )
}

test('a bank is looked at before it is downloaded', async ({ page }) => {
  await stubBank(page, { bd: 'bd/kick.wav', hh: ['hh/1.wav', 'hh/2.wav'] })
  await page.goto('.')

  await page.getByRole('button', { name: 'Import a sample bank' }).click()
  await page.getByRole('button', { name: 'look' }).click()

  // Nothing is downloaded yet: the map says what is in there, and the sounds
  // are chosen with the file count in view.
  await expect(page.locator('.bank-list li')).toHaveCount(2)
  await expect(page.locator('.bank-list')).toContainText('hh')
  await expect(page.locator('.bank-list')).toContainText('×2')
  await expect(palette(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'nothing chosen' })).toBeDisabled()
})

test('the chosen sounds land in the palette and play from there', async ({ page }) => {
  const fetched = await watchFetches(page)
  await stubBank(page, { bd: 'bd/kick.wav', hh: ['hh/1.wav', 'hh/2.wav'] })
  await page.goto('.')

  await page.getByRole('button', { name: 'Import a sample bank' }).click()
  await page.getByRole('button', { name: 'look' }).click()
  await page.getByRole('checkbox', { name: 'hh' }).check()
  await page.getByRole('button', { name: 'download 2 files' }).click()

  // A bank's `n` variants are flat names here, because the palette is flat.
  await expect(palette(page)).toHaveCount(2)
  await expect(page.locator('.palette')).toContainText('hh_1')
  await expect(page.locator('.palette')).toContainText('hh_2')
  // …and `bd` was not taken, because it was not chosen. Also a check on the
  // missing-sounds warning: importing a bank registers what it imported, and
  // reading that half-filled registry would report the entire built-in kit —
  // `bd` included — as missing.
  await expect(page.locator('.missing-sounds')).toHaveCount(0)
  await expect(page.locator('.palette')).not.toContainText('bd')

  await playScratch(page, 's("hh_1*4")')
  await page.waitForTimeout(2_000)
  expect((await fetched()).filter((url) => url.startsWith('blob:'))).not.toHaveLength(0)
})

test('an imported sound outlives the network it came from', async ({ page, context }) => {
  await stubBank(page, { bd: 'bd/kick.wav' })
  await page.goto('.')

  await page.getByRole('button', { name: 'Import a sample bank' }).click()
  await page.getByRole('button', { name: 'look' }).click()
  await page.getByRole('checkbox', { name: 'bd' }).check()
  await page.getByRole('button', { name: 'download 1 file' }).click()
  await expect(palette(page)).toHaveCount(1)

  // The whole reason for copying it here rather than fetching it every time.
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.reload()
  await expect(palette(page).first()).toContainText('bd_2')
  await context.setOffline(false)
})

test('a bank that is not there says so, and takes nothing down with it', async ({ page }) => {
  await page.route('https://raw.githubusercontent.com/**', (route) => route.fulfill({ status: 404, body: 'nope' }))
  await page.goto('.')

  await page.getByRole('button', { name: 'Import a sample bank' }).click()
  await page.getByRole('button', { name: 'look' }).click()

  await expect(page.locator('.bank-import .inline-error')).toContainText('404')
  await expect(palette(page)).toHaveCount(0)
  // The app carries on: this is a panel, not the transport.
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
})

test('a project naming a sound this device has not got says so', async ({ page }) => {
  await page.goto('.')
  // Nothing is missing in the demo, and nothing is claimed to be before the
  // audio context starts and the built-in kit registers.
  await expect(page.locator('.missing-sounds')).toHaveCount(0)

  const editor = page.locator('.code-editor .cm-content')
  await page.locator('.project-panel .entry', { hasText: 'A1' }).first().click()
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('s("mykick*4")')
  await page.locator('.editor-head').getByRole('button', { name: 'commit' }).click()

  // Still nothing: no audio context yet, so nothing has registered and every
  // sound would look missing.
  await expect(page.locator('.missing-sounds')).toHaveCount(0)

  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.locator('.missing-sounds')).toContainText('mykick')
  await expect(page.locator('.missing-sounds')).toContainText('not on this device')
  // The built-in kit is not reported: `bd` is registered like anything else.
  await expect(page.locator('.missing-sounds')).not.toContainText('bd')
})

test('and stops saying so once the sound is there', async ({ page }) => {
  await page.goto('.')
  await page.locator('.project-panel .entry', { hasText: 'A1' }).first().click()
  const editor = page.locator('.code-editor .cm-content')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('s("kick*4")')
  await page.locator('.editor-head').getByRole('button', { name: 'commit' }).click()
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.locator('.missing-sounds')).toContainText('kick')

  await addSound(page, 'kick.wav')

  await expect(page.locator('.missing-sounds')).toHaveCount(0)
})

/**
 * Handing a project to somebody else.
 *
 * The palette is device-local, so the only way a project's own sounds travel
 * is if the file carries them. Driven in a browser because the round trip goes
 * through a download, a file picker and IndexedDB, none of which a unit test
 * has.
 */
test('a bundle carries the sounds the project names, and opens with them', async ({ page }) => {
  await page.goto('.')
  await addSound(page, 'kick.wav')
  await addSound(page, 'unused.wav')

  // Name one of them, so exactly one should travel.
  await page.locator('.project-panel .entry', { hasText: 'A1' }).first().click()
  const editor = page.locator('.code-editor .cm-content')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('s("kick*4")')
  await page.locator('.editor-head').getByRole('button', { name: 'commit' }).click()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'bundle' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('first-light.chainsawbundle.json')

  const bundle = JSON.parse(readFileSync(await file.path(), 'utf8'))
  expect(bundle.kind).toBe('chainsaw.bundle.v1')
  // A bundle is a piece of music, not a backup of the whole library.
  expect(bundle.sounds.map((sound: { name: string }) => sound.name)).toEqual(['kick'])

  // Now open it somewhere with an empty palette.
  const fresh = await page.context().browser()!.newContext()
  await fresh.addInitScript(() => {
    delete (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker
  })
  const other = await fresh.newPage()
  await other.goto(page.url())
  await other.waitForTimeout(500)
  await expect(other.locator('.palette-empty')).toBeVisible()

  await openFile(other, await file.path())
  await expect(other.locator('.palette .entry.sound').first()).toContainText('kick')
  await expect(other.locator('.notice')).toContainText('1 sound added')
  // …and the project came with it.
  await expect(other.locator('.project-panel')).toContainText('s("kick*4")')
  await fresh.close()
})

test('opening a bundle keeps a sound of your own that has the same name', async ({ page }) => {
  await page.goto('.')
  await addSound(page, 'kick.wav')
  await page.locator('.project-panel .entry', { hasText: 'A1' }).first().click()
  const editor = page.locator('.code-editor .cm-content')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('s("kick*4")')
  await page.locator('.editor-head').getByRole('button', { name: 'commit' }).click()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'bundle' }).click()
  const file = await download

  // Open it back into the same palette, which already has a `kick`.
  await openFile(page, await file.path())

  // Not overwritten: the two may be different recordings, and replacing
  // somebody`s sound on opening a file is not a thing to do quietly.
  await expect(page.locator('.palette .entry.sound')).toHaveCount(1)
  await expect(page.locator('.notice')).toContainText('kept your own kick')
})
