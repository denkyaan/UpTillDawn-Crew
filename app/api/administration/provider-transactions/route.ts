import {NextResponse} from 'next/server'
import type {SupabaseClient} from '@supabase/supabase-js'
import {administrationAccess,sameOrigin} from '@/lib/administration/access'
import {confirmedProviderTransactionImport,type ImportClient} from '@/lib/administration/provider-transaction-import'
import {eventPayRecordedCoverage,reportProviderTransactions} from '@/lib/administration/provider-transaction-report'
import {readProviderTransactionSnapshot} from '@/lib/administration/provider-transaction-snapshot'
import {salesReconciliationCsv,salesReconciliationExceptionsCsv} from '@/lib/administration/sales-reconciliation-report'

export const dynamic='force-dynamic'
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
const dbClient=(db:unknown)=>db as SupabaseClient

/** Only authenticated Administration reads may see transaction references and exceptions. */
export async function GET(request:Request){
 const access=await administrationAccess(request.signal)
 if(!access.ok)return reply({error:'access_denied'},access.status)
 const formats=new URL(request.url).searchParams.getAll('export')
 const [format]=formats
 if(formats.length>1||(format!==undefined&&!['net','exceptions'].includes(format)))return reply({error:'invalid_export'},400)
 const data=await readProviderTransactionSnapshot(dbClient(access.db),{signal:request.signal})
 if(!data)return reply({error:'reconciliation_unavailable_or_too_large'},503)
 let report
 try{
  report=reportProviderTransactions(data)
  if(!format)return reply({report,transactionCount:data.length,eventPayRecordedCoverage:eventPayRecordedCoverage(data)})
 }catch{return reply({error:'invalid_reconciliation_data'},503)}
 const csv=format==='net'?salesReconciliationCsv(report):salesReconciliationExceptionsCsv(report)
 const filename=format==='net'?'provider-sales-reconciliation.csv':'provider-sales-exceptions.csv'
 return new NextResponse(csv,{headers:{
  'Content-Type':'text/csv; charset=utf-8',
  'Content-Disposition':'attachment; filename="'+filename+'"',
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'
 }})
}

/** All-or-nothing import. No invoice, payout, cash or inventory mutation is performed. */
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:'forbidden'},403)
 const access=await administrationAccess(request.signal)
 if(!access.ok)return reply({error:'access_denied'},access.status)
 const result=await confirmedProviderTransactionImport(access.db as unknown as ImportClient,request)
 return reply(result.body,result.status)
}
