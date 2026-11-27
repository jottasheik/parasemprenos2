import { useEffect, useState } from 'react'
import { dateLabel, mediaUrl, money, upload } from './api'
import type { Row } from './api'
import { insertRow, listRows, planningTables, setWeddingSettings, updateRow } from './firebase'
import { useDriveRevision } from './drive'
import { form } from './main'
import type { Shared } from './main'

const tabs=[['finance','Financeiro'],['vendors','Fornecedores'],['guests','Convidados'],['tasks','Tarefas'],['inspirations','Inspirações e músicas']]
const tables=planningTables
const stages=[['pesquisando','Pesquisando'],['orcamento_solicitado','Orçamento solicitado'],['reuniao_marcada','Reunião marcada'],['proposta_recebida','Proposta recebida'],['contratado','Contratado']]
const rsvp=[['pendente','Pendente'],['confirmado','Confirmado'],['recusado','Recusado']]
const tiers=[['adulto','Adulto'],['crianca_meia','Criança meia'],['crianca_isenta','Criança isenta']]
const owners=[['ambos','Ambos'],['noivo','Noivo'],['noiva','Noiva'],['assessoria','Assessoria']]
const moments=['Entrada','Alianças','Saída','Festa']
const categories=['Buffet','Local','Fotografia','Decoração','Música','Trajes','Outros']

function Options({items}:{items:string[][]}) {
  return <>{items.map(([id,label])=><option key={id} value={id}>{label}</option>)}</>
}
function safeLink(input:string) {
  try {const url=new URL(input);return ['http:','https:'].includes(url.protocol)?url.href:undefined} catch {return undefined}
}

export function Wedding({couple,revision,run}:Shared) {
  const [tab,setTab]=useState('finance')
  const [data,setData]=useState<Record<string,Row[]>>({})
  const [error,setError]=useState('')
  const [compare,setCompare]=useState<string[]>([])
  const [inspiration,setInspiration]=useState('image')
  useEffect(()=>{
    let active=true
    void Promise.all(tables.map(async table=>[table,await listRows(couple.id,table)] as const))
      .then(rows=>{if(active){setData(Object.fromEntries(rows));setError('')}})
      .catch(e=>{if(active)setError(e.message)})
    return()=>{active=false}
  },[revision,couple.id])
  const [vendors,installments,households,guests,tasks,inspirations]=tables.map(t=>data[t]??[])
  const contracted=vendors.filter(v=>v.kanban_stage==='contratado')
  const activeGuests=guests.filter(g=>g.rsvp_status!=='recusado').length
  const buffetGuests=guests.filter(g=>g.rsvp_status!=='recusado').reduce((n,g)=>n+(g.tier==='crianca_isenta'?0:g.tier==='crianca_meia'?0.5:1),0)
  const vendorCost=(v:Row)=>Number(v.total_price)*(v.pricing_model==='per_guest'?(v.category==='Buffet'?buffetGuests:activeGuests):1)
  const committed=contracted.reduce((sum,v)=>sum+vendorCost(v),0)+installments.filter(i=>!i.vendor_id).reduce((sum,i)=>sum+Number(i.amount),0)
  const paid=installments.filter(i=>i.is_paid).reduce((sum,i)=>sum+Number(i.amount),0)
  const selected=vendors.filter(v=>compare.includes(v.id))
  function save(table:string, map:(d:FormData)=>Row|Promise<Row>) {
    return (event:React.FormEvent<HTMLFormElement>)=>{
      const target=event.currentTarget
      const fields=form(event)
      void run(async()=>{await insertRow(table,{...await map(fields),couple_id:couple.id});target.reset()})
    }
  }
  function update(table:string,id:string,patch:Row) {
    void run(async()=>{await updateRow(couple.id,table,id,patch)})
  }
  function toggleVendor(v:Row) {
    setCompare(ids=>ids.includes(v.id)?ids.filter(id=>id!==v.id):ids.length>=3 || (selected.length && selected[0].category!==v.category)?ids:[...ids,v.id])
  }
  return <section><div className="section-head"><h1>Planejamento do casamento</h1></div>
    <div className="tabbar" aria-label="Áreas do planejamento">{tabs.map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</div>
    {error && <p role="alert">{error}</p>}
    {tab==='finance' && <>
      <div className="stats">{[['Orçamento',money(Number(couple.wedding_budget))],['Comprometido',money(committed)],['Pago em parcelas',money(paid)],['Saldo do orçamento',money(Number(couple.wedding_budget)-committed)]].map(([label,amount])=><div className="panel" key={label}><span>{label}</span><strong>{amount}</strong></div>)}</div>
      <form className="panel fields" key={couple.wedding_budget+'-'+couple.wedding_date} onSubmit={e=>{const d=form(e);void run(async()=>{await setWeddingSettings(couple.id,Number(d.get('budget')),d.get('date') as string || null)})}}>
        <label>Orçamento total (R$)<input name="budget" type="number" step=".01" min="0" defaultValue={couple.wedding_budget} required/></label><label>Data do casamento<input name="date" type="date" defaultValue={couple.wedding_date??''} disabled={couple.status==='casados'}/></label><button className="primary">Salvar planejamento</button>
      </form>
      <form className="panel stack" onSubmit={save('wedding_installments',d=>({description:d.get('description'),category:d.get('category'),vendor_id:d.get('vendor')||null,amount:Number(d.get('amount')),due_date:d.get('date')}))}>
        <h2>Nova parcela ou despesa avulsa</h2><div className="fields"><label>Descrição<input name="description" required/></label><label>Categoria<select name="category">{categories.map(c=><option key={c}>{c}</option>)}</select></label><label>Fornecedor<select name="vendor"><option value="">Despesa avulsa</option>{contracted.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label></div>
        <div className="fields"><label>Valor (R$)<input name="amount" type="number" step=".01" min=".01" required/></label><label>Vencimento<input name="date" type="date" required/></label></div><button>Adicionar lançamento</button>
      </form>
      <section className="panel"><h2>Parcelas e despesas</h2>{!installments.length && <p>Nenhum lançamento.</p>}{[...installments].sort((a,b)=>a.due_date.localeCompare(b.due_date)).map(i=><div className="list-item fields" key={i.id}><div><strong>{i.description}</strong><p>{i.category || vendors.find(v=>v.id===i.vendor_id)?.category || 'Outros'}</p></div><span>{dateLabel(i.due_date)} · {money(Number(i.amount))}</span><label className="check"><input type="checkbox" checked={i.is_paid} onChange={e=>update('wedding_installments',i.id,{is_paid:e.target.checked})}/> Pago</label></div>)}</section>
    </>}
    {tab==='vendors' && <>
      <details className="panel"><summary>Novo fornecedor</summary><form className="stack" onSubmit={save('wedding_vendors',async d=>({name:d.get('name'),category:d.get('category'),total_price:Number(d.get('price')),pricing_model:d.get('model'),included_items:String(d.get('included')).split('\n').map(s=>s.trim()).filter(Boolean),contact_phone:d.get('phone'),notes:d.get('notes'),contract_pdf_url:await upload('contracts',couple.id,d.get('contract'))}))}>
        <div className="fields"><label>Nome<input name="name" required/></label><label>Categoria<select name="category">{categories.map(c=><option key={c}>{c}</option>)}</select></label></div>
        <div className="fields"><label>Preço (R$)<input name="price" type="number" min="0" step=".01" defaultValue={0} required/></label><label>Modelo<select name="model"><option value="fixed">Preço fixo</option><option value="per_guest">Por convidado</option></select></label></div>
        <label>Itens inclusos, um por linha<textarea name="included"/></label><label>WhatsApp com DDI<input name="phone" type="tel" placeholder="+55"/></label><label>Notas<textarea name="notes"/></label><label>Contrato PDF<input name="contract" type="file" accept="application/pdf,.pdf"/></label><button className="primary">Cadastrar fornecedor</button>
      </form></details>
      <div className="kanban">{stages.map(([id,label])=><section className="panel" key={id}><h2>{label}</h2>{vendors.filter(v=>v.kanban_stage===id).map(v=><article className="vendor" key={v.id}><strong>{v.name}</strong><p>{v.category} · {money(vendorCost(v))}</p><label>Etapa<select value={v.kanban_stage} onChange={e=>update('wedding_vendors',v.id,{kanban_stage:e.target.value})}><Options items={stages}/></select></label><label className="check"><input type="checkbox" checked={compare.includes(v.id)} disabled={!compare.includes(v.id)&&(compare.length>=3||Boolean(selected.length&&selected[0].category!==v.category))} onChange={()=>toggleVendor(v)}/> Comparar</label>{v.contact_phone && <a href={'https://wa.me/'+String(v.contact_phone).replace(/\D/g,'')} target="_blank" rel="noreferrer">WhatsApp</a>}{v.notes && <p>{v.notes}</p>}{v.contract_pdf_url && <Contract path={v.contract_pdf_url}/>}</article>)}</section>)}</div>
      {selected.length>0 && <section className="panel"><h2>Comparar {selected[0].category.toLowerCase()}</h2><p>{activeGuests} convidados ativos · {buffetGuests} equivalentes adultos para buffet</p><div className="overview">{selected.map(v=><article key={v.id}><h3>{v.name}</h3><p>{money(vendorCost(v))}</p><p>{activeGuests?money(vendorCost(v)/activeGuests)+' por pessoa':'Adicione convidados para calcular o custo por pessoa.'}</p><ul>{v.included_items?.map((item:string,i:number)=><li key={i}>{item}</li>)}</ul></article>)}</div></section>}
    </>}
    {tab==='guests' && <>
      <div className="overview"><form className="panel stack" onSubmit={save('guest_households',d=>({family_name:d.get('name')}))}><h2>Núcleo familiar</h2><label>Nome da família<input name="name" required/></label><button>Adicionar núcleo</button></form>
      <form className="panel stack" onSubmit={save('wedding_guests',d=>({full_name:d.get('name'),household_id:d.get('household')||null,group_tag:d.get('group'),tier:d.get('tier'),dietary_restriction:d.get('diet')}))}><h2>Novo convidado</h2><label>Nome<input name="name" required/></label><label>Núcleo familiar<select name="household"><option value="">Sem núcleo</option>{households.map(h=><option key={h.id} value={h.id}>{h.family_name}</option>)}</select></label><div className="fields"><label>Grupo<select name="group">{['Padrinhos','Família Noivo','Família Noiva','Amigos','Outros'].map(g=><option key={g}>{g}</option>)}</select></label><label>Faixa etária<select name="tier"><Options items={tiers}/></select></label></div><label>Restrições alimentares<input name="diet"/></label><button className="primary">Adicionar convidado</button></form></div>
      <section className="panel"><h2>{activeGuests} convidados ativos</h2>{[...households,{id:null,family_name:'Sem núcleo'}].map(h=><div className="list-item" key={h.id??'none'}><h3>{h.family_name}</h3>{guests.filter(g=>g.household_id===h.id).map(g=><div className="fields guest" key={g.id}><div><strong>{g.full_name}</strong><p>{[g.group_tag,tiers.find(t=>t[0]===g.tier)?.[1],g.dietary_restriction].filter(Boolean).join(' · ')}</p></div><label>RSVP<select value={g.rsvp_status} onChange={e=>update('wedding_guests',g.id,{rsvp_status:e.target.value})}><Options items={rsvp}/></select></label></div>)}</div>)}</section>
    </>}
    {tab==='tasks' && <>
      <form className="panel stack" onSubmit={save('wedding_tasks',d=>({title:d.get('title'),assignee:d.get('who'),due_date:d.get('date')||null}))}><h2>Nova tarefa</h2><label>Tarefa<input name="title" required/></label><div className="fields"><label>Responsável<select name="who"><Options items={owners}/></select></label><label>Prazo<input name="date" type="date"/></label></div><button>Adicionar tarefa</button></form>
      <section className="panel"><h2>Checklist</h2>{['Civil','Religiosa','geral'].map(category=><div key={category}><h3>{category==='geral'?'Geral':category}</h3>{tasks.filter(t=>t.category===category).map(t=><div className="list-item fields" key={t.id}><label className="check"><input type="checkbox" checked={t.is_completed} onChange={e=>update('wedding_tasks',t.id,{is_completed:e.target.checked})}/>{t.title}</label><label>Responsável<select value={t.assignee} onChange={e=>update('wedding_tasks',t.id,{assignee:e.target.value})}><Options items={owners}/></select></label><label>Prazo<input type="date" value={t.due_date??''} onChange={e=>update('wedding_tasks',t.id,{due_date:e.target.value||null})}/></label></div>)}</div>)}</section>
    </>}
    {tab==='inspirations' && <>
      <form className="panel stack" onSubmit={save('wedding_inspirations',d=>({item_type:inspiration,title:d.get('title'),url_or_hex:d.get('value'),moment_tag:d.get('moment')}))}><h2>Adicionar inspiração</h2><label>Tipo<select value={inspiration} onChange={e=>setInspiration(e.target.value)}><option value="image">Imagem ou link</option><option value="palette">Cor da festa</option><option value="song">Música</option></select></label><label>{inspiration==='song'?'Nome da música':'Título'}<input name="title" required/></label>
      {inspiration==='palette'?<label>Cor<input name="value" type="color" defaultValue="#eac9d7"/></label>:<label>{inspiration==='song'?'Link da música (opcional)':'Link de inspiração'}<input name="value" type="url" required={inspiration==='image'}/></label>}
      {inspiration==='song' && <label>Momento<select name="moment">{moments.map(m=><option key={m}>{m}</option>)}</select></label>}<button>Guardar inspiração</button></form>
      <div className="memory-grid">{inspirations.map(i=>{const link=safeLink(i.url_or_hex);return <article className="panel" key={i.id}>{i.item_type==='palette' && /^#[0-9a-f]{6}$/i.test(i.url_or_hex) && <div className="swatch" style={{background:i.url_or_hex}}/>}{i.item_type==='image' && link && <img className="memory-image" src={link} alt={i.title} onError={e=>{e.currentTarget.hidden=true}}/>}<h3>{i.title}</h3>{i.moment_tag && <p>{i.moment_tag}</p>}{link && <a href={link} target="_blank" rel="noreferrer">Abrir link</a>}</article>})}</div>
    </>}
  </section>
}

function Contract({path}:{path:string}) {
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
  return error?<p role="alert">{error}</p>:url?<a href={url} target="_blank" rel="noreferrer">Abrir contrato PDF</a>:null
}

