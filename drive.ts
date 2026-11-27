import { useSyncExternalStore } from 'react'

type TokenResponse = { access_token?: string; expires_in: number; error?: string }
type TokenClient = { requestAccessToken: (options: { prompt: string }) => void }
type PickerDocument = { id: string }
type PickerResult = { action: string; docs?: PickerDocument[] }

interface GoogleApis {
  accounts: { oauth2: { initTokenClient(options: {
    client_id: string; scope: string; callback: (response: TokenResponse) => void;
    error_callback: () => void
  }): TokenClient } }
  picker: {
    DocsView: new () => { setIncludeFolders(value: boolean): void; setSelectFolderEnabled(value: boolean): void }
    PickerBuilder: new () => {
      addView(view: unknown): void; setOAuthToken(token: string): void; setDeveloperKey(key: string): void;
      setAppId(id: string): void; setCallback(callback: (data: PickerResult) => void): void;
      build(): { setVisible(visible: boolean): void }
    }
  }
}
const browser = window as Window & { google?: GoogleApis; gapi?: { load(name: string, cb: () => void): void } }
const env = import.meta.env
const folder = env.VITE_GOOGLE_DRIVE_FOLDER_ID
const client = env.VITE_GOOGLE_DRIVE_CLIENT_ID
// Google Picker needs its own Google Cloud API key, restricted to the Picker API.
// The Firebase browser key is restricted to Firebase services and is not a valid substitute.
const apiKey = env.VITE_GOOGLE_PICKER_API_KEY
const projectNumber = String(env.VITE_FIREBASE_APP_ID || '').split(':')[1]
export const driveConfigured = Boolean(folder && client && apiKey && projectNumber)
export const driveFolderUrl = folder ? 'https://drive.google.com/drive/folders/' + encodeURIComponent(folder) : ''
const api = 'https://www.googleapis.com/drive/v3/files'
const scripts = new Map<string, Promise<void>>()
let token = ''
let expiration = 0
let revision = 0
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

const notify = () => { revision++; listeners.forEach(fn => fn()) }
const subscribe = (fn: () => void) => { listeners.add(fn); return () => {listeners.delete(fn)} }
export const useDriveRevision = () => useSyncExternalStore(subscribe, () => revision)
export const driveConnected = () => Boolean(token && Date.now() < expiration)

export function disconnectDrive() {
  clearTimeout(timer)
  token = ''; expiration = 0; notify()
}

function loadScript(src: string) {
  const existing = scripts.get(src)
  if (existing) return existing
  const loading = new Promise<void>((resolve, reject) => {
    const node = document.createElement('script')
    node.src = src
    node.onload = () => resolve()
    node.onerror = () => { node.remove(); scripts.delete(src); reject(new Error('Não foi possível carregar o Google Drive.')) }
    document.head.append(node)
  })
  scripts.set(src, loading)
  return loading
}

export function prepareDrive() {
  if (driveConfigured) void loadScript('https://accounts.google.com/gsi/client').catch(() => undefined)
}

async function driveFetch(url: string, options?: RequestInit) {
  if (!driveConnected()) throw new Error('Conecte seu Google Drive para acessar o arquivo.')
  const response = await fetch(url, { ...options, headers: { ...options?.headers, Authorization: 'Bearer ' + token } })
  if (response.status === 401) disconnectDrive()
  if (!response.ok) throw new Error(response.status === 403 || response.status === 404
    ? 'O Google Drive não liberou este arquivo para sua conta. Confira se você selecionou a pasta compartilhada.'
    : 'O Google Drive retornou um erro (' + response.status + ').')
  return response
}

const metadataUrl = (id: string, fields: string) => api + '/' + encodeURIComponent(id) + '?fields=' + encodeURIComponent(fields)

export async function connectDrive() {
  if (!driveConfigured) throw new Error('O cliente OAuth do Google Drive ainda precisa ser configurado.')
  await loadScript('https://accounts.google.com/gsi/client')
  const granted = await new Promise<TokenResponse>((resolve, reject) => {
    const oauth = browser.google!.accounts.oauth2.initTokenClient({
      client_id: client, scope: 'https://www.googleapis.com/auth/drive.file', callback: resolve,
      error_callback: () => reject(new Error('A autorização do Google Drive foi interrompida.'))
    })
    oauth.requestAccessToken({ prompt: '' })
  })
  if (!granted.access_token) throw new Error('O Google Drive não concedeu acesso.')
  token = granted.access_token
  expiration = Date.now() + Math.max(1, Number(granted.expires_in) - 30) * 1000
  clearTimeout(timer)
  timer = setTimeout(disconnectDrive, expiration - Date.now())
  notify()
  try { await driveFetch(metadataUrl(folder, 'id,capabilities(canAddChildren)')); return }
  catch { await authorizeDriveItem(true) }
}

export async function authorizeDriveItem(selectFolder = false) {
  if (!driveConnected()) throw new Error('Conecte o Google Drive primeiro.')
  if (!apiKey) throw new Error('Configure uma chave exclusiva do Google Picker em VITE_GOOGLE_PICKER_API_KEY.')
  await loadScript('https://apis.google.com/js/api.js')
  await new Promise<void>(resolve => browser.gapi!.load('picker', resolve))
  const picker = browser.google!.picker
  const builder = new picker.PickerBuilder()
  const view = new picker.DocsView()
  view.setIncludeFolders(true); view.setSelectFolderEnabled(selectFolder)
  builder.addView(view)
  builder.setOAuthToken(token); builder.setDeveloperKey(apiKey); builder.setAppId(projectNumber)
  const picked = await new Promise<string>((resolve, reject) => {
    builder.setCallback(data => {
      if (data.action === 'picked' && data.docs?.[0]) resolve(data.docs[0].id)
      if (data.action === 'cancel') reject(new Error('Seleção do Drive cancelada.'))
    })
    builder.build().setVisible(true)
  })
  if (selectFolder && picked !== folder) throw new Error('Selecione a pasta privada combinada para o casal.')
  notify()
}

export async function uploadDrive(coupleId: string, file: File): Promise<string> {
  const parent = await driveFetch(metadataUrl(folder, 'capabilities(canAddChildren)'))
  if (!(await parent.json()).capabilities?.canAddChildren) throw new Error('Sua conta precisa ser editora da pasta do casal.')
  const boundary = 'psn_' + crypto.randomUUID()
  const metadata = JSON.stringify({
    name: file.name, mimeType: file.type, parents: [folder], appProperties: { coupleId }
  })
  const body = new Blob([
    '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + metadata + '\r\n',
    '--' + boundary + '\r\nContent-Type: ' + file.type + '\r\n\r\n', file,
    '\r\n--' + boundary + '--\r\n'
  ])
  const response = await driveFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method:'POST', headers:{'Content-Type':'multipart/related; boundary=' + boundary}, body
  })
  const { id } = await response.json()
  return id as string
}

export async function driveObjectUrl(id: string) {
  const file = await driveFetch(api + '/' + encodeURIComponent(id) + '?alt=media')
  return URL.createObjectURL(await file.blob())
}

export type DriveFile = { id: string; name: string; capabilities: { canTrash: boolean } }
export async function listDriveFiles(coupleId: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(folder) || !/^[A-Za-z0-9]+$/.test(coupleId)) throw new Error('Pasta do casal inválida.')
  const files: DriveFile[] = []
  let pageToken = ''
  do {
    const params = new URLSearchParams({
      q: "'" + folder + "' in parents and trashed = false and appProperties has { key='coupleId' and value='" + coupleId + "' }",
      fields: 'nextPageToken,files(id,name,capabilities(canTrash))', orderBy: 'createdTime desc', pageSize: '100'
    })
    if(pageToken) params.set('pageToken',pageToken)
    const result = await driveFetch(api + '?' + params).then(response=>response.json())
    files.push(...result.files)
    pageToken = result.nextPageToken || ''
  } while(pageToken)
  return files
}

export async function trashDriveFile(coupleId: string, id: string) {
  const file = await driveFetch(metadataUrl(id, 'parents,appProperties,capabilities(canTrash)'))
  const data = await file.json()
  if (!data.parents?.includes(folder) || data.appProperties?.coupleId !== coupleId || !data.capabilities?.canTrash) {
    throw new Error('Sua conta não pode mandar este arquivo para a lixeira.')
  }
  await driveFetch(api + '/' + encodeURIComponent(id), {
    method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({trashed:true})
  })
  notify()
}

