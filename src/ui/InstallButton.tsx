import { useSyncExternalStore } from 'react'
import { installState, onInstallChange, promptInstall } from '../install'
import { useRuntime } from '../store/runtime'

/** The state, kept outside React because the event that carries it fires there. */
const useInstall = () => useSyncExternalStore(onInstallChange, installState, installState)

/**
 * The offer to install, which the browser will not make loudly enough itself.
 *
 * Absent unless there is something to do: gone once the app is installed, and
 * gone on a browser that has neither the prompt nor a manual route. On iOS
 * there is no API to open the Share sheet, so the button says what to do
 * instead of pretending it can do it.
 */
export function InstallButton() {
  const state = useInstall()
  const notify = useRuntime((store) => store.notify)

  if (state.installed) return null

  if (state.manualOnly) {
    return (
      <button onClick={() => notify('To install: Share → Add to Home Screen')} title="How to install Chainsaw on this device">
        install
      </button>
    )
  }

  if (!state.offered) return null

  return (
    <button
      className="install"
      onClick={() => {
        void promptInstall().then((outcome) => {
          // A dismissal is not a failure and gets no message: the browser will
          // offer again, and saying "you said no" to someone who said no is
          // the sort of thing that makes people mean it.
          if (outcome === 'accepted') notify('installing Chainsaw…')
        })
      }}
      title="Install Chainsaw as an app, so it opens in its own window and runs offline"
    >
      install
    </button>
  )
}
