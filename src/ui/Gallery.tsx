import * as Comlink from 'comlink'
import { useEffect, useRef, useState } from 'react'
import { DEFAULT_PARAMS } from '../gen/island'
import { writeState, type MapState } from '../gen/params'
import type { GeneratorApi } from '../gen/worker'
import type { GalleryIsland } from '../gallery/store'
import { dailySeed, utcDay } from './seedWords'

// ---- thumbnails: rebuilt from the seed in their own worker, one at a time ----
interface Thumb { url: string; name: string }
const thumbs = new Map<string, Promise<Thumb>>()
let thumbApi: Comlink.Remote<GeneratorApi> | null = null
let queue: Promise<unknown> = Promise.resolve()

function thumbnail(state: MapState): Promise<Thumb> {
  const key = writeState(state)
  let p = thumbs.get(key)
  if (!p) {
    thumbApi ??= Comlink.wrap<GeneratorApi>(new Worker(new URL('../gen/worker.ts', import.meta.url), { type: 'module' }))
    const api = thumbApi
    p = queue.then(() => api.thumbnail(state.seed, state.params, 240)).then((r) => ({ url: URL.createObjectURL(r.blob), name: r.name }))
    queue = p.catch(() => {})
    thumbs.set(key, p)
  }
  return p
}

function useThumb(state: MapState): Thumb | null {
  const [thumb, setThumb] = useState<Thumb | null>(null)
  const key = writeState(state)
  useEffect(() => {
    let live = true
    thumbnail(state).then((t) => live && setThumb(t), () => {})
    return () => { live = false }
    // state is fully described by key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return thumb
}

const store = () => import('../gallery/store')

interface Props {
  open: boolean
  onClose: () => void
  onPick: (state: MapState) => void
  /** Bumped after a save so the list shows the new island. */
  version: number
}

export function Gallery({ open, onClose, onPick, version }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [order, setOrder] = useState<'top' | 'new'>('top')
  const [liked, setLiked] = useState<Set<string>>(new Set())
  const [attempt, setAttempt] = useState(0)
  const [likeError, setLikeError] = useState('')
  // results are tagged with the request they answer, so a new request shows "loading" without resetting state
  const request = `${order}:${version}:${attempt}`
  const [loaded, setLoaded] = useState<{ request: string; items?: GalleryIsland[]; error?: string } | null>(null)
  const current = loaded?.request === request ? loaded : null
  const items = current?.items ?? null
  const error = current?.error ?? likeError

  useEffect(() => {
    const d = dialog.current!
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  useEffect(() => {
    if (!open) return
    let live = true
    store()
      .then(async (s) => {
        const list = await s.listIslands(order)
        if (!live) return
        setLoaded({ request, items: list })
        const mine = await s.likedIds(list.map((i) => i.id))
        if (live) setLiked(mine)
      })
      .catch(() => live && setLoaded({ request, error: 'The gallery could not load. Check your connection and try again.' }))
    return () => { live = false }
  }, [open, order, request])

  const toggleLike = async (item: GalleryIsland) => {
    const was = liked.has(item.id)
    const bump = (d: number) => setLoaded((l) => l && { ...l, items: l.items?.map((i) => (i.id === item.id ? { ...i, likes: i.likes + d } : i)) })
    setLikeError('')
    setLiked((s) => { const n = new Set(s); if (was) n.delete(item.id); else n.add(item.id); return n })
    bump(was ? -1 : 1)
    try {
      await (await store()).setLiked(item.id, !was)
    } catch {
      setLiked((s) => { const n = new Set(s); if (was) n.add(item.id); else n.delete(item.id); return n })
      bump(was ? 1 : -1)
      setLikeError('That like did not go through. Try again in a moment.')
    }
  }

  const pick = (state: MapState) => { onPick(state); onClose() }
  const today = { seed: dailySeed(), params: { ...DEFAULT_PARAMS } }

  return (
    <dialog ref={dialog} className="gallery" aria-labelledby="gallery-title" onClose={onClose}
      {...{ closedby: 'any' }}>
      <div className="sheet-head">
        <h1 id="gallery-title">Gallery</h1>
        <button type="button" className="btn close" onClick={onClose} aria-label="Close gallery">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>

      {open && <Daily state={today} onPick={pick} />}

      <div className="gallery-bar">
        <h2>Saved by visitors</h2>
        <div className="seg small" role="group" aria-label="Sort islands">
          <button type="button" aria-pressed={order === 'top'} onClick={() => setOrder('top')}>Most liked</button>
          <button type="button" aria-pressed={order === 'new'} onClick={() => setOrder('new')}>Newest</button>
        </div>
      </div>

      {error && (
        <p className="gallery-msg" role="alert">
          {error} <button type="button" className="btn" onClick={() => { setLikeError(''); setAttempt((n) => n + 1) }}>Try again</button>
        </p>
      )}
      {!error && items === null && <p className="gallery-msg">Unrolling the charts…</p>}
      {items?.length === 0 && <p className="gallery-msg">No islands saved yet. Save one from the seed bar and it will appear here.</p>}
      {items && items.length > 0 && (
        <ul className="cards">
          {items.map((item) => (
            <Card key={item.id} item={item} liked={liked.has(item.id)} onPick={pick} onLike={() => toggleLike(item)} />
          ))}
        </ul>
      )}
    </dialog>
  )
}

function Daily({ state, onPick }: { state: MapState; onPick: (s: MapState) => void }) {
  const thumb = useThumb(state)
  const date = new Date(`${utcDay()}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <section className="daily" aria-labelledby="daily-title">
      <div className="thumb">{thumb && <img src={thumb.url} alt="" width={240} height={240} />}</div>
      <div className="daily-text">
        <h2 id="daily-title">Island of the day</h2>
        <p className="daily-name">{thumb?.name ?? '…'}</p>
        <p className="daily-date">{date}. The same island for everyone, new at midnight UTC.</p>
        <button type="button" className="btn wide" onClick={() => onPick(state)}>Open today’s island</button>
      </div>
    </section>
  )
}

function Card({ item, liked, onPick, onLike }: { item: GalleryIsland; liked: boolean; onPick: (s: MapState) => void; onLike: () => void }) {
  const thumb = useThumb(item.state)
  const name = thumb?.name ?? 'Island'
  return (
    <li className="card">
      <button type="button" className="card-open" onClick={() => onPick(item.state)} aria-label={`Open ${name}`}>
        <span className="thumb">{thumb && <img src={thumb.url} alt="" width={240} height={240} loading="lazy" />}</span>
        <span className="card-name">{thumb?.name ?? '…'}</span>
      </button>
      <button type="button" className="like" aria-pressed={liked} onClick={onLike} aria-label={`Like ${name}, ${item.likes} ${item.likes === 1 ? 'like' : 'likes'}`}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z" /></svg>
        {item.likes}
      </button>
    </li>
  )
}
