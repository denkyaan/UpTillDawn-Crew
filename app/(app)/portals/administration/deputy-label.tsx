import {withRequestDeadline} from "@/lib/request-deadline"
import {requestTimeoutMs} from "@/lib/request-timeout-policy"
import {createClient} from "@/lib/supabase/crew-server"
import type {SupabaseClient} from "@supabase/supabase-js"
import type {SupportedUiLocale} from "@/lib/locale-preferences"

export default async function AdministrationDeputyLabel({userId,locale}:{userId:string;locale:SupportedUiLocale}){
 const s=(await createClient()) as unknown as SupabaseClient
 const result=await withRequestDeadline(requestTimeoutMs('interactive'),signal=>
  s.from('upt_organization_leadership').select('slot').eq('user_id',userId).in('slot',['left_hand','right_hand']).abortSignal(signal).maybeSingle()
 ).catch(()=>null)
 const slot=result?.error?null:result?.data?.slot
 const name=slot==='left_hand'?({nl:'Linkerhand',fr:'Bras gauche',en:'Left hand',de:'Linke Hand'} as const)[locale]:slot==='right_hand'?({nl:'Rechterhand',fr:'Bras droit',en:'Right hand',de:'Rechte Hand'} as const)[locale]:null
 return name?<div className="mx-auto mt-2 max-w-6xl rounded-lg border px-3 py-2 text-xs font-semibold text-violet-400">{name}</div>:null
}
