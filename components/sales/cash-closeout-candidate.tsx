'use client'

import {useMemo} from 'react'
import {createClient} from '@/lib/supabase/crew-client'
import {signedCashCloseoutCandidate,type CashCloseoutCandidateRpc} from '@/lib/sales/own-cash-closeout-candidate'
import {OwnShiftCloseout} from './own-shift-closeout'
import type {CashShiftScope} from '@/lib/sales/own-shift-closeout'

export function CashCloseoutCandidate({scope,label,locale}:{scope:CashShiftScope;label:string;locale:'nl'|'en'|'fr'|'de'}){
 const transport=useMemo(()=>{
  const client=createClient()
  return signedCashCloseoutCandidate(client.rpc.bind(client) as unknown as CashCloseoutCandidateRpc)
 },[])
 return <OwnShiftCloseout scope={scope} label={label} locale={locale} transport={transport}/>
}
