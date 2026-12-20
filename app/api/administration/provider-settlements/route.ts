import {approveProviderSettlement} from '@/modern/src/api/native-bank-settlement-writes'
import {nativeProviderSettlementRegister} from '@/modern/src/api/native-bank-settlement-registers'
import {NextResponse} from 'next/server'
import type {SupabaseClient} from '@supabase/supabase-js'
import {administrationAccess,sameOrigin} from '@/lib/administration/access'
export const dynamic='force-dynamic'
const reply=(payload:unknown,status=200)=>NextResponse.json(payload,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
const asDb=(value:unknown)=>value as SupabaseClient
export async function GET(request:Request){
 const access=await administrationAccess(request.signal)
 if(!access.ok)return reply({error:'access_denied'},access.status)
 return nativeProviderSettlementRegister(asDb(access.db),request.signal)
}
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:'forbidden'},403)
 const site=request.headers.get('sec-fetch-site')
 if(site!==null&&site!=='same-origin'&&site!=='none')return reply({error:'forbidden'},403)
 const access=await administrationAccess(request.signal)
 if(!access.ok)return reply({error:'access_denied'},access.status)
 return approveProviderSettlement(asDb(access.db),request)
}
