import {exportReadGroup} from "../../../lib/administration/export-read-group.ts"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {administrativeExportAccess} from "../../../lib/administration/export-access.ts"
import {workHoursExportShifts} from "../../../lib/work-hours-export-shifts.ts"
// Native extraction of the ORIGINAL /api/uptilldawn/{export,sales-export}
// browser endpoints. The source's signed admin RPCs, workbook columns, sheets,
// calculation and audit are preserved. All reads remain user/RLS scoped.
import type {SupabaseClient} from "@supabase/supabase-js"
import {allocateTime,type TimeSession,type TimeBreak,type Transition} from "../../../lib/crew-time.ts"
import {salesExportTime,salesLocalTimeColumn,salesUtcTimeColumn} from "../../../lib/sales/recorded-time.ts"
import {exportSellerNames} from "../../../lib/sales/export-seller-names.ts"
import {readSalesExportPages} from "../../../lib/venue/sales-export-pages.ts"
import {hoursExportReader} from "../../../lib/timesheets/export-pages.ts"
import {buildXlsx,type Cell,type Sheet} from "./worker-xlsx.ts"
import {ownRegisterExport,ownRegisterCorrectionsTitle,ownRegisterCorrectionsWidths,ownRegisterExportTitle,ownRegisterExportWidths,ownRegisterMoneyColumns,ownRegisterSourceNote} from "../../../lib/sales/own-register-export.ts"

import {ownWorkplaceExportRows,scopedOwnWorkplaceExportRows,ownWorkplaceExportTitle,ownWorkplaceExportWidths,ownWorkplaceHeaderRow,ownWorkplaceMoneyColumn} from "../../../lib/sales/own-register-workplace-export.ts"
import {confirmedSalesExportDesk,salesExportFilename,salesExportScope} from "../../../lib/sales/sales-export-scope.ts"
import {legacyCashExpectedUnknown,legacyCashOpeningUnknown,legacyRefundSummary,legacySalesCloseout} from "../../../lib/sales/legacy-sales-closeout.ts"

type Row=Record<string,unknown>
const mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
const fail=(message:string,status:number)=>new Response(message,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}})
const str=(value:unknown)=>value===undefined||value===null?"":String(value)
const num=(value:unknown)=>typeof value==="number"?value:Number(value)
const money=(cents:unknown)=>Math.round(num(cents))/100
const date=(value:unknown)=>new Date(str(value))
const get=(row:Row,key:string)=>row[key]
const MAX_SOURCE_ROWS=36000

async function exportAccessFailure(db:SupabaseClient,userId:string,signal?:AbortSignal):Promise<Response|null>{
 const access=await administrativeExportAccess(()=>db.rpc("upt_is_approved"),()=>db.rpc("upt_is_admin",{uid:userId}),signal)
 return access==="allowed"?null:access==="denied"?fail("Geen toegang.",403):fail("Toegangscontrole tijdelijk niet beschikbaar.",503)
}

function download(sheets:Sheet[],name:string){
 try{
  const bytes=buildXlsx(sheets)
  return new Response(bytes.buffer as ArrayBuffer,{headers:{
   "Content-Type":mime,
   "Content-Disposition":'attachment; filename="'+name+'"',
   "Cache-Control":"private, no-store",
   "X-Content-Type-Options":"nosniff"
  }})
 }catch{return fail("Export is te groot of bevat ongeldige waarden.",413)}
}

export async function nativeSalesXlsx(db:SupabaseClient,request:Request,userId:string):Promise<Response>{
 try{return await withRequestDeadline(27_000,signal=>salesXlsx(db,request,userId,signal),request.signal)}
 catch{return fail("Salesexport kon niet volledig worden geladen.",503)}
}
async function salesXlsx(db:SupabaseClient,request:Request,userId:string,signal:AbortSignal){
 const accessFailure=await exportAccessFailure(db,userId,signal)
 if(accessFailure)return accessFailure
 const scope=salesExportScope(new URL(request.url).searchParams)
 if(!scope)return fail("Ongeldig evenement of werkplek.",400)
 const {eventId,workplaceId}=scope
 const desk=workplaceId?await confirmedSalesExportDesk(eventId,workplaceId,()=>
  db.from("workplaces").select("id,event_id,name").eq("event_id",eventId).eq("id",workplaceId).retry(false).abortSignal(signal).maybeSingle()
 ).catch(()=>undefined):null
 if(workplaceId&&!desk)return desk===undefined?fail("Werkplek kon niet worden gecontroleerd.",503):fail("Werkplek niet beschikbaar.",404)
 signal.throwIfAborted()
 const deskArgs=workplaceId?{p_workplace:workplaceId}:{}
 const salePages=(readSignal:AbortSignal,table:string,selection:string,order:"id"|"created_at"|"workplace_id")=>readSalesExportPages<Row>((from,to)=>{
  const scoped=db.from(table).select(selection,{count:"exact"}).eq("event_id",eventId)
  const query=(workplaceId?scoped.eq("workplace_id",workplaceId):scoped).order(order)
  return (order==="created_at"?query.order("id"):query).retry(false).abortSignal(readSignal).range(from,to) as unknown as PromiseLike<{data:Row[]|null,error:unknown,count:number|null}>
 },row=>row?.[order==="workplace_id"?"workplace_id":"id"],readSignal)
 let event:Row,eventTime:{start:NonNullable<ReturnType<typeof salesExportTime>>;end:NonNullable<ReturnType<typeof salesExportTime>>},tx:Row[],workplaces:Row[],staff:Map<string,string>,own:Cell[][],corrections:Cell[][],byWorkplace:Cell[][],closeout:NonNullable<ReturnType<typeof legacySalesCloseout>>
 try{
  const results=await exportReadGroup(signal,readSignal=>Promise.all([
   db.from("events").select("id,name,start_at,end_at").eq("id",eventId).retry(false).abortSignal(readSignal).single(),
   salePages(readSignal,"sales_transactions","*","created_at"),
   salePages(readSignal,"sales_registers","*","workplace_id"),
   desk?Promise.resolve([desk]):salePages(readSignal,"workplaces","id,name","id"),
   db.rpc("upt_own_register_admin_report",{p_event:eventId,...deskArgs}).retry(false).abortSignal(readSignal)
  ]))
  signal.throwIfAborted()
  const [evt,transactions,cash,posts,ownResult]=results
  if(evt?.error!==null||evt.data?.id!==eventId)throw Error("data_unavailable")
  if(transactions.length+cash.length+posts.length>MAX_SOURCE_ROWS)throw Error("source_too_large")
  const calculated=legacySalesCloseout(transactions,cash,eventId,workplaceId)
  const start=salesExportTime(evt.data.start_at),end=salesExportTime(evt.data.end_at)
  if(!calculated||!start||!end||start.utc>end.utc)throw Error("data_unavailable")
  eventTime={start,end}
  const ownReport=ownResult?.error===null?await ownRegisterExport(ownResult.data,eventId,(after,attempt)=>
   db.rpc("upt_own_register_admin_review_page",{p_event:eventId,...deskArgs,p_after_case:after}).retry(false).abortSignal(attempt),signal,workplaceId):null
  if(!ownReport)throw Error("data_unavailable")
  corrections=ownReport.corrections
  byWorkplace=(desk?scopedOwnWorkplaceExportRows(ownReport.report,desk):ownWorkplaceExportRows(ownResult.data,ownReport.report,new Map(posts.map(row=>[str(row.id),str(row.name)]))))
   .map((row,index)=>row.map((cell,column)=>index>=ownWorkplaceHeaderRow&&ownWorkplaceMoneyColumn(column+1)&&
    typeof cell==="number"?{value:cell,style:1}:cell))
  own=ownReport.ledger.map((row,index)=>row.map((cell,column)=>
   index>=4&&index<=7&&typeof cell==="number"&&ownRegisterMoneyColumns.some(i=>i===column+1)?{value:cell,style:1}:cell))
  signal.throwIfAborted()
  staff=await exportSellerNames(transactions,ids=>db.rpc("upt_admin_personnel_details_v2").select("id,full_name").in("id",ids).retry(false).abortSignal(signal),signal)
  closeout=calculated;event=evt.data as Row;tx=transactions;workplaces=posts
 }catch{return fail("Salesexport kon niet volledig worden geladen.",503)}
 const names=new Map(workplaces.map(row=>[str(row.id),str(row.name)]))
 const sign=(row:Row)=>row.transaction_type==="refund"?-1:1
 const {net,tills}=closeout
 const headers=[salesLocalTimeColumn,"Evenement","Werkplek/kassa","Item","Categorie","Type","Aantal",
  "Prijs/stuk","Totaal","Betaalmethode","Medewerker","Notitie",salesUtcTimeColumn]
 const rows:Cell[][]=[headers]
 for(const row of tx){
  const time=salesExportTime(row.created_at)
  if(!time)return fail("Salesexport kon niet volledig worden geladen.",503)
  rows.push([
   time.wallClock,str(event.name),names.get(str(row.workplace_id))||"Werkplek",str(row.product_name),
   row.sale_category==="merch"?"Merch":"Token",row.transaction_type==="refund"?"Refund":"Verkoop",
   sign(row)*num(row.quantity),{value:money(row.unit_price_cents),style:1},
   {value:sign(row)*money(row.total_cents),style:1},
   row.payment_method==="cash"?"Cash":"Kaart",
   row.seller_id?staff.get(str(row.seller_id))||"Personeelslid":"—",
   str(row.notes),time.utc
  ])
 }
 const {start,end}=eventTime
 const summary:Cell[][]=[
  ["Evenement",str(event.name),salesUtcTimeColumn],["Start (Brussel)",start.wallClock,start.utc],["Einde (Brussel)",end.wallClock,end.utc],[ownRegisterSourceNote],
  ["Netto omzet",{value:money(net.event),style:1}],
  ["Cash",{value:money(net.cash),style:1}],
  ["Kaart",{value:money(net.card),style:1}],
  ["Merch",{value:money(net.merch),style:1}],
  ["Tokens",{value:money(net.token),style:1}],
  [],["Kassa/werkplek","Begininhoud cash","Netto cashverkopen","Verwachte cash"]
 ]
 for(const till of tills){
  summary.push([names.get(till.workplaceId)||"Kassa "+till.workplaceId,
   till.openingCents===null?legacyCashOpeningUnknown:{value:money(till.openingCents),style:1},
   {value:money(till.netCashCents),style:1},
   till.expectedCents===null?legacyCashExpectedUnknown:{value:money(till.expectedCents),style:1}])
 }
 summary.push([])
 for(const [label,cents] of legacyRefundSummary(net))summary.push([label,{value:money(cents),style:1}])
 if(desk)summary.push(["Bereik: alleen deze werkplek",desk.name,desk.id])
 signal.throwIfAborted()
 return download([
  {name:"Transacties",rows,widths:[25,28,24,28,14,14,10,14,14,16,24,36,29],
   boldRows:[1],freezeHeader:true,autoFilter:"A1:M1"},
  {name:"Samenvatting",rows:summary,widths:[36,28,28,20],boldRows:[11]},
  {name:ownRegisterExportTitle,rows:own,widths:[...ownRegisterExportWidths],boldRows:[4]},
  {name:ownWorkplaceExportTitle,rows:byWorkplace,widths:[...ownWorkplaceExportWidths],boldRows:byWorkplace.length>=ownWorkplaceHeaderRow?[ownWorkplaceHeaderRow]:[]},
  {name:ownRegisterCorrectionsTitle,rows:corrections,widths:[...ownRegisterCorrectionsWidths],boldRows:corrections.length>=4?[4]:[]}
 ],salesExportFilename(eventId,workplaceId))
}

const exportTables=[
 ["work_sessions","*","started_at"],
 ["break_sessions","*","id"],
 ["workplace_transitions","*","id"],
 ["events","*","id"],
 ["profiles","id,full_name","id"],
 ["shifts","*","id"],
 ["workplaces","id,name","id"],
 ["responsible_assignments","*","id"],
 ["check_ins","id,user_id,event_id,status","id"],
 ["briefings","*","id"],
 ["briefing_acknowledgements","*","id"],
 ["tasks","*","id"],
 ["task_assignments","*","id"]
] as const

export async function nativeWorkSessionsXlsx(db:SupabaseClient,userId:string,parent?:AbortSignal):Promise<Response>{
 try{return await withRequestDeadline(27_000,signal=>workSessionsXlsx(db,userId,signal),parent)}
 catch{return fail("Exportgegevens konden niet volledig worden geladen.",503)}
}

async function workSessionsXlsx(db:SupabaseClient,userId:string,signal:AbortSignal){
 const accessFailure=await exportAccessFailure(db,userId,signal)
 if(accessFailure)return accessFailure
 const tables=new Map<string,Row[]>()
 try{
  // Three source reads concurrently: avoid launching 13 full-table
  // pagination chains at once on Cloudflare Free/Supabase shared resources.
  await exportReadGroup(signal,async readSignal=>{
   const read=hoursExportReader(readSignal)
   for(let i=0;i<exportTables.length;i+=3){
    const batch=exportTables.slice(i,i+3)
    const loaded=await Promise.all(batch.map(([table,columns,order])=>read<Row>((from,to)=>{
     readSignal.throwIfAborted()
     const source=table==="profiles"
      ?db.rpc("upt_visible_operational_profiles",undefined,{get:true,count:"exact"}).select(columns)
      :db.from(table).select(columns,{count:"exact"})
     const query=source.order(order)
     return (order==="started_at"?query.order("id"):query).range(from,to).retry(false).abortSignal(readSignal) as unknown as PromiseLike<{data:Row[]|null;error:unknown;count:number|null}>
    })))
    readSignal.throwIfAborted()
    batch.forEach((row,j)=>tables.set(row[0],loaded[j]))
   }
  })
 }catch{return fail("Exportgegevens konden niet volledig worden geladen.",503)}
 const rows=(key:string)=>tables.get(key)??[]
 const sessions=rows("work_sessions"),breaks=rows("break_sessions"),transitions=rows("workplace_transitions")
 const events=rows("events"),people=rows("profiles"),shifts=rows("shifts"),workplaces=rows("workplaces")
 const leads=rows("responsible_assignments"),checkins=rows("check_ins"),briefings=rows("briefings")
 const acks=rows("briefing_acknowledgements"),tasks=rows("tasks"),assignments=rows("task_assignments")
 const exportShifts=workHoursExportShifts(sessions,shifts)
 let allocated:ReturnType<typeof allocateTime>
 try{
  allocated=allocateTime(sessions.map(s=>({...s,workplace_id:exportShifts.startingWorkplace(s)}) as TimeSession),
   breaks as TimeBreak[],transitions as Transition[],Date.now())
  if(allocated.length>15999)throw Error("workbook_too_large")
 }catch{return fail("Tijdregistraties vereisen correctie voor export.",409)}
 const eventById=new Map(events.map(x=>[str(x.id),x]))
 const personById=new Map(people.map(x=>[str(x.id),str(x.full_name)]))
 const workplaceById=new Map(workplaces.map(x=>[str(x.id),str(x.name)]))
 const headers=["Datum","Evenement","Medewerker","Werkplek","Rol","Verantwoordelijke",
  "Dienst start","Dienst einde","Brutoduur","Betaalde pauze","Onbetaalde pauze",
  "Netto-uren","Overwerk","Instructies bevestigd","Taken bevestigd","Inklokstatus"]
 const matrix:Cell[][]=[headers]
 try{
  for(const row of allocated){
   const event=eventById.get(row.eventId),zone=str(event?.timezone)||"Europe/Brussels"
   const shift=exportShifts.forSegment(row)
   const format=(timestamp:number)=>new Intl.DateTimeFormat("nl-BE",{timeZone:zone,
    dateStyle:"short",timeStyle:"short"}).format(timestamp)
   const required=briefings.filter(b=>b.event_id===row.eventId&&b.required&&
    (!b.workplace_id||b.workplace_id===row.workplaceId))
   const own=assignments.filter(a=>a.user_id===row.userId&&tasks.some(t=>t.id===a.task_id&&
    t.event_id===row.eventId&&(!t.workplace_id||t.workplace_id===row.workplaceId)))
   const responsible=leads.filter(l=>l.event_id===row.eventId&&l.workplace_id===row.workplaceId)
    .map(l=>personById.get(str(l.user_id))||str(l.user_id)).join(", ")
   matrix.push([
    format(row.start),str(event?.name),
    personById.get(row.userId)||"",workplaceById.get(str(row.workplaceId))||"",
    str(shift?.role_name),responsible,
    shift?format(Date.parse(str(shift.scheduled_start))):"",
    shift?format(Date.parse(str(shift.scheduled_end))):"",
    row.grossSeconds/3600,row.regularBreakSeconds/3600,row.excessBreakSeconds/3600,
    row.netSeconds/3600,"Niet vastgesteld",
    !required.length?"N.v.t.":required.every(b=>acks.some(a=>a.briefing_id===b.id&&a.user_id===row.userId&&a.version===b.version))?"Ja":"Nee",
    own.length?(own.every(a=>a.status==="COMPLETED")?"Ja":"Nee"):"N.v.t.",
    checkins.some(c=>c.user_id===row.userId&&c.event_id===row.eventId&&c.status==="approved")?"Goedgekeurd":"Niet goedgekeurd"
   ])
  }
 }catch{return fail("Tijdregistraties vereisen correctie voor export.",409)}
 const notes:Cell[][]=[
  ["Tijden zijn per werkpleksegment; totalen worden niet nogmaals als datarij toegevoegd."],
  ["Numerieke duurkolommen zijn decimale uren. Eerste 60 minuten pauze per medewerker/event zijn betaald."],
  ["Overwerk is niet berekend: een goedgekeurde overwerkdefinitie ontbreekt."],
  ["Actieve sessies zijn een momentopname; controleer registraties voor loonverwerking."]
 ]
 let bytes:Uint8Array
 try{bytes=buildXlsx([
  {name:"Werkpleksegmenten",rows:matrix,widths:Array(16).fill(24),boldRows:[1],
   freezeHeader:true,autoFilter:"A1:P1"},
  {name:"Toelichting",rows:notes,widths:[80]}
 ])}catch{return fail("Export is te groot of bevat ongeldige waarden.",413)}
 // Source audit is mandatory: never expose downloaded timesheets when the
 // original audit RPC could not attest that an admin exported the records.
 try{
  signal.throwIfAborted()
  const {data,error}=await db.rpc("upt_audit_export").retry(false).abortSignal(signal)
  signal.throwIfAborted()
  if(error!==null||data!==null)return fail("Export kon niet worden geaudit.",503)
 }catch{return fail("Export kon niet worden geaudit.",503)}
 return new Response(bytes.buffer as ArrayBuffer,{headers:{
  "Content-Type":mime,"Content-Disposition":'attachment; filename="uptilldawn-uren.xlsx"',
  "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
 }})
}
