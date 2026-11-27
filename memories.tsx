import { useEffect, useState } from 'react'
import { Image, LockKeyhole, Plus } from 'lucide-react'
import { dateLabel, mediaUrl, phases, today, upload } from './api'
import type { Phase, Row } from './api'
import { insertRow, listCapsules, listRows, removeReaction, saveCapsule, updateRow } from './firebase'
import { driveConnected, useDriveRevision } from './drive'
import { form, person } from './main'
import worldUrl from './world.svg?url'
import type { Shared } from './main'

const config: Record<string,{title:string; singular:string; type:string}> = {
  photos:{title:'Nossas fotos',singular:'Adicionar foto',type:'photo'},
  bouquets:{title:'Galeria de buquÃªs',singular:'Registrar buquÃª',type:'bouquet'},
  trips:{title:'DiÃ¡rio de viagens',singular:'Registrar viagem',type:'trip'}
}

export function Media({path,alt=''}:{path?:string;alt?:string}) {
  const [url,setUrl]=useState('')
  const [failed,setFailed]=useState(false)
  const revision=useDriveRevision()
  useEffect(()=>{
    setUrl('');setFailed(false)
    if (!path || !driveConnected()) return
    let active=true
    let objectUrl=''
    void mediaUrl(path).then(next=>{if(active){objectUrl=next;setUrl(next)}else URL.revokeObjectURL(next)}).catch(()=>{if(active)setFailed(true)})
    return()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl)}
  },[path,revision])
  if (!path) return null
  return url?<img className="memory-image" src={url} alt={alt}/>:failed?<p>Autorize este arquivo pelo menu Google Drive.</p>:!driveConnected()?<p>Conecte o Google Drive para ver a imagem.</p>:<div className="image-loading"><Image/></div>
}

function useRows(coupleId:string,table:string,revision:number) {
  const [rows,setRows]=useState<Row[]>([])
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    setError('')
    void listRows(coupleId,table).then(data=>{if(active)setRows(data)}).catch(e=>{if(active)setError(e.message)})
    return()=>{active=false}
  },[coupleId,table,revision])
  return {rows,error}
}

function Discussion({couple,me,people,run,row,related,targetType}:Omit<Shared,'revision'> & {row:Row;related:Row[];targetType:string}) {
  function interact(id:string,type:string,content:string) {
    if (!content.trim()) return Promise.resolve()
    return run(async()=>{
      const old=related.find(row=>row.target_id===id && row.user_id===me.id && row.interaction_type==='reaction' && row.content===content)
      if(type==='reaction' && old) await removeReaction(couple.id,old.id)
      else await insertRow('memory_interactions',{couple_id:couple.id,user_id:me.id,target_type:targetType,target_id:id,interaction_type:type,content:content.trim()})
    })
  }
  return <>        <div className="actions" id={'discussion-'+row.id}>{['â¤ï¸','ðŸŒ»','ðŸ˜'].map(emoji=><button key={emoji} aria-pressed={related.some(i=>i.user_id===me.id&&i.content===emoji&&i.interaction_type==='reaction')} onClick={()=>void interact(row.id,'reaction',emoji)}>{emoji} {related.filter(i=>i.interaction_type==='reaction'&&i.content===emoji).length}</button>)}</div>
        {related.filter(i=>i.interaction_type==='comment').sort((a,b)=>a.created_at.localeCompare(b.created_at)).map(i=><p className="comment" key={i.id}><strong>{person(people,i.user_id)}</strong> {i.content}</p>)}
        <form className="actions comment-form" onSubmit={e=>{const target=e.currentTarget;const data=form(e);void interact(row.id,'comment',String(data.get('comment'))).then(()=>target.reset())}}><input name="comment" aria-label="ComentÃ¡rio" placeholder="Escreva um comentÃ¡rio" required/><button>Enviar</button></form>
</>
}

export function Memories({table,couple,me,people,revision,run}:Shared & {table:string}) {
  const {rows,error}=useRows(couple.id,table,revision)
  const interactions=useRows(couple.id,'memory_interactions',revision)
  const [adding,setAdding]=useState(false)
  const [selected,setSelected]=useState('')
  const trip=rows.find(row=>row.id===selected)
  const detail=config[table]
  async function save(data:FormData) {
    const get=(name:string)=>String(data.get(name)??'').trim()
    if(table==='trips') {
      if(Boolean(get('latitude'))!==Boolean(get('longitude'))) throw new Error('Informe latitude e longitude juntas para marcar o destino.')
      if(get('date') && get('end') && get('end')<get('date')) throw new Error('A volta precisa ser no dia da ida ou depois.')
    }
    const path=await upload('memories',couple.id,data.get('image'))
    const base={couple_id:couple.id,phase_created:couple.status,include_in_pdf:data.has('include')}
    let record:Row
    if(table==='photos') record={...base,author_id:me.id,image_url:path,caption:get('caption'),taken_at:get('date')||null,location:get('location')}
    else if(table==='bouquets') record={...base,author_id:me.id,bouquet_photo_url:path,note_photo_url:await upload('memories',couple.id,data.get('note')),received_date:get('date'),occasion:get('caption'),flowers_meaning:get('flowers'),feelings:get('feelings')}
    else record={...base,destination:get('caption'),country_code:get('country')||null,coords_x:get('longitude')||null,coords_y:get('latitude')||null,start_date:get('date')||null,end_date:get('end')||null,cover_photo_url:path,gallery:(await Promise.all(data.getAll('gallery').map(file=>upload('memories',couple.id,file)))).filter(Boolean)}
    await insertRow(table,record)
    setAdding(false)
  }
  return <section>
    <div className="section-head"><h1>{detail.title}</h1><button className="primary" onClick={()=>setAdding(!adding)}><Plus size={18}/>{adding?'Fechar formulÃ¡rio':detail.singular}</button></div>
    {(error||interactions.error) && <p role="alert">{error||interactions.error}</p>}
    {adding && <form className="panel stack" onSubmit={e=>{const data=form(e);void run(()=>save(data))}}>
      <label>{table==='trips'?'Destino':table==='bouquets'?'OcasiÃ£o':'Legenda'}<input name="caption" required={table==='trips'}/></label>
      <div className="fields"><label>{table==='trips'?'Data de ida':'Data'}<input name="date" type="date" required={table==='bouquets'}/></label>
      <label>{table==='trips'?'Foto de capa':'Foto'}<input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" required={table!=='trips'}/></label></div>
      {table==='photos' && <label>Local<input name="location"/></label>}
      {table==='bouquets' && <><label>Foto do bilhete<input name="note" type="file" accept="image/*"/></label><label>EspÃ©cies e significado das flores<input name="flowers"/></label><label>O que vocÃª sentiu?<textarea name="feelings"/></label></>}
      {table==='trips' && <><div className="fields"><label>Data de volta<input name="end" type="date"/></label><label>CÃ³digo do paÃ­s<input name="country" placeholder="BR" maxLength={3}/></label></div><div className="fields"><label>Latitude para o mapa<input name="latitude" type="number" min="-90" max="90" step=".01"/></label><label>Longitude para o mapa<input name="longitude" type="number" min="-180" max="180" step=".01"/></label></div><label>Fotos da viagem<input name="gallery" type="file" accept="image/*" multiple/></label></>}
      <label className="check"><input name="include" type="checkbox"/> Incluir no Ã¡lbum PDF</label><button className="primary">Guardar memÃ³ria</button>
    </form>}
    {table==='trips' && <div className="panel trip-map"><h2>Mapa das nossas viagens</h2><svg viewBox="0 0 720 360" aria-label="Mapa mundial de destinos">
      <image href={worldUrl} width="720" height="360"/>
      {rows.filter(r=>r.coords_x!=null && r.coords_y!=null).map(r=><g key={r.id} tabIndex={0} role="button" aria-label={r.destination} aria-pressed={selected===r.id} onFocus={()=>setSelected(r.id)} onMouseEnter={()=>setSelected(r.id)} onClick={()=>setSelected(r.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(r.id)}}}><circle cx={(Number(r.coords_x)+180)*2} cy={(90-Number(r.coords_y))*2} r={8}/><title>{r.destination}</title></g>)}
    </svg>{trip && <aside className="map-popup"><Media path={trip.cover_photo_url} alt={trip.destination}/><div><h3>{trip.destination}</h3><p>{[dateLabel(trip.start_date),dateLabel(trip.end_date)].filter(Boolean).join(' â€“ ')}</p><a href={'#stories-'+trip.id}>Abrir relato completo</a></div><button aria-label="Fechar destino" onClick={()=>setSelected('')}>Ã—</button></aside>}</div>}
    {!rows.length && !adding && <div className="empty panel"><Image size={28}/><p>Ainda nÃ£o hÃ¡ registros por aqui.</p></div>}
    <div className={'memory-grid '+(table==='trips'?'wide':'')}>{[...rows].sort((a,b)=>b.created_at.localeCompare(a.created_at)).map(row=>{
      const related=interactions.rows.filter(i=>i.target_id===row.id && i.target_type===detail.type)
      const title=row.caption||row.occasion||row.destination||detail.title
      return <article className="panel memory" key={row.id} id={row.id}>
        <Media path={row.image_url||row.bouquet_photo_url||row.cover_photo_url} alt={title}/>
        <h2>{title}</h2><p className="muted">{[dateLabel(row.taken_at||row.received_date||row.start_date),dateLabel(row.end_date),row.location||row.country_code].filter(Boolean).join(' Â· ')}</p>
        {row.note_photo_url && <><h3>Bilhete</h3><Media path={row.note_photo_url} alt="Bilhete do buquÃª"/></>}
        {row.flowers_meaning && <p>{row.flowers_meaning}</p>}{row.feelings && <p>{row.feelings}</p>}
        {table==='trips' && <><div className="authors">{people.map(p=><span key={p.id}>{p.full_name} Â· {row['story_'+p.role_label]?.trim()?'relato escrito':'por escrever'}</span>)}</div>
        <div className="actions trip-links"><a href={'#stories-'+row.id}>Ler / editar relatos</a><a href={'#discussion-'+row.id}>Reagir e comentar</a></div><div className="thumbs">{row.gallery?.map((path:string)=><Media key={path} path={path} alt={title}/>)}</div><div className="fields trip-stories" id={'stories-'+row.id}>{['user_a','user_b'].map(role=>{
          const name=people.find(p=>p.role_label===role)?.full_name??'Seu par'
          const story=row['story_'+role]
          return me.role_label===role?<form key={role} className="stack" onSubmit={e=>{const data=form(e);void run(async()=>{await updateRow(couple.id,'trips',row.id,{['story_'+role]:String(data.get('story'))})})}}><label>Relato de {name}<textarea key={story} name="story" defaultValue={story??''}/></label><button>Salvar relato</button></form>:<div key={role}><strong>Relato de {name}</strong><p>{story||'Ainda sem relato.'}</p></div>
        })}</div></>}
        <label className="check"><input type="checkbox" checked={row.include_in_pdf} onChange={e=>{const checked=e.target.checked;void run(async()=>{await updateRow(couple.id,table,row.id,{include_in_pdf:checked})})}}/> Incluir no Ã¡lbum PDF</label>
        <Discussion couple={couple} me={me} people={people} run={run} row={row} related={related} targetType={detail.type}/>
      </article>
    })}</div>
  </section>
}

export function Capsules({couple,me,people,revision,run}:Shared) {
  const interactions=useRows(couple.id,'memory_interactions',revision)
  const [rows,setRows]=useState<Row[]>([])
  const [type,setType]=useState('date')
  const [adding,setAdding]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    const load=()=>void listCapsules(couple.id,couple.status,today()).then(data=>{if(active){setError('');setRows(data)}}).catch(e=>{if(active)setError(e.message)})
    load()
    const timer=setInterval(load,30_000)
    return()=>{active=false;clearInterval(timer)}
  },[couple.id,couple.status,revision])
  return <section><div className="section-head"><h1>Cartas da cÃ¡psula do tempo</h1><button className="primary" onClick={()=>setAdding(!adding)}><Plus size={18}/>{adding?'Fechar formulÃ¡rio':'Escrever uma carta'}</button></div>
    {error && <p role="alert">{error}</p>}
    {adding && <form className="panel stack" onSubmit={e=>{const data=form(e);void run(async()=>{await saveCapsule(couple.id,me.id,{title:data.get('title'),content:data.get('content'),unlock_type:type,unlock_date:data.get('date'),unlock_milestone:data.get('milestone')});setAdding(false)})}}>
      <label>TÃ­tulo<input name="title" required/></label><label>Carta<textarea name="content" required/></label>
      <label>Abrir em<select value={type} onChange={e=>setType(e.target.value)}><option value="date">Uma data</option><option value="milestone">Um marco do casal</option></select></label>
      {type==='date'?<label>Data de abertura<input name="date" type="date" required/></label>:<label>Marco<select name="milestone"><option value="namoro">Namoro</option><option value="noivado">Noivado</option><option value="casados">Casamento</option></select></label>}
      <button className="primary">Selar carta</button>
    </form>}
    {!rows.length && !adding && <div className="empty panel"><LockKeyhole/><p>Nenhuma carta guardada.</p></div>}
    <div className="memory-grid">{rows.map(row=><article className="panel" key={row.id}>{row.content===null && <LockKeyhole size={22}/>}<h2>{row.content===null?'Carta selada':row.title}</h2><p>De {person(people,row.author_id)} Â· {dateLabel(row.created_at)}</p><p>Abertura {row.unlock_type==='date'?dateLabel(row.unlock_date):phases[row.unlock_milestone as Phase]}</p>{row.content!==null && <><p className="preserve">{row.content}</p><Discussion couple={couple} me={me} people={people} run={run} row={row} targetType="capsule" related={interactions.rows.filter(i=>i.target_type==='capsule' && i.target_id===row.id)}/></>}</article>)}</div>
  </section>
}

const styles=[['classic','Editorial ClÃ¡ssico'],['scrap','Scrapbook Polaroid'],['botanical','BotÃ¢nico Minimalista'],['gazette','Jornal do Amor']]
export function Album({couple,revision,people}:Shared) {
  const photos=useRows(couple.id,'photos',revision), bouquets=useRows(couple.id,'bouquets',revision), trips=useRows(couple.id,'trips',revision)
  const [style,setStyle]=useState('classic')
  const [headline,setHeadline]=useState('Para Sempre NÃ³s')
  const [exporting,setExporting]=useState(false)
  const [error,setError]=useState('')
  const [choices,setChoices]=useState<Record<string,boolean>>({})
  const memories=[...photos.rows,...bouquets.rows,...trips.rows]
  const items=memories.filter(row=>choices[row.id]??row.include_in_pdf)
  async function exportPdf() {
    const preview=document.getElementById('album-preview')
    if(!preview)return
    setExporting(true);setError('')
    try {
      const {default:html2pdf}=await import('html2pdf.js')
      const expected=items.reduce((sum,row)=>sum+[row.image_url||row.bouquet_photo_url||row.cover_photo_url,row.note_photo_url,...(row.gallery||[])].filter(Boolean).length,0)
      const images=[...preview.querySelectorAll('img')]
      if(images.length<expected) throw new Error('Para incluir as fotos no PDF, conecte o Drive e aguarde o carregamento das imagens selecionadas.')
      await Promise.all(images.map(img=>img.decode()))
      const options={filename:'para-sempre-nos.pdf',margin:10,html2canvas:{useCORS:true,scale:2},jsPDF:{unit:'mm',format:'a4'},pagebreak:{avoid:'.album-entry'}}
      await html2pdf().set(options).from(preview).save()
    } catch(e) {setError((e as Error).message)}
    finally {setExporting(false)}
  }
  return <section><div className="section-head"><h1>Ãlbum PDF</h1><button className="primary" disabled={!items.length||exporting} onClick={()=>void exportPdf()}>{exporting?'Preparando Ã¡lbumâ€¦':'Baixar PDF'}</button></div>
    {(error||photos.error||trips.error||bouquets.error) && <p role="alert">{error||photos.error||trips.error||bouquets.error}</p>}
    <div className="panel fields"><label>Estilo<select value={style} onChange={e=>setStyle(e.target.value)}>{styles.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>{style==='gazette' && <label>Manchete<input value={headline} onChange={e=>setHeadline(e.target.value)}/></label>}</div>
    {memories.length>0 && <details className="panel"><summary>Selecionar memÃ³rias para esta ediÃ§Ã£o ({items.length})</summary>{memories.map(row=><label className="check album-choice" key={row.id}><input type="checkbox" checked={choices[row.id]??row.include_in_pdf} onChange={e=>setChoices({...choices,[row.id]:e.target.checked})}/>{row.caption||row.occasion||row.destination||'Uma lembranÃ§a nossa'} Â· {dateLabel(row.taken_at||row.received_date||row.start_date||row.created_at)}</label>)}</details>}
    {!items.length?<p className="empty panel">Selecione as memÃ³rias que deseja incluir nesta ediÃ§Ã£o.</p>:<div id="album-preview" className={'album '+style}><h2>{style==='gazette'?headline:'Para Sempre NÃ³s'}</h2>{items.sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at))).map(row=><article key={row.id} className="album-entry">{style==='botanical' && <small>{({inicio:'ðŸŒ»',namoro:'ðŸŒ¹',noivado:'âšœ',casados:'ðŸŒ¹'} as Row)[row.phase_created]} {phases[row.phase_created as Phase]}</small>}<Media path={row.image_url||row.bouquet_photo_url||row.cover_photo_url}/><h3>{row.caption||row.occasion||row.destination||'Uma lembranÃ§a nossa'}</h3><p>{dateLabel(row.taken_at||row.received_date||row.start_date)} {row.location}</p>{row.flowers_meaning && <p>{row.flowers_meaning}</p>}{row.feelings && <p>{row.feelings}</p>}{row.note_photo_url && <Media path={row.note_photo_url} alt="Bilhete"/>}{['user_a','user_b'].map(role=>row['story_'+role] && <p key={role}><strong>{people.find(p=>p.role_label===role)?.full_name||'Relato'}</strong> {row['story_'+role]}</p>)}<div className="thumbs">{row.gallery?.map((path:string)=><Media key={path} path={path}/>)}</div></article>)}</div>}
  </section>
}

