import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/crew-server'
import { requestUiLocale } from '@/lib/server-locale'
import { qrAttendanceCopy } from '@/lib/qr-attendance-copy'
import { readQrResource } from '@/lib/qr-resource-read'

export const dynamic='force-dynamic'

export default async function QrResourcePage({params}:{params:Promise<{code:string}>}){
  const {code}=await params
  const result=await createClient().then(s=>readQrResource(
   ()=>s.auth.getUser(),
   signal=>s.rpc('upt_resolve_qr_resource',{p_code:code}).abortSignal(signal),
  ),()=>({status:'unavailable'} as const))
  if(result.status==='signIn')redirect('/login?next=/q/'+encodeURIComponent(code))
  if(result.status==='missing')redirect('/qr')
  if(result.status==='ready')redirect(result.route)
  const t=qrAttendanceCopy[await requestUiLocale()]
  return <main className="mx-auto max-w-lg space-y-4 p-6">
   <h1 className="text-3xl font-black">{t.title}</h1>
   <p role="alert">{t.unavailable}</p>
   <a className="inline-block rounded-lg border px-3 py-2" href={'/q/'+encodeURIComponent(code)}>{t.retry}</a>
  </main>
}
