import React, { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createUserWithEmailAndPassword, onAuthStateChanged, signInWithEmailAndPassword, signOut, updateProfile, type User } from 'firebase/auth'
import { answerProposal, auth, confirmWedding, linkCouple, listRows, loadCouple, loadProfile, sendProposal, watchCouple } from './firebase'
import { authorizeDriveItem, connectDrive, disconnectDrive, driveConfigured, driveConnected, driveFolderUrl, listDriveFiles, prepareDrive, trashDriveFile, useDriveRevision, type DriveFile } from './drive'
import { Bell, BookHeart, Camera, Flower2, Heart, LockKeyhole, Mail, Map, Plus, Settings, Sparkles, X } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import QRCode from 'qrcode'
import { dateLabel, mediaUrl, phases, today, upload } from './api'
import type { Phase, Row } from './api'
import { Memories, Capsules, Album, Media } from './memories'
import { Wedding } from './wedding'
import './style.css'

export type Run = (action: () => Promise<void>) => Promise<void>
export type Shared = { couple: Row; me: Row; people: Row[]; run: Run; revision: number }
export const person = (people: Row[], id: string) => people.find(p => p.id === id)?.full_name ?? 'Seu par'
export const form = (event: React.FormEvent<HTMLFormElement>) => { event.preventDefault(); return new FormData(event.currentTarget) }

function Auth({beginSignup,endSignup}:{beginSignup:()=>void;endSignup:(user:User|null)=>void}) {
  const [signup, setSignup] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    const data = form(event)
    if (!auth) return
    setBusy(true); setMessage('')
    try {
      const credentials = { email: String(data.get('email')), password: String(data.get('password')) }
      if (signup) {
        const name = String(data.get('name')).trim()
        if (!name) throw new Error('Informe seu nome.')
        beginSignup()
        try {
          const { user } = await createUserWithEmailAndPassword(auth, credentials.email, credentials.password)
          await updateProfile(user, { displayName: name })
          await loadProfile(user, name)
          endSignup(user)
        } catch (error) {
          try { if (auth.currentUser) await signOut(auth) }
          finally { endSignup(null) }
          throw error
        }
      } else {
        await signInWithEmailAndPassword(auth, credentials.email, credentials.password)
      }
    } catch (error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }
  return <main className="auth-shell">
    <section className="auth-art"><span className="signature"><Heart size={19}/> PARA SEMPRE NÓS</span>
      <div className="art-copy"><Flower2 size={56} strokeWidth={1}/><h1>Para sempre<br/><em>nós.</em></h1><p>Um lugar para guardar o que só vocês dois viveram.</p></div>
      <span className="art-caption"><LockKeyhole size={15}/> Um espaço privado para o casal</span>
    </section>
    <section className="auth-panel"><div className="auth-form">
      <div className="brand-mark"><Heart size={24}/></div>
      <h2>{signup ? 'Criar conta' : 'Bem-vindos de volta'}</h2>
      <p>{signup ? 'Comecem a guardar a história de vocês.' : 'Entre para abrir o espaço de vocês.'}</p>
      <div className="switch"><button type="button" aria-pressed={!signup} onClick={() => {setSignup(false);setMessage('')}}>Entrar</button><button type="button" aria-pressed={signup} onClick={() => {setSignup(true);setMessage('')}}>Criar conta</button></div>
      <form onSubmit={submit} className="stack">
        {signup && <label>Seu nome<input name="name" autoComplete="name" required maxLength={100}/></label>}
        <label>E-mail<input name="email" type="email" autoComplete="email" placeholder="voce@exemplo.com" required/></label>
        <label>Senha<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} placeholder="Sua senha" minLength={6} required/></label>
        <button className="primary" disabled={!auth || busy}>{busy ? 'Só um instante…' : signup ? 'Criar minha conta' : 'Entrar no nosso espaço'}</button>
        {message && <p role="status" className="notice">{message}</p>}
        {!auth && <p className="notice">Conecte um projeto Firebase para habilitar o acesso.</p>}
      </form>
    </div></section>
  </main>
}

function Invite({ code }: { code: string }) {
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => { void QRCode.toDataURL(new URL('?convite=' + code, location.origin).href, { margin: 1, width: 160 }).then(setQr) }, [code])
  return <div className="invite"><div><strong>Convite do casal</strong><div className="invite-code">{code}</div><button type="button" onClick={async () => { try { await navigator.clipboard.writeText(code); setCopied(true) } catch { setCopied(false) } }}>{copied ? 'Código copiado' : 'Copiar código'}</button></div>{qr && <img src={qr} alt="QR Code do convite"/>}</div>
}

function Link({ run, user, me, created }: {run: Run; user: User; me: Row; created:()=>void}) {
  return <main className="center panel"><div className="brand-mark"><Heart/></div><h1>O espaço de vocês começa aqui</h1><p>Crie um convite ou use o código que seu par enviou.</p>
    <p>Ao criar seu espaço, você já pode escrever cartas na cápsula do tempo. Os pedidos ficam disponíveis quando seu par usar o convite.</p>
    <button className="primary" onClick={() => void run(async () => {await linkCouple(user, me);created()})}>Gerar código do casal</button>
    <form className="stack" onSubmit={e => {const data=form(e);void run(async () => {await linkCouple(user, me, String(data.get('code')))})}}>
      <label>Código do casal<input name="code" required maxLength={8} defaultValue={new URLSearchParams(location.search).get('convite') ?? ''}/></label><button>Vincular ao meu par</button>
    </form><button className="plain" onClick={() => void signOut(auth!)}>Sair</button>
  </main>
}

function Modal({ title, close, children, fullScreen=false }: {title:string; close:()=>void; children:React.ReactNode; fullScreen?:boolean}) {
  const ref = React.useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} onCancel={close} className={fullScreen?'proposal-screen':undefined}><header><h2>{title}</h2><button type="button" className="icon" aria-label="Fechar" onClick={close}><X/></button></header>{children}</dialog>
}

const sections = [
  ['inicio','Visão geral',Heart], ['capsules','Cartas',Mail], ['proposals','Pedidos',BookHeart],
  ['photos','Nossas fotos',Camera], ['bouquets','Buquês',Flower2], ['trips','Viagens',Map],
  ['wedding','Casamento',Settings], ['album','Álbum PDF',BookHeart]
] as const

function Dashboard({user}: {user: User}) {
  const [me, setMe] = useState<Row | null>()
  const [couple, setCouple] = useState<Row | null>(null)
  const [people, setPeople] = useState<Row[]>([])
  const [proposals, setProposals] = useState<Row[]>([])
  const [revision, setRevision] = useState(0)
  const [page, setPage] = useState('inicio')
  const [modal, setModal] = useState('')
  const [decline, setDecline] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [petals, setPetals] = useState(false)
  const [nostalgia, setNostalgia] = useState<Row>()
  const [day, setDay] = useState(today)
  const refresh = useCallback(async () => {
    const profile = await loadProfile(user)
    if (!profile.couple_id) {setMe(profile);setCouple(null);return}
    const [current, requests] = await Promise.all([loadCouple(profile.couple_id), listRows(profile.couple_id, 'proposals')])
    const members = [{ id: current.user_a, full_name: current.name_a, role_label: 'user_a' }]
    if (current.user_b) members.push({ id: current.user_b, full_name: current.name_b, role_label: 'user_b' })
    setMe({ ...profile, role_label: current.user_a === user.uid ? 'user_a' : 'user_b' })
    setCouple(current);setPeople(members)
    setProposals(requests.sort((a,b)=>b.created_at.localeCompare(a.created_at)));setRevision(r=>r+1)
  }, [user])
  const run: Run = async action => {
    setError('');setBusy(true)
    try {await action();await refresh()} catch (err) {setError((err as Error).message)}
    finally {setBusy(false)}
  }
  useEffect(() => {void refresh().catch(e=>setError(e.message))},[refresh])
  useEffect(() => {
    if (!couple?.id) return
    const stop = watchCouple(couple.id, page, ['noivado','casados'].includes(couple.status),
      ()=>void refresh().catch(e=>setError(e.message)), e=>setError(e.message))
    const timer = window.setInterval(() => setDay(today()), 30_000)
    return ()=> {window.clearInterval(timer);stop()}
  },[couple?.id,couple?.status,page,refresh])
  const phase:Phase = couple?.status ?? 'inicio'
  useEffect(() => {
    const previous = document.documentElement.dataset.theme
    document.documentElement.dataset.theme = phase
    if (previous && previous !== phase) {setPetals(true);const timer=setTimeout(()=>setPetals(false),2200);return()=>clearTimeout(timer)}
  },[phase])
  useEffect(() => {
    if (phase !== 'casados' || !couple?.id) return
    void Promise.all(['photos','bouquets','trips'].map(table=>listRows(couple.id, table))).then(results=>{
      const rows=results.flat().filter(row=>['inicio','namoro'].includes(row.phase_created))
      setNostalgia(rows[Math.floor(Math.random()*rows.length)])
    }).catch(e=>setError(e.message))
  },[phase,couple?.id])
  if (!me || !couple) return <>{error && <p role="alert" className="global-error">{error}</p>}{me ? <Link run={run} user={user} me={me} created={()=>setModal('invite')}/> : <p className="center">{error ? 'Você pode sair e tentar novamente.' : 'Abrindo o espaço de vocês…'} {error && <button onClick={()=>void signOut(auth!)}>Sair</button>}</p>}</>
  const planning = phase === 'noivado' || phase === 'casados'
  const shared = {couple,me,people,run,revision}
  const partner = people.find(p=>p.id!==me.id)
  const pending = proposals.find(p=>p.status==='pending')
  const received = pending && pending.sender_id!==me.id ? pending : null
  const nextProposal = phase==='inicio' ? 'namoro' : 'noivado'
  const canConfirm = phase==='noivado' && couple.wedding_date && couple.wedding_date<=day
  const confirmed = couple[me.role_label+'_confirmed_wedding']
  const weddingYears = couple.wedding_date ? Math.max(0,Number(day.slice(0,4))-Number(couple.wedding_date.slice(0,4))-(day.slice(5)<couple.wedding_date.slice(5)?1:0)) : 0
  return <div className="app">
    <aside className="sidebar"><div className="wordmark"><Heart/> <span>Para Sempre Nós</span></div><nav aria-label="Navegação principal">{sections.filter(([id])=>planning || !['wedding','album'].includes(id)).map(([id,label,Icon])=><button key={id} aria-current={page===id?'page':undefined} onClick={()=>setPage(id)}><Icon size={19}/>{label}</button>)}</nav><div className="account"><span className="initials" aria-hidden>{String(me.full_name).trim().split(/\s+/).filter((_,i,words)=>i===0||i===words.length-1).map(part=>part[0]).join('').toUpperCase()}</span><div><strong>{me.full_name}</strong><small>{partner?'Vínculo com '+partner.full_name:'Convite pendente · '+couple.invite_code}</small></div><button className="plain" onClick={()=>void signOut(auth!)}>Sair</button></div></aside>
    <main className="workspace" aria-busy={busy}>
      <header className="top"><DriveControls coupleId={couple.id}/><span className="phase"><Sparkles size={15}/> {phases[phase]}</span>{phase==='casados' && <span className="phase">{weddingYears ? weddingYears+' ano(s) de casamento' : 'Primeiro ano de casamento'}</span>}<button className="icon" aria-label={received?'Pedido especial recebido':'Pedidos'} onClick={()=>{setDecline(false);if(received)setModal('received');else setPage('proposals')}}><Bell size={21}/>{received && <i/>}</button></header>
      {error && <p role="alert" className="notice">{error}</p>}
      {received && <button className="proposal-banner" onClick={()=>{setDecline(false);setModal('received')}}><Heart size={18}/> Você recebeu um pedido especial de {person(people,received.sender_id)}</button>}
      {canConfirm && <section className="panel confirm"><div><h2>Vocês se casaram?</h2><p>{confirmed?'Sua confirmação foi registrada. Aguardando seu par.':'A nova fase começa quando os dois confirmarem.'}</p></div>{!confirmed && <button className="primary" onClick={()=>void run(async()=>{await confirmWedding(couple.id,user.uid)})}>Confirmar casamento</button>}</section>}
      {page==='inicio' && <>
        <section className="hero"><div><span className="section-label">A HISTÓRIA DE VOCÊS</span><h1>{partner ? me.full_name+' & '+partner.full_name : 'Nossa história'}</h1><p>Fotos, viagens e pequenos momentos para lembrar juntos.</p><button className="primary" onClick={()=>setPage('photos')}><Camera size={18}/> Abrir nossas fotos</button></div><Flower2 size={170} strokeWidth={0.65} aria-hidden/></section>
        <div className="overview relationship-shortcuts">
          <section className="panel"><Mail size={22}/><h2>Cartas</h2><p>Escreva uma carta para abrir em uma data ou em um marco de vocês.</p><button onClick={()=>setPage('capsules')}>Abrir cápsula do tempo</button></section>
          <section className="panel"><BookHeart size={22}/><h2>Pedidos</h2><p>{partner?'Veja os pedidos do casal e o próximo passo da relação.':'Vincule seu par para enviar um pedido de namoro.'}</p><button onClick={()=>setPage('proposals')}>Abrir pedidos</button></section>
        </div>
        <div className="overview">
          <section className="panel"><h2>Marcos do casal</h2><div className="milestones">{(['inicio','namoro','noivado','casados'] as Phase[]).map((step,i)=><div key={step} className={step===phase?'current':''}><Heart size={17}/><strong>{phases[step]}</strong><span>{dateLabel(couple[['created_at','dating_date','engagement_date','wedding_date'][i]])}</span></div>)}</div>
          {!planning && partner && !pending && <button onClick={()=>setModal('send')}><Plus size={17}/> Fazer pedido de {nextProposal}</button>}{pending?.sender_id===me.id && <p>Aguardando resposta ao seu pedido.</p>}</section>
          <section className="panel"><h2>{partner?'O espaço de vocês':'Convide seu par'}</h2>{partner?<p>Vocês dois já podem guardar memórias e conversar em cada registro.</p>:<Invite code={couple.invite_code}/>}</section>
        </div>
      </>}
      {phase==='casados' && <section className="panel nostalgia"><Flower2 size={22}/><div><strong>Lembranças do início</strong><p>{nostalgia ? (nostalgia.caption || nostalgia.occasion || nostalgia.destination || 'Um momento dos primeiros capítulos') : 'As memórias de início e namoro aparecem aqui.'}</p></div>{nostalgia && <Media path={nostalgia.image_url || nostalgia.bouquet_photo_url || nostalgia.cover_photo_url}/>}</section>}
      {(['photos','bouquets','trips'] as string[]).includes(page) && <Memories key={page} table={page} {...shared}/>}
      {page==='capsules' && <Capsules {...shared}/>}
      {page==='proposals' && <section>
        <div className="section-head"><h1>Pedidos</h1>{!planning && partner && !pending && <button className="primary" onClick={()=>setModal('send')}><Plus size={18}/> Fazer pedido de {nextProposal}</button>}</div>
        {!partner && <section className="panel"><h2>Convide seu par</h2><p>O pedido fica disponível assim que seu par vincular a conta.</p><Invite code={couple.invite_code}/></section>}
        {pending?.sender_id===me.id && <p className="notice">Seu pedido foi enviado. Aguardando resposta de {person(people,partner?.id)}.</p>}
        <section className="panel"><h2>Histórico</h2>
          {!proposals.length && <p>Ainda não há pedidos.</p>}
          {proposals.map(request=><article className="list-item" key={request.id}>
            <h3>{phases[request.target_status as Phase]} · {request.status==='pending'?'Aguardando resposta':request.status==='accepted'?'Aceito':'Recusado'}</h3>
            <p className="muted">De {person(people,request.sender_id)} · {dateLabel(request.created_at)}</p>
            {received?.id===request.id
              ? <button className="primary" onClick={()=>{setDecline(false);setModal('received')}}>Abrir carta do pedido</button>
              : <details><summary>Ler carta</summary><p className="preserve">{request.message}</p>
                  {request.audio_url && <ProposalAudio path={request.audio_url} autoPlay={false}/>}
                  {request.response_message && <p className="preserve"><strong>Recado</strong> {request.response_message}</p>}
                </details>}
          </article>)}
        </section>
      </section>}
      {planning && page==='wedding' && <Wedding {...shared}/>}
      {planning && page==='album' && <Album {...shared}/>}
    </main>
    {modal==='invite' && <Modal title="Código do casal" close={()=>setModal('')}><Invite code={couple.invite_code}/><button className="primary" onClick={()=>setModal('')}>Continuar</button></Modal>}
    {modal==='send' && <Modal title={phase==='inicio'?'Pedido de namoro':'Pedido de noivado'} close={()=>setModal('')}><form className="stack" onSubmit={e=>{const data=form(e);void run(async()=>{const audio=await upload('proposals-audio',couple.id,data.get('audio'));await sendProposal(couple.id,user,String(data.get('letter')),audio);setModal('')})}}><label>Sua carta<textarea name="letter" required/></label><label>Áudio opcional<input name="audio" type="file" accept=".mp3,.wav,.m4a"/></label><button className="primary" disabled={busy}>Enviar pedido</button></form>{error && <p role="alert">{error}</p>}</Modal>}
    {modal==='received' && received && <Modal fullScreen title={'Uma carta de '+person(people,received.sender_id)} close={()=>setModal('')}><div className="proposal-content"><div className="love-letter"><Heart size={30}/><p>{received.message}</p>{received.audio_url && <ProposalAudio path={received.audio_url}/>}</div>{decline?<form className="stack" onSubmit={e=>{const data=form(e);void run(async()=>{await answerProposal(couple.id,received.id,false,day,String(data.get('reply')));setModal('')})}}><label>Deixe um recado para {person(people,received.sender_id)}<textarea name="reply"/></label><button disabled={busy}>Responder</button></form>:<div className="actions"><button className="primary" disabled={busy} onClick={()=>void run(async()=>{await answerProposal(couple.id,received.id,true,day);setModal('')})}>Sim</button><button onClick={()=>setDecline(true)}>Não</button></div>}{error && <p role="alert">{error}</p>}</div></Modal>}
    <AnimatePresence>{petals && <motion.div className="petals" aria-hidden exit={{opacity:0}}>{Array.from({length:28},(_,i)=><motion.span key={i} style={{left:(i*37%100)+'%'}} initial={{y:-30,rotate:0}} animate={{y:'105vh',rotate:260}} transition={{duration:1.45+i%4*.15,delay:i%7*.055}}/>)}</motion.div>}</AnimatePresence>
  </div>
}

function ProposalAudio({path,autoPlay=true}:{path:string;autoPlay?:boolean}) {
  const [url,setUrl]=useState('')
  const [error,setError]=useState('')
  const revision=useDriveRevision()
  useEffect(()=>{
    let active=true
    let objectUrl=''
    setError('');setUrl('')
    void mediaUrl(path).then(next=>{if(active){objectUrl=next;setUrl(next)}else URL.revokeObjectURL(next)}).catch(e=>{if(active)setError(e.message)})
    return()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl)}
  },[path,revision])
  return error?<p role="alert">{error}</p>:url?<audio src={url} controls autoPlay={autoPlay}/>:<p>Carregando áudio…</p>
}

function DriveControls({coupleId}:{coupleId:string}) {
  const revision=useDriveRevision()
  const [files,setFiles]=useState<DriveFile[]|null>(null)
  const [selected,setSelected]=useState<DriveFile|null>(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const active=driveConnected()
  useEffect(prepareDrive,[])
  useEffect(()=>{setFiles(null)},[revision])
  async function run(action:()=>Promise<void>) {
    setError('');setBusy(true)
    try { await action() } catch(e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  if(!driveConfigured) return <span className="phase">Drive aguardando configuração OAuth</span>
  return <details>
    <summary>{active?'Google Drive conectado':'Google Drive'}</summary>
    <div className="stack">
      {active ? <><button disabled={busy} onClick={()=>void run(()=>authorizeDriveItem(true))}>Autorizar pasta</button><button disabled={busy} onClick={()=>void run(()=>authorizeDriveItem())}>Autorizar arquivo recebido</button><button onClick={disconnectDrive}>Desconectar</button></> :
        <button disabled={busy} onClick={()=>void run(connectDrive)}>Conectar Google Drive</button>}
      {active && <button disabled={busy} onClick={()=>void run(async()=>setFiles(await listDriveFiles(coupleId)))}>Gerenciar arquivos do casal</button>}
      {files && <ul>{files.map(file=><li key={file.id} className="actions">
        <span>{file.name}</span>
        {file.capabilities.canTrash && <button disabled={busy} onClick={()=>setSelected(file)}>Mover para lixeira</button>}
      </li>)}{files.length===0 && <li>Nenhum arquivo acessível.</li>}</ul>}
      {selected && <Modal title="Mover arquivo para a lixeira?" close={()=>setSelected(null)}>
        <p>O arquivo {selected.name} ficará indisponível nas memórias enquanto estiver na lixeira do Drive.</p>
        <div className="actions"><button onClick={()=>setSelected(null)}>Cancelar</button>
          <button className="primary" disabled={busy} onClick={()=>void run(async()=>{
            await trashDriveFile(coupleId,selected.id);setSelected(null)
          })}>Mover para lixeira</button></div>{error && <p role="alert">{error}</p>}
      </Modal>}
      {driveFolderUrl && <a href={driveFolderUrl} target="_blank" rel="noreferrer">Abrir pasta privada</a>}
      {error && <p role="alert">{error}</p>}
    </div>
  </details>
}

function App() {
  const [user,setUser]=useState<User|null|undefined>(auth ? undefined : null)
  const signingUp=React.useRef(false)
  useEffect(()=>{if (!auth) return;return onAuthStateChanged(auth,next=>{if(!next) disconnectDrive();if(!signingUp.current)setUser(next)})},[])
  return user ? <Dashboard key={user.uid} user={user}/> : user===null ?
    <Auth beginSignup={()=>{signingUp.current=true}} endSignup={next=>{signingUp.current=false;setUser(next)}}/> : <p className="center">Carregando…</p>
}
createRoot(document.getElementById('root')!).render(<App/>)

