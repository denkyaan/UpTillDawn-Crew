import Link from 'next/link'
import {redirect} from 'next/navigation'
import {AdministrationUnavailable} from '@/components/administration/administration-unavailable'
import {administrationAccess} from '@/lib/administration/access'
import {requestUiLocale} from '@/lib/server-locale'

const returnArea={
 overview:{path:'/portals/administration',text:{nl:'Terug naar overzicht',fr:'Retour à la vue d’ensemble',en:'Back to overview',de:'Zurück zur Übersicht'}},
 logistics:{path:'/portals/administration/modules/logistics',text:{nl:'Terug naar logistiek',fr:'Retour à la logistique',en:'Back to logistics',de:'Zurück zur Logistik'}},
 events:{path:'/portals/administration/modules/events',text:{nl:'Terug naar evenementen',fr:'Retour aux événements',en:'Back to events',de:'Zurück zu Veranstaltungen'}},
 tasks:{path:'/portals/administration/modules/tasks',text:{nl:'Terug naar taken',fr:'Retour aux tâches',en:'Back to tasks',de:'Zurück zu den Aufgaben'}},
 settings:{path:'/portals/administration/modules/settings',text:{nl:'Terug naar instellingen',fr:'Retour aux paramètres',en:'Back to settings',de:'Zurück zu den Einstellungen'}},
} as const

/** Reuse the Admin surface only after independently enforcing both portals'
 * permissions. The shared screen and its existing signed RPCs still check
 * their original access; this presentation wrapper grants nothing. */
export async function OfficeAdminOperation({render,back='logistics',existingCrewHelp=false}:{render:()=>Promise<React.ReactNode>;back?:keyof typeof returnArea;existingCrewHelp?:boolean}){
 const access=await administrationAccess()
 const locale=await requestUiLocale()
 if(!access.ok){
  if(access.status===503)return <AdministrationUnavailable locale={locale}/>
  redirect(access.status===401?'/login/administration':'/portals')
 }
 const current=access.user
 const target=returnArea[back]
 // The Office HELP entry embeds only the existing shift-scoped crew incident
 // screen. Other shared operations still require the original Admin gate.
 if(!existingCrewHelp&&(current.role!=='admin'||current.account_blocked||!(current.realIsAdmin&&current.approved||current.isOwner)))redirect(target.path)
 return <div className="space-y-2">
  <div className="mx-auto max-w-6xl px-5 pt-4">
   <Link prefetch={false} href={target.path} className="text-sm font-semibold text-violet-400">{target.text[locale]}</Link>
  </div>
  {await render()}
 </div>
}
