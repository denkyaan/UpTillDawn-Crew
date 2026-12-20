import {exportReadGroup} from '@/lib/administration/export-read-group'
import {withRequestDeadline} from '@/lib/request-deadline'
import {administrativeExportAccess} from '@/lib/administration/export-access'
import {NextResponse} from 'next/server'
import ExcelJS from 'exceljs'
import {createClient} from '@/lib/supabase/crew-server'
import {salesExportPeriod,salesExportTime,salesLocalTimeColumn,salesUtcTimeColumn} from '@/lib/sales/recorded-time'
import {exportSellerNames} from '@/lib/sales/export-seller-names'
import {readSalesExportPages} from '@/lib/venue/sales-export-pages'
import {ownRegisterExport,ownRegisterCorrectionsTitle,ownRegisterCorrectionsWidths,ownRegisterExportTitle,ownRegisterExportWidths,ownRegisterMoneyColumns,ownRegisterSourceNote} from '@/lib/sales/own-register-export'

import {ownWorkplaceExportRows,scopedOwnWorkplaceExportRows,ownWorkplaceExportTitle,ownWorkplaceExportWidths,ownWorkplaceHeaderRow,ownWorkplaceMoneyColumn} from '@/lib/sales/own-register-workplace-export'
import {confirmedSalesExportDesk,salesExportFilename,salesExportScope} from '@/lib/sales/sales-export-scope'
import {legacyCashExpectedUnknown,legacyCashOpeningUnknown,legacyRefundSummary,legacySalesCloseout} from '@/lib/sales/legacy-sales-closeout'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const safeHeaders={'cache-control':'private, no-store','x-content-type-options':'nosniff'}
const fail=(message:string,status:number)=>new NextResponse(message,{status,headers:safeHeaders})


function safe(value:unknown){
  const text=value==null?'':String(value)
  return /^[=+\-@]/.test(text)?`'${text}`:text
}

function money(cents:number){
  return Math.round(cents)/100
}

export async function GET(request:Request){
  try{return await withRequestDeadline(27_000,signal=>exportSales(request,signal),request.signal)}
  catch{return fail('Salesexport kon niet volledig worden geladen.',503)}
}

async function exportSales(request:Request,signal:AbortSignal){
  const s=await createClient()
  signal.throwIfAborted()
  const {data:{user},error:sessionError}=await s.auth.getUser()
  signal.throwIfAborted()
  if(sessionError||!user)return fail('Aanmelden vereist.',401)
  const access=await administrativeExportAccess(()=>s.rpc('upt_is_approved'),()=>s.rpc('upt_is_admin',{uid:user.id}),signal)
  if(access==='denied')return fail('Geen toegang.',403)
  if(access==='unavailable')return fail('Toegangscontrole tijdelijk niet beschikbaar.',503)

  const scope=salesExportScope(new URL(request.url).searchParams)
  if(!scope)return fail('Ongeldig evenement of werkplek.',400)
  const {eventId,workplaceId}=scope
  const desk=workplaceId?await confirmedSalesExportDesk(eventId,workplaceId,()=>
    s.from('workplaces').select('id,event_id,name').eq('event_id',eventId).eq('id',workplaceId).retry(false).abortSignal(signal).maybeSingle()
  ).catch(()=>undefined):null
  if(workplaceId&&!desk)return desk===undefined?fail('Werkplek kon niet worden gecontroleerd.',503):fail('Werkplek niet beschikbaar.',404)
  signal.throwIfAborted()
  const deskArgs=workplaceId?{p_workplace:workplaceId}:{}
  const sales=await exportReadGroup(signal,readSignal=>Promise.all([
    s.from('events').select('id,name,start_at,end_at').eq('id',eventId).retry(false).abortSignal(readSignal).single(),
    readSalesExportPages((from,to)=>{
      const query=s.from('sales_transactions').select('*',{count:'exact'}).eq('event_id',eventId)
      return (workplaceId?query.eq('workplace_id',workplaceId):query).order('created_at').order('id').retry(false).abortSignal(readSignal).range(from,to)
    },row=>row?.id,readSignal),
    readSalesExportPages((from,to)=>{
      const query=s.from('sales_registers').select('*',{count:'exact'}).eq('event_id',eventId)
      return (workplaceId?query.eq('workplace_id',workplaceId):query).order('workplace_id').retry(false).abortSignal(readSignal).range(from,to)
    },row=>row?.workplace_id,readSignal),
    desk?Promise.resolve([desk]):readSalesExportPages((from,to)=>s.from('workplaces').select('id,name',{count:'exact'}).eq('event_id',eventId).order('id').retry(false).abortSignal(readSignal).range(from,to),row=>row?.id,readSignal),
    s.rpc('upt_own_register_admin_report',{p_event:eventId,...deskArgs}).retry(false).abortSignal(readSignal),
  ])).catch(()=>null)
  signal.throwIfAborted()
  if(!sales||sales[0]?.error!==null||sales[0].data?.id!==eventId){
    return fail('Salesexport kon niet volledig worden geladen.',503)
  }
  const [eventResult,transactions,registers,workplaces,ownResult]=sales
  const event=eventResult.data
  const closeout=legacySalesCloseout(transactions,registers,eventId,workplaceId)
  const eventTime=salesExportPeriod(event.start_at,event.end_at)
  if(!closeout||!eventTime){
    return fail('Salesexport kon niet volledig worden geladen.',503)
  }
  const {start,end}=eventTime
  const ownReport=ownResult?.error===null?await ownRegisterExport(ownResult.data,eventId,(after,attempt)=>
    s.rpc('upt_own_register_admin_review_page',{p_event:eventId,...deskArgs,p_after_case:after}).retry(false).abortSignal(attempt),signal,workplaceId):null
  if(!ownReport)return fail('Salesexport kon niet volledig worden geladen.',503)
  signal.throwIfAborted()
  const personName=await exportSellerNames(transactions,ids=>s.rpc('upt_admin_personnel_details_v2').select('id,full_name').in('id',ids).retry(false).abortSignal(signal),signal).catch(()=>null)
  if(!personName)return fail('Salesexport kon niet volledig worden geladen.',503)
  const workplaceName=new Map(workplaces.map(row=>[row.id,row.name]))
  const sign=(tx:{transaction_type:string})=>tx.transaction_type==='refund'?-1:1

  const wb=new ExcelJS.Workbook()
  wb.creator='Up Till Dawn Crew'
  wb.created=new Date()

  const txSheet=wb.addWorksheet('Transacties')
  txSheet.columns=[
    {header:salesLocalTimeColumn,key:'time',width:25},
    {header:'Evenement',key:'event',width:28},
    {header:'Werkplek/kassa',key:'workplace',width:24},
    {header:'Item',key:'item',width:28},
    {header:'Categorie',key:'category',width:14},
    {header:'Type',key:'type',width:14},
    {header:'Aantal',key:'quantity',width:10},
    {header:'Prijs/stuk',key:'unit',width:14},
    {header:'Totaal',key:'total',width:14},
    {header:'Betaalmethode',key:'payment',width:16},
    {header:'Medewerker',key:'seller',width:24},
    {header:'Notitie',key:'notes',width:36},
    {header:salesUtcTimeColumn,key:'utc',width:29},
  ]
  for(const tx of transactions){
    const time=salesExportTime(tx.created_at)
    if(!time)return fail('Salesexport kon niet volledig worden geladen.',503)
    txSheet.addRow({
      time:time.wallClock,utc:time.utc,
      event:safe(event.name),
      workplace:safe(workplaceName.get(tx.workplace_id)||'Werkplek'),
      item:safe(tx.product_name),
      category:tx.sale_category==='merch'?'Merch':'Token',
      type:tx.transaction_type==='refund'?'Refund':'Verkoop',
      quantity:sign(tx)*tx.quantity,
      unit:money(tx.unit_price_cents),
      total:sign(tx)*money(Number(tx.total_cents)),
      payment:tx.payment_method==='cash'?'Cash':'Kaart',
      seller:safe(tx.seller_id?personName.get(tx.seller_id)||'Personeelslid':'—'),
      notes:safe(tx.notes),
    })
  }
  txSheet.getRow(1).font={bold:true}
  txSheet.views=[{state:'frozen',ySplit:1}]
  txSheet.autoFilter={from:'A1',to:'M1'}
  txSheet.getColumn('time').numFmt='yyyy-mm-dd hh:mm'
  txSheet.getColumn('unit').numFmt='€ #,##0.00'
  txSheet.getColumn('total').numFmt='€ #,##0.00'

  const summary=wb.addWorksheet('Samenvatting')
  const {net,tills}=closeout
  summary.addRows([
    ['Evenement',safe(event.name),salesUtcTimeColumn],
    ['Start (Brussel)',start.wallClock,start.utc],
    ['Einde (Brussel)',end.wallClock,end.utc],
    [ownRegisterSourceNote],
    ['Netto omzet',money(net.event)],
    ['Cash',money(net.cash)],
    ['Kaart',money(net.card)],
    ['Merch',money(net.merch)],
    ['Tokens',money(net.token)],
  ])
  summary.getColumn(1).width=36
  summary.getColumn(2).width=28
  summary.getColumn(3).width=28
  summary.getCell('B2').numFmt=summary.getCell('B3').numFmt='yyyy-mm-dd hh:mm'
  for(let row=5;row<=9;row++)summary.getCell(row,2).numFmt='€ #,##0.00'

  summary.addRow([])
  summary.addRow(['Kassa/werkplek','Begininhoud cash','Netto cashverkopen','Verwachte cash'])
  summary.getRow(summary.rowCount).font={bold:true}
  for(const till of tills){
    const row=summary.addRow([
      safe(workplaceName.get(till.workplaceId)||'Kassa '+till.workplaceId),
      till.openingCents===null?legacyCashOpeningUnknown:money(till.openingCents),
      money(till.netCashCents),
      till.expectedCents===null?legacyCashExpectedUnknown:money(till.expectedCents),
    ])
    for(let col=2;col<=4;col++)if(typeof row.getCell(col).value==='number')row.getCell(col).numFmt='€ #,##0.00'
  }

  summary.addRow([])
  for(const [label,cents] of legacyRefundSummary(net)){
    summary.addRow([label,money(cents)]).getCell(2).numFmt='€ #,##0.00'
  }

  if(desk)summary.addRow(['Bereik: alleen deze werkplek',safe(desk.name),desk.id])
  const ownRows=ownReport.ledger
  const own=wb.addWorksheet(ownRegisterExportTitle)
  own.addRows(ownRows)
  ownRegisterExportWidths.forEach((width,index)=>{own.getColumn(index+1).width=width})
  own.getRow(4).font={bold:true}
  for(let row=5;row<=8&&row<=ownRows.length;row++){
    for(const column of ownRegisterMoneyColumns)own.getRow(row).getCell(column).numFmt='€ #,##0.00'
  }

  const byWorkplace=wb.addWorksheet(ownWorkplaceExportTitle)
  byWorkplace.addRows(desk?scopedOwnWorkplaceExportRows(ownReport.report,desk):ownWorkplaceExportRows(sales[4].data,ownReport.report,workplaceName))
  ownWorkplaceExportWidths.forEach((width,index)=>{byWorkplace.getColumn(index+1).width=width})
  if(byWorkplace.rowCount>=ownWorkplaceHeaderRow)byWorkplace.getRow(ownWorkplaceHeaderRow).font={bold:true}
  for(let row=ownWorkplaceHeaderRow+1;row<=byWorkplace.rowCount;row++){
    for(let column=1;column<=ownWorkplaceExportWidths.length;column++)
      if(ownWorkplaceMoneyColumn(column))byWorkplace.getRow(row).getCell(column).numFmt='€ #,##0.00'
  }

  const corrections=wb.addWorksheet(ownRegisterCorrectionsTitle)
  corrections.addRows(ownReport.corrections)
  ownRegisterCorrectionsWidths.forEach((width,index)=>{corrections.getColumn(index+1).width=width})
  if(ownReport.corrections.length>=4)corrections.getRow(4).font={bold:true}

  const buffer=await wb.xlsx.writeBuffer()
  signal.throwIfAborted()
  return new NextResponse(new Uint8Array(buffer),{
    headers:{
      'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition':`attachment; filename="${salesExportFilename(eventId,workplaceId)}"`,
      ...safeHeaders,
    },
  })
}
