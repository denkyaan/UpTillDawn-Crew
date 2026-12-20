import {nativeBankStatementRegister} from '@/modern/src/api/native-bank-settlement-registers'
import {importBankStatement,reviewBankStatement} from '@/modern/src/api/native-bank-settlement-writes'
import {NextResponse} from 'next/server'
import type {SupabaseClient} from '@supabase/supabase-js'
import {administrationAccess,sameOrigin} from '@/lib/administration/access'

export const dynamic='force-dynamic'
const response=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{
 'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'
}})
const client=(db:unknown)=>db as SupabaseClient
/** Read-only authenticated statement register and outstanding invoice candidates. */
export async function GET(request:Request){
 const access=await administrationAccess(request.signal)
 if(!access.ok)return response({error:'access_denied'},access.status)
 return nativeBankStatementRegister(client(access.db),request.signal)
}
/** Store claimed bank transactions; never mark an invoice paid without a separate Admin decision. */
export async function POST(request:Request){
 if(!sameOrigin(request))return response({error:'forbidden'},403)
 const access=await administrationAccess(request.signal)
 if(!access.ok)return response({error:'access_denied'},access.status)
 return importBankStatement(client(access.db),request)
}
/** Final accounting entries require an explicit Admin click and SQL-enforced permission. */
export async function PATCH(request:Request){
 if(!sameOrigin(request))return response({error:'forbidden'},403)
 const access=await administrationAccess(request.signal)
 if(!access.ok)return response({error:'access_denied'},access.status)
 return reviewBankStatement(client(access.db),request)
}
