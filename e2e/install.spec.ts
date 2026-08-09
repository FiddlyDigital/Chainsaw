import { expect, test, type Page } from '@playwright/test'

/**
 * Installing the app.
 *
 * The browser decides whether it *can* be installed; this is about whether the
 * app offers it when it can. Driven in a browser because the whole mechanism is
 * one event that fires once, early, outside React — and because the manifest
 * itself is only real once something parses it.
 */

/**
 * Fire `beforeinstallprompt` the way Chromium would.
 *
 * Headless Chromium will not fire it on its own — it is running incognito,
 * which Chromium reports as the sole installability error for this app — so the
 * event is synthesised. What is under test is what the app does with one, which
 * is all the app is responsible for.
 */
async function offerInstall(page: Page) {
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt') as Event & {
      prompt: () => Promise<void>
      userChoice: Promise<{ outcome: string }>
    }
    const record = window as unknown as { __prompted?: boolean }
    event.prompt = () => {
      record.__prompted = true
      return Promise.resolve()
    }
    event.userChoice = Promise.resolve({ outcome: 'accepted' })
    window.dispatchEvent(event)
  })
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.clear())
})

test('the manifest is one a browser will accept', async ({ page }) => {
  await page.goto('.')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  expect(href).toBeTruthy()

  const response = await page.request.get(new URL(href!, page.url()).href)
  expect(response.ok()).toBe(true)
  const manifest = (await response.json()) as Record<string, unknown>

  // The parts Chromium actually requires of an installable app.
  expect(manifest.name || manifest.short_name).toBeTruthy()
  expect(manifest.start_url).toBeTruthy()
  expect(['standalone', 'fullscreen', 'minimal-ui']).toContain(manifest.display)
  const icons = manifest.icons as { sizes: string; type: string; purpose?: string }[]
  const any = icons.filter((icon) => !icon.purpose || icon.purpose.split(' ').includes('any'))
  expect(any.map((icon) => icon.sizes)).toContain('192x192')
  expect(any.map((icon) => icon.sizes)).toContain('512x512')
  // A maskable icon is what stops Android putting a white box round it.
  expect(icons.some((icon) => icon.purpose?.split(' ').includes('maskable'))).toBe(true)

  // Not locked to landscape: the phone layout is portrait-first, and an
  // installed app keeps whatever the manifest said for good.
  expect(manifest.orientation).toBeUndefined()
})

test('every icon the manifest names is really there, and is that size', async ({ page }) => {
  await page.goto('.')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const manifest = await (await page.request.get(new URL(href!, page.url()).href)).json()

  for (const icon of manifest.icons as { src: string; sizes: string }[]) {
    const response = await page.request.get(new URL(icon.src, new URL(href!, page.url())).href)
    expect(response.ok(), `${icon.src} is missing`).toBe(true)
    const bytes = Buffer.from(await response.body())
    // A PNG says its own dimensions in the IHDR chunk, so a mislabelled icon —
    // which a browser silently ignores — is caught here rather than never.
    expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    const [width, height] = icon.sizes.split('x').map(Number)
    expect(bytes.readUInt32BE(16)).toBe(width)
    expect(bytes.readUInt32BE(20)).toBe(height)
  }
})

test('the app offers to install itself when the browser allows it', async ({ page }) => {
  await page.goto('.')
  const install = page.getByRole('button', { name: 'install' })

  // Nothing to offer until the browser says there is.
  await expect(install).toHaveCount(0)

  await offerInstall(page)
  await expect(install).toBeVisible()

  await install.click()
  // The browser's own prompt was opened, which is the only thing the app can
  // do — it cannot install anything itself.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __prompted?: boolean }).__prompted)).toBe(true)
  await expect(page.locator('.notice')).toContainText('installing')
})

test('and stops offering once the prompt has been used', async ({ page }) => {
  await page.goto('.')
  await offerInstall(page)
  await page.getByRole('button', { name: 'install' }).click()

  // The event is single-use: one prompt per offer, and the browser makes
  // another when it is ready to.
  await expect(page.getByRole('button', { name: 'install' })).toHaveCount(0)
})

test('and says nothing at all to an app that is already installed', async ({ page }) => {
  await page.emulateMedia({ media: 'screen' })
  await page.addInitScript(() => {
    // What an installed app looks like from inside: the display-mode query
    // matches, which is how the app knows not to offer.
    const real = window.matchMedia.bind(window)
    window.matchMedia = (query: string) =>
      query.includes('display-mode: standalone')
        ? ({ matches: true, addEventListener() {}, removeEventListener() {} } as MediaQueryList)
        : real(query)
  })
  await page.goto('.')
  await offerInstall(page)

  await expect(page.getByRole('button', { name: 'install' })).toHaveCount(0)
})
