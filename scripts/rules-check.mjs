// Live check of firestore.rules: makes test islands, tries allowed and forbidden
// writes, prints PASS/FAIL. Delete the test islands afterwards:
//   firebase firestore:delete islands/<id> -r --project randomap-app
import { initializeApp } from 'firebase/app'
import { getAuth, signInAnonymously } from 'firebase/auth'
import { doc, getFirestore, increment, serverTimestamp, setDoc, setLogLevel, updateDoc, writeBatch } from 'firebase/firestore/lite'

setLogLevel('silent')

const app = initializeApp({ apiKey: 'AIzaSyDR6aECInlMvuQTCl4XYBNuaSXrEVVoP0k', authDomain: 'randomap-app.firebaseapp.com', projectId: 'randomap-app' })
const db = getFirestore(app)
const { user } = await signInAnonymously(getAuth(app))
const id = `ruletest-${Date.now()}`
const params = { seaLevel: 0, roughness: 1, rivers: 1, towns: 4 }
const base = () => ({ seed: 'rule-test', params, createdBy: user.uid, createdAt: serverTimestamp(), likes: 0 })
const like = (target, on) => {
  const b = writeBatch(db)
  const ref = doc(db, 'islands', target, 'likes', user.uid)
  if (on) b.set(ref, { at: serverTimestamp() })
  else b.delete(ref)
  b.update(doc(db, 'islands', target), { likes: increment(on ? 1 : -1) })
  return b.commit()
}
let failures = 0
async function check(name, expectOk, fn) {
  let ok = true
  try { await fn() } catch { ok = false }
  const pass = ok === expectOk
  if (!pass) failures++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name} (${ok ? 'allowed' : 'denied'})`)
}
await check('create valid island', true, () => setDoc(doc(db, 'islands', id), base()))
await check('create with likes preset', false, () => setDoc(doc(db, 'islands', id + 'b'), { ...base(), likes: 5 }))
await check('create with bad params', false, () => setDoc(doc(db, 'islands', id + 'c'), { ...base(), params: { ...params, towns: 99 } }))
await check('create with extra field', false, () => setDoc(doc(db, 'islands', id + 'd'), { ...base(), name: 'Rude words' }))
await check('create as someone else', false, () => setDoc(doc(db, 'islands', id + 'e'), { ...base(), createdBy: 'other' }))
await check('overwrite existing island', false, () => setDoc(doc(db, 'islands', id), base()))
await check('bump likes without a like', false, () => updateDoc(doc(db, 'islands', id), { likes: increment(1) }))
await check('change seed', false, () => updateDoc(doc(db, 'islands', id), { seed: 'other' }))
await check('like', true, () => like(id, true))
await check('like twice', false, () => like(id, true))
await check('unlike', true, () => like(id, false))
await check('unlike twice', false, () => like(id, false))
console.log(failures ? `${failures} FAILED` : 'all rules checks passed', '| test island:', id)
process.exit(failures ? 1 : 0)
