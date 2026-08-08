import { useCallback, useMemo, useRef, useState } from 'react'
import { referencesToChain, referencesToSlot } from '../audio/timeline'
import { nextId } from '../model/defaults'
import { useProject } from '../store/project'
import { useRuntime } from '../store/runtime'
import type { BankSound } from '../audio/sampleBank'
import { missingSounds } from '../audio/soundRefs'
import { CommittedInput } from './CommittedInput'

/**
 * Project panel (PRD §8.7): everything in the project, searchable, with a
 * reference check before anything is deleted.
 */
export function ProjectPanel() {
  const project = useProject((state) => state.project)
  const createSlot = useProject((state) => state.createSlot)
  const removeSlot = useProject((state) => state.removeSlot)
  const createChain = useProject((state) => state.createChain)
  const removeChain = useProject((state) => state.removeChain)
  const upsertInstrument = useProject((state) => state.upsertInstrument)
  const removeInstrument = useProject((state) => state.removeInstrument)
  const lastError = useProject((state) => state.lastError)
  const clearError = useProject((state) => state.clearError)

  const setEditing = useRuntime((state) => state.setEditing)
  const setEditingChain = useRuntime((state) => state.setEditingChain)
  const setEditingPrebake = useRuntime((state) => state.setEditingPrebake)
  const editing = useRuntime((state) => state.editing)
  const editingPrebake = useRuntime((state) => state.editingPrebake)
  const scratch = useRuntime((state) => state.scratch)
  const onScratch = editing === null && !editingPrebake

  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const matching = useCallback((ids: string[]) => ids.filter((id) => id.toLowerCase().includes(needle)).sort(), [needle])

  const slots = useMemo(() => matching(Object.keys(project.slots)), [project.slots, matching])
  const chains = useMemo(() => matching(Object.keys(project.chains)), [project.chains, matching])
  const instruments = useMemo(() => matching(Object.keys(project.instruments)), [project.instruments, matching])

  const deleteSlot = (id: string) => {
    const uses = referencesToSlot(project, id)
    const count = uses.chains.length + uses.scenes.length
    if (count > 0) {
      const where = [
        uses.chains.length ? `${uses.chains.length} chain${uses.chains.length === 1 ? '' : 's'}` : null,
        uses.scenes.length ? `${uses.scenes.length} scene${uses.scenes.length === 1 ? '' : 's'}` : null,
      ]
        .filter(Boolean)
        .join(' and ')
      if (!window.confirm(`Slot ${id} is used in ${where}. Delete anyway?`)) return
    }
    removeSlot(id)
  }

  const deleteChain = (id: string) => {
    const { scenes } = referencesToChain(project, id)
    if (scenes.length > 0) {
      const where = `${scenes.length} scene${scenes.length === 1 ? '' : 's'}`
      if (!window.confirm(`Chain ${id} is used in ${where}. Delete anyway?`)) return
    }
    removeChain(id)
  }

  return (
    <aside className="project-panel">
      <input
        className="search"
        placeholder="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label="Search project"
      />

      {/*
       * The scratch pad, alongside the things it is an alternative to.
       *
       * It was reachable only by *closing* whatever slot was open, which is a
       * way back rather than a place to go: nothing named it, nothing showed
       * it as current, and having opened one slot you could only ever open
       * another. Listing it here makes it the same kind of thing as a slot —
       * something you select, and can see is selected.
       */}
      <button
        className={`entry scratch-entry ${onScratch ? 'current' : ''}`}
        onClick={() => setEditing(null)}
        aria-current={onScratch}
      >
        <span className="entry-name">scratch</span>
        <code className="entry-code">{scratch.trim() ? firstLine(scratch) : 'try an idea without saving it'}</code>
      </button>

      {/* Project-wide code, so it sits above the things that use it. */}
      <button
        className={`entry prebake-entry ${editingPrebake ? 'current' : ''}`}
        onClick={() => setEditingPrebake(true)}
        aria-current={editingPrebake}
      >
        <span className="entry-name">prebake</span>
        <code className="entry-code">
          {project.prebake?.trim() ? firstLine(project.prebake) : 'custom functions for every slot'}
        </code>
      </button>

      <Section
        title="slots"
        onAdd={() => {
          const id = nextId('A', [...Object.keys(project.slots), ...Object.keys(project.chains)])
          if (createSlot(id)) setEditing(id)
        }}
      >
        {slots.map((id) => {
          const slot = project.slots[id]
          return (
            <li key={id}>
              <button
                className={`entry ${editing === id ? 'current' : ''}`}
                onClick={() => setEditing(id)}
                aria-current={editing === id}
              >
                <span className="swatch" style={{ background: slot.color }} />
                <span className="entry-name">{id}</span>
                {slot.muted && <em>muted</em>}
                <code className="entry-code">{slot.code}</code>
              </button>
              <button className="mini" onClick={() => deleteSlot(id)} aria-label={`Delete slot ${id}`}>
                ×
              </button>
            </li>
          )
        })}
      </Section>

      <Section
        title="chains"
        onAdd={() => {
          const id = nextId('CH', [...Object.keys(project.slots), ...Object.keys(project.chains)])
          if (createChain(id, 1)) setEditingChain(id)
        }}
      >
        {chains.map((id) => (
          <li key={id}>
            <button className="entry" onClick={() => setEditingChain(id)}>
              <span className="entry-name">{id}</span>
              <em>track {project.chains[id].track}</em>
              <code className="entry-code">{project.chains[id].steps.map((step) => step.slot).join(' → ') || 'empty'}</code>
            </button>
            <button className="mini" onClick={() => deleteChain(id)} aria-label={`Delete chain ${id}`}>
              ×
            </button>
          </li>
        ))}
      </Section>

      <Section
        title="instruments"
        onAdd={() => {
          const id = window.prompt('New instrument id', nextId('inst', Object.keys(project.instruments)))
          if (id) upsertInstrument(id, { base: 'sound("triangle")' })
        }}
      >
        {instruments.map((id) => (
          <li key={id}>
            <label className="entry instrument">
              <span className="entry-name">{id}</span>
              <CommittedInput
                value={project.instruments[id].base}
                onCommit={(base) => upsertInstrument(id, { ...project.instruments[id], base })}
                ariaLabel={`Instrument ${id} base expression`}
              />
            </label>
            <button className="mini" onClick={() => removeInstrument(id)} aria-label={`Delete instrument ${id}`}>
              ×
            </button>
          </li>
        ))}
      </Section>

      <SoundPalette />

      {lastError && (
        <p className="inline-error" onClick={clearError} role="alert">
          {lastError}
        </p>
      )}
    </aside>
  )
}

/** The first line with anything on it, as a one-glance summary. */
function firstLine(code: string): string {
  return (
    code
      .split('\n')
      .find((line) => line.trim().length > 0)
      ?.trim() ?? ''
  )
}

/**
 * The sound palette: audio files on this device, playable by name.
 *
 * A section rather than a dialog because that is what it is — a list of things
 * a pattern can name, sitting beside the slots and instruments that name them.
 */
function SoundPalette() {
  const palette = useRuntime((state) => state.palette)
  const addSounds = useRuntime((state) => state.addSounds)
  const dropSound = useRuntime((state) => state.dropSound)
  const notify = useRuntime((state) => state.notify)
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)

  const take = async (files: FileList | null) => {
    const audio = [...(files ?? [])].filter(
      (file) => file.type.startsWith('audio/') || /\.(wav|mp3|ogg|flac|m4a|aac)$/i.test(file.name),
    )
    if (audio.length === 0) return
    setBusy(true)
    const added = await addSounds(audio)
    setBusy(false)
    if (added.length > 0) notify(`added ${added.join(', ')}`)
  }

  return (
    <section
      className="panel-section palette"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        void take(event.dataTransfer.files)
      }}
    >
      <h3>
        sounds
        <button
          className="mini"
          onClick={() => setImporting((open) => !open)}
          aria-label="Import a sample bank"
          title="Import a bank"
        >
          ↓
        </button>
        <button className="mini" onClick={() => picker.current?.click()} aria-label="Add sounds" disabled={busy}>
          +
        </button>
      </h3>

      {importing && <BankImport onDone={() => setImporting(false)} />}
      <input
        ref={picker}
        className="visually-hidden"
        type="file"
        multiple
        accept="audio/*"
        aria-label="Add sound files"
        onChange={(event) => {
          void take(event.target.files)
          // Cleared so picking the same file twice still fires a change.
          event.target.value = ''
        }}
      />

      <MissingSounds />

      {palette.length === 0 ? (
        <p className="hint palette-empty">
          drop audio files here, or use +. They are kept on this device and play by name: <code>s(&quot;kick&quot;)</code>
        </p>
      ) : (
        <ul>
          {palette.map((entry) => (
            <li key={entry.name}>
              <button
                className={`entry sound ${preview === entry.name ? 'current' : ''}`}
                onClick={() => {
                  // Straight from the blob rather than through the scheduler:
                  // hearing what a file is should not need the transport
                  // running, or a boundary to land on.
                  const audio = new Audio(URL.createObjectURL(entry.blob))
                  setPreview(entry.name)
                  audio.onended = () => setPreview(null)
                  void audio.play().catch(() => setPreview(null))
                }}
                title={`Play ${entry.name}`}
              >
                <span className="entry-name">{entry.name}</span>
                <code className="entry-code">{formatBytes(entry.size)}</code>
              </button>
              <button className="mini" onClick={() => void dropSound(entry.name)} aria-label={`Delete sound ${entry.name}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * What the project asks for that nothing here can play.
 *
 * The palette is device-local, so a project that arrived from somewhere else
 * can name sounds this browser has never had — and superdough answers an
 * unknown sound with silence and a line in Strudel's logger, which nobody is
 * reading. The symptom is a track that does not sound and no clue which name
 * is at fault; this is the clue.
 */
function MissingSounds() {
  const project = useProject((state) => state.project)
  const available = useRuntime((state) => state.available)

  // `null` means nothing has registered yet — before the audio context starts
  // every sound in the project is "missing", which is worse than saying
  // nothing.
  const missing = useMemo(() => (available ? missingSounds(project, new Set(available)) : []), [project, available])
  if (missing.length === 0) return null

  return (
    <p className="inline-warning missing-sounds" role="status">
      {missing.length === 1 ? 'This sound is' : `These ${missing.length} sounds are`} not on this device, so{' '}
      {missing.length === 1 ? 'it' : 'they'} will play as silence — add the file, or import the bank it came from:
      <span className="missing-list">
        {missing.map((use) => (
          <span key={use.name} title={`used by ${use.where.join(', ')}`}>
            {use.name}
          </span>
        ))}
      </span>
    </p>
  )
}

/**
 * Pulling a bank off the network into the palette.
 *
 * Two steps rather than one, on purpose. Strudel's `samples('github:…')` is a
 * single call that leaves the sounds on the network for ever; this fetches the
 * *map* first and shows what is in it, so the download is a thing chosen with
 * its size in view rather than a side effect of naming a bank. Dirt-Samples is
 * a couple of thousand files.
 */
function BankImport({ onDone }: { onDone: () => void }) {
  const previewBank = useRuntime((state) => state.previewBank)
  const importBank = useRuntime((state) => state.importBank)
  const progress = useRuntime((state) => state.importing)
  const notify = useRuntime((state) => state.notify)

  const [source, setSource] = useState('github:tidalcycles/dirt-samples')
  const [sounds, setSounds] = useState<BankSound[] | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [looking, setLooking] = useState(false)

  const look = async () => {
    setLooking(true)
    setError(null)
    try {
      const found = await previewBank(source)
      setSounds(found)
      setChosen(new Set())
      if (found.length === 0) setError('that map has no sounds this can store')
    } catch (failure) {
      setSounds(null)
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setLooking(false)
    }
  }

  const take = async () => {
    const wanted = (sounds ?? []).filter((sound) => chosen.has(sound.name))
    if (wanted.length === 0) return
    const added = await importBank(wanted)
    if (added.length > 0) notify(`imported ${added.length} sound${added.length === 1 ? '' : 's'}`)
    onDone()
  }

  const files = (sounds ?? []).filter((sound) => chosen.has(sound.name)).reduce((n, sound) => n + sound.urls.length, 0)

  return (
    <div className="bank-import">
      <label className="field bank-source">
        <span>bank</span>
        <input
          value={source}
          onChange={(event) => setSource(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && void look()}
          aria-label="Sample bank"
          placeholder="github:tidalcycles/dirt-samples"
        />
      </label>
      <div className="bank-actions">
        <button onClick={() => void look()} disabled={looking || !!progress}>
          {looking ? 'looking…' : 'look'}
        </button>
        <button onClick={onDone} disabled={!!progress}>
          close
        </button>
      </div>

      {error && <p className="inline-error">{error}</p>}

      {progress && (
        <p className="hint" role="status">
          downloading {progress.done} of {progress.total}…
        </p>
      )}

      {sounds && sounds.length > 0 && !progress && (
        <>
          <p className="hint">
            {sounds.length} sounds. Pick what you want — every one is a download, and they are kept on this device.
          </p>
          <ul className="bank-list">
            {sounds.map((sound) => (
              <li key={sound.name}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={chosen.has(sound.name)}
                    onChange={(event) =>
                      setChosen((was) => {
                        const next = new Set(was)
                        if (event.target.checked) next.add(sound.name)
                        else next.delete(sound.name)
                        return next
                      })
                    }
                  />
                  {sound.name}
                  {sound.urls.length > 1 && <em> ×{sound.urls.length}</em>}
                </label>
              </li>
            ))}
          </ul>
          <button onClick={() => void take()} disabled={files === 0}>
            {files === 0 ? 'nothing chosen' : `download ${files} file${files === 1 ? '' : 's'}`}
          </button>
        </>
      )}
    </div>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function Section({ title, onAdd, children }: { title: string; onAdd: () => void; children: React.ReactNode }) {
  return (
    <section className="panel-section">
      <h3>
        {title}
        <button className="mini" onClick={onAdd} aria-label={`Add ${title.slice(0, -1)}`}>
          +
        </button>
      </h3>
      <ul>{children}</ul>
    </section>
  )
}
