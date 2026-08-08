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
  await page.addInitScript(() => window.localStorage.clear())
})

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
