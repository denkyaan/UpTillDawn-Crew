"use client"

import {useEffect} from "react"
import {installWorkplaceRefresh} from "@/lib/workplace-refresh"
import {useRouter} from "next/navigation"

const copy={
 nl:['Live personeelsstatus is tijdelijk niet beschikbaar.','Personeelsstatus opnieuw laden'],
 en:['Live staff status is temporarily unavailable.','Reload staff status'],
 fr:['Le statut du personnel en direct est temporairement indisponible.','Recharger le statut du personnel'],
 de:['Der Live-Personalstatus ist vorübergehend nicht verfügbar.','Personalstatus neu laden'],
}

export function DashboardLiveStatusRecovery({locale,autoRefresh=false}:{locale:keyof typeof copy;autoRefresh?:boolean}){
 const router=useRouter()
 useEffect(()=>autoRefresh?installWorkplaceRefresh(()=>router.refresh()):undefined,[autoRefresh,router])
 const [notice,retry]=copy[locale]
 return <div role="status" className="space-y-2 rounded-xl border border-amber-500/40 p-3">
  <p>{notice}</p>
  <button type="button" className="rounded-lg border px-3 py-2 font-semibold" onClick={()=>router.refresh()}>{retry}</button>
 </div>
}
