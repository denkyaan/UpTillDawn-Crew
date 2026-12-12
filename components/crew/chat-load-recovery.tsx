"use client"

import {useRouter} from "next/navigation"

export function ChatLoadRecovery({message,retry}:{message:string;retry:string}){
 const router=useRouter()
 return <div data-chat-read-error="true" className="space-y-3 rounded-xl border p-4">
  <p role="alert">{message}</p>
  <button type="button" className="rounded-lg border px-4 py-2 font-semibold" onClick={()=>router.refresh()}>{retry}</button>
 </div>
}
