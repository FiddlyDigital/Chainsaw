/**
 * Installing Chainsaw as an app.
 *
 * Everything a browser needs in order to *allow* it is already here — a
 * manifest that parses, icons at both required sizes, a service worker with a
 * fetch handler, HTTPS. Chromium agrees; asked directly it reports no
 * installability errors. What was missing is the offer: Chrome's own is an icon
 * in the omnibox on a desktop and a line in the overflow menu on Android, and
 * neither is somewhere anyone looks.
 *
 * So the event is caught and kept, and the app asks. Two things make that less
 * simple than it sounds:
 *
 * `beforeinstallprompt` fires once, early — often before React has rendered —
 * and the event is the only handle on the prompt. It is captured at module load
 * for that reason, not inside a component.
 *
 * And Safari does not fire it at all. iOS installs through Share → Add to Home
 * Screen and there is no API to open that, so the honest thing is to say so
 * rather than show a button that cannot work.
 */

/** The Chromium-only event that carries the deferred install prompt. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export interface InstallState {
  /** A prompt is in hand and `promptInstall` will open it. */
  offered: boolean
  /** Already running as an installed app, so there is nothing to offer. */
  installed: boolean
  /** iOS, where installing is a manual gesture we can only describe. */
  manualOnly: boolean
}

let deferred: InstallPromptEvent | null = null
const listeners = new Set<() => void>()
/**
 * The current state as one object, replaced only when it changes.
 *
 * A stable reference rather than a fresh object per call, because this is read
 * through `useSyncExternalStore` — which compares snapshots by identity and
 * would re-render for ever against a getter that builds a new one every time.
 */
let snapshot: InstallState = { offered: false, installed: false, manualOnly: false }

/** Whether this document is running as an installed app rather than a tab. */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    // iOS, which predates the display-mode media query and never adopted it.
    ('standalone' in window.navigator && (window.navigator as { standalone?: boolean }).standalone === true)
  )
}

/**
 * iOS Safari, where `beforeinstallprompt` does not exist.
 *
 * Detected by the absence of the API plus the platform, rather than by the
 * user-agent string alone: an iPad reports itself as a Mac, and a Chromium that
 * simply has not fired the event yet must not be mistaken for one that never
 * will.
 */
function manualOnly(): boolean {
  if (typeof window === 'undefined') return false
  if ('onbeforeinstallprompt' in window) return false
  const touch = navigator.maxTouchPoints > 1
  return touch && /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent)
}

/** The current state. Stable between changes; safe to compare by identity. */
export function installState(): InstallState {
  return snapshot
}

function announce(): void {
  const next: InstallState = { offered: deferred !== null, installed: isStandalone(), manualOnly: manualOnly() }
  if (next.offered === snapshot.offered && next.installed === snapshot.installed && next.manualOnly === snapshot.manualOnly) {
    return
  }
  snapshot = next
  for (const listener of listeners) listener()
}

/** Start listening. Called once at start-up, before anything renders. */
export function watchInstall(): void {
  if (typeof window === 'undefined') return
  announce()
  window.addEventListener('beforeinstallprompt', (event) => {
    // Kept rather than allowed to proceed: without this the browser shows its
    // own mini-infobar once and never again, and the event cannot be replayed.
    event.preventDefault()
    deferred = event as InstallPromptEvent
    announce()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    announce()
  })
}

export function onInstallChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Open the browser's install prompt.
 *
 * The event is single-use: whatever the outcome, it cannot be prompted with
 * again, so it is dropped either way. A dismissal is not a failure — the
 * browser will offer another one later.
 */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = deferred
  if (!event) return 'unavailable'
  deferred = null
  announce()
  await event.prompt()
  const { outcome } = await event.userChoice
  return outcome
}
