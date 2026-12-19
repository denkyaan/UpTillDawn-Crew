import {redirect} from 'next/navigation'
import {createClient} from '@/lib/supabase/crew-server'
import {requestUiLocale} from '@/lib/server-locale'
import {qrAttendanceCopy} from '@/lib/qr-attendance-copy'
import {readQrEntry} from '@/lib/qr-entry-read'
import QrShiftRequest from '@/components/crew/qr-shift-request'

export const dynamic='force-dynamic'

export default async function QrEntryPage(){
 const state=await createClient().then(s=>readQrEntry(
  ()=>s.auth.getUser(),
  signal=>s.rpc('upt_current_profile').abortSignal(signal),
 ),()=> 'unavailable' as const)
 if(state==='signIn')redirect('/login?next=/qr')
 if(state==='restricted')redirect('/unauthorized')
 const locale=await requestUiLocale()
 const t=qrAttendanceCopy[locale]
 if(state==='unavailable')return <main className="mx-auto max-w-lg space-y-4 p-6">
  <h1 className="text-3xl font-black">{t.title}</h1>
  <p role="alert">{t.unavailable}</p>
  <a className="inline-block rounded-lg border px-3 py-2" href="/qr">{t.retry}</a>
 </main>
 return <QrShiftRequest initialLocale={locale}/>
}
