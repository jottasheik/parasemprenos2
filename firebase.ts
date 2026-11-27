import { initializeApp } from 'firebase/app'
import { getAuth, type User } from 'firebase/auth'
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, getFirestore,
  onSnapshot, runTransaction, setDoc, updateDoc, writeBatch
} from 'firebase/firestore'
import type { Row } from './api'

const { VITE_FIREBASE_API_KEY: apiKey, VITE_FIREBASE_AUTH_DOMAIN: authDomain,
  VITE_FIREBASE_PROJECT_ID: projectId, VITE_FIREBASE_APP_ID: appId } = import.meta.env
const app = apiKey && authDomain && projectId && appId
  ? initializeApp({ apiKey, authDomain, projectId, appId }) : null
export const auth = app ? getAuth(app) : null
const db = app ? getFirestore(app) : null

const profileRef = (uid: string) => doc(db!, 'profiles', uid)
const coupleRef = (id: string) => doc(db!, 'couples', id)
const items = (id: string, table: string) => collection(coupleRef(id), table)
const item = (id: string, table: string, key: string) => doc(items(id, table), key)
const dateTime = () => new Date().toISOString()

export async function loadProfile(user: User, fullName?: string): Promise<Row> {
  const ref = profileRef(user.uid)
  const current = await getDoc(ref)
  if (current.exists()) {
    const data = current.data()
    if (fullName && data.couple_id === null && data.full_name !== fullName) {
      await updateDoc(ref, { full_name: fullName })
      return { ...data, full_name: fullName, id: user.uid }
    }
    return { ...data, id: user.uid }
  }
  const data = { full_name: fullName || user.displayName || 'Meu perfil', couple_id: null }
  await setDoc(ref, data)
  return { ...data, id: user.uid }
}

export async function loadCouple(id: string) {
  const snap = await getDoc(coupleRef(id))
  if (!snap.exists()) throw new Error('Casal indisponível.')
  return { ...snap.data(), id } as Row
}

export async function linkCouple(user: User, profile: Row, code?: string) {
  const batch = writeBatch(db!)
  if (code) {
    const key = code.toUpperCase().trim()
    if (!/^[A-Z2-9]{6}$/.test(key)) throw new Error('Informe um código de seis caracteres.')
    const ref = doc(db!, 'invites', key)
    const invite = await getDoc(ref)
    if (!invite.exists()) throw new Error('Código inválido ou já utilizado.')
    const id = invite.data().couple_id
    batch.update(ref, { used_by: user.uid })
    batch.update(coupleRef(id), { user_b: user.uid, name_b: profile.full_name })
    batch.update(profileRef(user.uid), { couple_id: id })
  } else {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    const key = Array.from(crypto.getRandomValues(new Uint8Array(6)), n => chars[n & 31]).join('')
    const ref = doc(collection(db!, 'couples'))
    batch.set(ref, {
      user_a: user.uid, name_a: profile.full_name, user_b: null, name_b: null, invite_code: key,
      status: 'inicio', created_at: dateTime(), dating_date: null, engagement_date: null, wedding_date: null, wedding_at: null,
      wedding_budget: 0, user_a_confirmed_wedding: false, user_b_confirmed_wedding: false, pending: null
    })
    batch.set(doc(db!, 'invites', key), { couple_id: ref.id, used_by: null })
    batch.update(profileRef(user.uid), { couple_id: ref.id })
  }
  try { await batch.commit() }
  catch(error) {
    if (code && (error as {code?:string}).code === 'permission-denied') throw new Error('Código inválido ou já utilizado.')
    throw error
  }
}

export const planningTables = ['wedding_vendors','wedding_installments','guest_households','wedding_guests','wedding_tasks','wedding_inspirations']
const memoryTables = ['photos','bouquets','trips','memory_interactions']
// Listen to the parent and collections used by the active screen. Capsules use get-only bodies.
export function watchCouple(id: string, page: string, planning: boolean, refresh: () => void, fail: (error: Error) => void) {
  const tables = ['proposals']
  if (memoryTables.includes(page)) tables.push(page, 'memory_interactions')
  if (page === 'album') tables.push('photos','bouquets','trips')
  if (page === 'capsules') tables.push('capsules','memory_interactions')
  if (page === 'wedding' && planning) tables.push(...planningTables)
  const stops = [onSnapshot(coupleRef(id), refresh, fail), ...tables.map(table => onSnapshot(items(id, table), refresh, fail))]
  return () => stops.forEach(stop => stop())
}

export async function listRows(id: string, table: string): Promise<Row[]> {
  const result = await getDocs(items(id, table))
  return result.docs.map(snapshot => ({ ...snapshot.data(), id: snapshot.id }))
}

export async function insertRow(table: string, record: Row) {
  const { couple_id, ...data } = record
  const fields = { ...data, created_at: dateTime() }
  if (table === 'wedding_vendors') Object.assign(fields, { kanban_stage: 'pesquisando' })
  if (table === 'wedding_installments') Object.assign(fields, { is_paid: false })
  if (table === 'wedding_guests') Object.assign(fields, { rsvp_status: 'pendente' })
  if (table === 'wedding_tasks') Object.assign(fields, { category: 'geral', is_completed: false })
  if (table === 'memory_interactions' && data.interaction_type === 'reaction') {
    const key = [data.target_id, data.user_id, ['❤️','🌻','😍'].indexOf(data.content)].join('_')
    await setDoc(item(couple_id, table, key), fields)
    return
  }
  await addDoc(items(couple_id, table), fields)
}

export async function updateRow(id: string, table: string, key: string, patch: Row) {
  await updateDoc(item(id, table, key), patch)
}

export async function removeReaction(id: string, key: string) {
  await deleteDoc(item(id, 'memory_interactions', key))
}

export async function sendProposal(id: string, user: User, letter: string, audio: string | null) {
  const ref = coupleRef(id)
  const proposal = doc(items(id, 'proposals'))
  await runTransaction(db!, async tx => {
    const couple = (await tx.get(ref)).data()
    if (!couple?.user_b || couple.pending || !['inicio','namoro'].includes(couple.status)) throw new Error('Pedido indisponível.')
    tx.set(proposal, { sender_id: user.uid, target_status: couple.status === 'inicio' ? 'namoro' : 'noivado',
      status: 'pending', message: letter.trim(), audio_url: audio, response_message: null, created_at: dateTime() })
    tx.update(ref, { pending: proposal.id })
  })
}

const checklist = [
  ['civil-prazos','Civil','Consultar prazos e documentos para habilitação'],
  ['civil-testemunhas','Civil','Definir testemunhas do casamento civil'],
  ['civil-cartorio','Civil','Agendar a habilitação no cartório'],
  ['religiosa-requisitos','Religiosa','Consultar requisitos da cerimônia religiosa'],
  ['religiosa-curso','Religiosa','Verificar e agendar o curso de noivos'],
  ['religiosa-documentos','Religiosa','Confirmar documentos e ensaio da cerimônia']
]

export async function answerProposal(id: string, proposalId: string, accepted: boolean, date: string, reply?: string) {
  const ref = coupleRef(id)
  const proposal = item(id, 'proposals', proposalId)
  await runTransaction(db!, async tx => {
    const couple = (await tx.get(ref)).data()
    const data = (await tx.get(proposal)).data()
    if (!couple || couple.pending !== proposalId || !data || data.status !== 'pending') throw new Error('Pedido indisponível.')
    tx.update(proposal, { status: accepted ? 'accepted' : 'declined', response_message: accepted ? null : reply?.trim() || null })
    if (!accepted) { tx.update(ref, { pending: null }); return }
    const engagement = data.target_status === 'noivado'
    tx.update(ref, { pending: null, status: data.target_status, [engagement ? 'engagement_date' : 'dating_date']: date })
    if (engagement) for (const [key,category,title] of checklist) tx.set(item(id, 'wedding_tasks', key),
      { title, category, assignee: 'ambos', due_date: null, is_completed: false, created_at: dateTime() })
  })
}

export async function setWeddingSettings(id: string, budget: number, date: string | null) {
  await runTransaction(db!, async tx => {
    const ref = coupleRef(id)
    const couple = (await tx.get(ref)).data()
    if (!couple) throw new Error('Casal indisponível.')
    const planned = couple.status === 'casados' ? couple.wedding_date : date
    const reset = planned !== couple.wedding_date
    tx.update(ref, { wedding_budget: budget, wedding_date: planned,
      wedding_at: planned ? new Date(planned + 'T00:00:00-03:00') : null,
      user_a_confirmed_wedding: reset ? false : couple.user_a_confirmed_wedding,
      user_b_confirmed_wedding: reset ? false : couple.user_b_confirmed_wedding })
  })
}

export async function confirmWedding(id: string, uid: string) {
  await runTransaction(db!, async tx => {
    const ref = coupleRef(id)
    const couple = (await tx.get(ref)).data()
    if (!couple || couple.status !== 'noivado') throw new Error('Confirmação indisponível.')
    const a = couple.user_a_confirmed_wedding || couple.user_a === uid
    const b = couple.user_b_confirmed_wedding || couple.user_b === uid
    tx.update(ref, { user_a_confirmed_wedding: a, user_b_confirmed_wedding: b, status: a && b ? 'casados' : 'noivado' })
  })
}

export async function saveCapsule(id: string, uid: string, fields: Row) {
  const { title, content, ...gate } = fields
  const meta = doc(items(id, 'capsules'))
  const batch = writeBatch(db!)
  batch.set(meta, { ...gate, author_id: uid, created_at: dateTime(),
    unlock_at: gate.unlock_date ? new Date(gate.unlock_date + 'T00:00:00-03:00') : null })
  batch.set(item(id, 'capsule_letters', meta.id), { title, content })
  await batch.commit()
}

export async function listCapsules(id: string, phase: string, date: string) {
  const phases = ['inicio','namoro','noivado','casados']
  const rows = await listRows(id, 'capsules')
  return Promise.all(rows.sort((a,b) => b.created_at.localeCompare(a.created_at)).map(async row => {
    const open = row.unlock_type === 'date' ? row.unlock_date <= date : phases.indexOf(phase) >= phases.indexOf(row.unlock_milestone)
    if (!open) return { ...row, content: null } as Row
    try {
      const letter = await getDoc(item(id, 'capsule_letters', row.id))
      return { ...row, ...letter.data(), content: letter.data()?.content ?? null } as Row
    } catch (error) {
      if ((error as {code?: string}).code !== 'permission-denied') throw error
      return { ...row, content: null } as Row
    }
  }))
}

