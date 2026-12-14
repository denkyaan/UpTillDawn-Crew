"use client"

import type {ReactNode} from "react"
import type {SupportedUiLocale} from "@/lib/locale-preferences"

type Workspace="admin"|"administration"
export function AdminAiPanel({isAdmin,workspace,onWorkspaceChange,locale,children}:{
 isAdmin:boolean;workspace:Workspace;onWorkspaceChange:(workspace:Workspace)=>void;locale:SupportedUiLocale;children:ReactNode
}){
 const administrationLabel={nl:"Administratie AI",fr:"IA administrative",en:"Administration AI",de:"Verwaltungs-KI"}[locale]
 const buttonClass=(active:boolean)=>`rounded-lg border px-3 py-2 text-sm ${active?"border-violet-500 text-violet-400":""}`
 return <div className="fixed inset-x-3 top-[calc(4.5rem+env(safe-area-inset-top))] z-[80] max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-2xl border bg-background p-4 shadow-2xl sm:absolute sm:inset-x-auto sm:top-[calc(100%+0.5rem)] sm:right-0 sm:w-[min(92vw,430px)] sm:max-h-[75dvh]">
  <div className="space-y-3"><div className="flex gap-2">
   {isAdmin&&<button type="button" aria-pressed={workspace==="admin"} onClick={()=>onWorkspaceChange("admin")} className={buttonClass(workspace==="admin")}>Admin AI</button>}
   <button type="button" aria-pressed={workspace==="administration"} onClick={()=>onWorkspaceChange("administration")} className={buttonClass(workspace==="administration")}>{administrationLabel}</button>
  </div>{children}</div>
 </div>
}
