// The public gallery in Firestore. Loaded only when someone opens the gallery
// or saves an island, so the map never waits for Firebase.
//
// Only the seed and settings are stored: every picture and name is rebuilt
// from them, so nobody can put their own text or images in the gallery.
import { initializeApp } from 'firebase/app'
import { getAuth, signInAnonymously, type User } from 'firebase/auth'
import {
  collection, doc, getDoc, getDocs, getFirestore, increment, limit, orderBy, query,
  serverTimestamp, setDoc, writeBatch, type Timestamp,
} from 'firebase/firestore/lite'
import { DEFAULT_PARAMS } from '../gen/island'
import { PARAM_SPECS, writeState, type MapState } from '../gen/params'
import { hashSeed } from '../gen/random'

// Public web config: it identifies the project, access is decided by firestore.rules.
const app = initializeApp({
  apiKey: 'AIzaSyDR6aECInlMvuQTCl4XYBNuaSXrEVVoP0k',
  authDomain: 'randomap-app.firebaseapp.com',
  projectId: 'randomap-app',
  appId: '1:351076306174:web:d0f9e20c98b0ec5baa29af',
})
const auth = getAuth(app)
const db = getFirestore(app)

export interface GalleryIsland {
  id: string
  state: MapState
  likes: number
  createdAt: Date | null
}

let signingIn: Promise<User> | null = null
function user(): Promise<User> {
  if (auth.currentUser) return Promise.resolve(auth.currentUser)
  signingIn ??= signInAnonymously(auth).then((c) => c.user).finally(() => { signingIn = null })
  return signingIn
}

/** The same island always gets the same id, so saving it twice finds the first copy. */
export function islandId(state: MapState): string {
  const key = writeState(state)
  return hashSeed(key).toString(36) + key.length.toString(36)
}

/** Saves the island; false if it was already in the gallery. */
export async function saveIsland(state: MapState): Promise<{ id: string; created: boolean }> {
  const u = await user()
  const id = islandId(state)
  const ref = doc(db, 'islands', id)
  if ((await getDoc(ref)).exists()) return { id, created: false }
  const params = Object.fromEntries(PARAM_SPECS.map((p) => [p.key, state.params[p.key]]))
  await setDoc(ref, { seed: state.seed, params, createdBy: u.uid, createdAt: serverTimestamp(), likes: 0 })
  return { id, created: true }
}

export async function listIslands(order: 'top' | 'new', count = 24): Promise<GalleryIsland[]> {
  const q = query(collection(db, 'islands'), orderBy(order === 'top' ? 'likes' : 'createdAt', 'desc'), limit(count))
  const snap = await getDocs(q)
  return snap.docs.map((d) => {
    const data = d.data()
    return {
      id: d.id,
      state: { seed: data.seed, params: { ...DEFAULT_PARAMS, ...data.params } },
      likes: data.likes ?? 0,
      createdAt: (data.createdAt as Timestamp | null)?.toDate() ?? null,
    }
  })
}

/** Which of these islands the current visitor has liked. */
export async function likedIds(ids: string[]): Promise<Set<string>> {
  const u = await user()
  const found = await Promise.all(ids.map(async (id) => ((await getDoc(doc(db, 'islands', id, 'likes', u.uid))).exists() ? id : null)))
  return new Set(found.filter((id): id is string => id !== null))
}

/** Like or unlike; the count and the visitor's like change together or not at all. */
export async function setLiked(id: string, liked: boolean): Promise<void> {
  const u = await user()
  const batch = writeBatch(db)
  const likeRef = doc(db, 'islands', id, 'likes', u.uid)
  if (liked) batch.set(likeRef, { at: serverTimestamp() })
  else batch.delete(likeRef)
  batch.update(doc(db, 'islands', id), { likes: increment(liked ? 1 : -1) })
  await batch.commit()
}
