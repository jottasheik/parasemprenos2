import { driveObjectUrl, uploadDrive } from './drive'

export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())
export const phases = { inicio: 'Nosso início', namoro: 'Namoro', noivado: 'Noivado', casados: 'Casados' }
export type Phase = keyof typeof phases
export type Row = Record<string, any>
export async function upload(bucket: string, coupleId: string, file: FormDataEntryValue | null) {
  if (!(file instanceof File) || !file.size) return null
  const allowed = bucket === 'contracts' ? /^application\/pdf$/ : bucket === 'proposals-audio' ? /^audio\// : /^image\/(jpeg|png|webp|gif|avif)$/
  if (!allowed.test(file.type)) throw new Error('Formato de arquivo inválido.')
  if (file.size > (bucket === 'proposals-audio' ? 25 : 15) * 1024 * 1024) throw new Error('O arquivo excede o tamanho permitido.')
  return uploadDrive(coupleId,file)
}
export const mediaUrl = driveObjectUrl
export const dateLabel = (date: string) => date ? new Date(date.slice(0,10) + 'T12:00:00').toLocaleDateString('pt-BR') : ''
export const money = (amount: number) => amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

