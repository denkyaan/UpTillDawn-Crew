"use client"
import {useEffect,useLayoutEffect,useRef,useState} from "react"
import {usePathname} from "next/navigation"
import Link from "next/link"
import {LayoutDashboard,CalendarDays,Wallet,Boxes,Users,Settings,FileText,ClipboardList,Music,FileSignature,UserRoundCheck,CalendarClock,Receipt,Landmark,Ticket,ChartNoAxesColumn,Package,Truck,FolderOpen,ShieldCheck,Contact,Handshake,Megaphone,Bell,Workflow,Bot,ShieldBan,SlidersHorizontal,MessagesSquare,Clock3,ShoppingBag,UserRound} from "lucide-react"
import {administrationModules} from "@/lib/administration/modules"
import {administrationNavigationGroups,administrationRoute,administrationCategoryForPath} from "@/lib/administration/navigation"
import {activeUiLocale,LANGUAGE_APPLIED_EVENT,type SupportedUiLocale} from "@/lib/locale-preferences"

const categoryIcons={overview:LayoutDashboard,planning:CalendarDays,finance:Wallet,operations:Boxes,relations:Users,management:Settings}
const categories=administrationNavigationGroups
const route=administrationRoute
const subtabIcons:Record<string,typeof LayoutDashboard>={
 dashboard:LayoutDashboard,timesheets:Clock3,sales:ShoppingBag,profile:UserRound,events:CalendarDays,artists:Music,contracts:FileSignature,staff:UserRoundCheck,tasks:ClipboardList,rosters:CalendarClock,
 finance:Wallet,invoices:Receipt,banking:Landmark,ticketing:Ticket,reports:ChartNoAxesColumn,
 inventory:Package,logistics:Truck,documents:FolderOpen,permits:ShieldCheck,
 personnel:Users,chat:MessagesSquare,contacts:Contact,counterparties:Contact,sponsors:Handshake,marketing:Megaphone,"promotion-tasks":ClipboardList,
 notifications:Bell,automations:Workflow,ai:Bot,"promotion-discipline":ShieldBan,settings:SlidersHorizontal
}
export function AdministrationNavigation({initialLocale,canManagePromotion}:{initialLocale:SupportedUiLocale;canManagePromotion:boolean}){
 const pathname=usePathname()
 const navigation=useRef<HTMLElement>(null)
 const focusOnOpen=useRef(false)
 const [locale,setLocale]=useState(initialLocale)
 useEffect(()=>{const apply=()=>setLocale(activeUiLocale());apply();addEventListener(LANGUAGE_APPLIED_EVENT,apply);return()=>removeEventListener(LANGUAGE_APPLIED_EVENT,apply)},[])
 const [selectedCategory,setSelectedCategory]=useState<{key:string;pathname:string}|null>(null)
 const current=administrationCategoryForPath(pathname)
 const selected=categories.find(group=>group.key===(selectedCategory?.pathname===pathname?selectedCategory.key:"overview"))!
 const visible=selected.key!=="overview"
 useLayoutEffect(()=>{
  if(visible&&focusOnOpen.current)navigation.current?.querySelector<HTMLAnchorElement>('[data-administration-subtab]')?.focus()
  focusOnOpen.current=false
 },[selected.key,visible])
 useEffect(()=>{
  const onKey=(event:KeyboardEvent)=>{
   if(event.key==="Escape"&&visible&&!event.defaultPrevented){
    if(navigation.current?.contains(document.activeElement)&&document.activeElement?.closest('#administration-subtabs')){
     navigation.current.querySelector<HTMLButtonElement>('[data-administration-category][aria-expanded="true"]')?.focus()
    }
    setSelectedCategory({key:"overview",pathname})
   }
  }
  window.addEventListener("keydown",onKey)
  return()=>window.removeEventListener("keydown",onKey)
 },[pathname,visible])
 useEffect(()=>{window.dispatchEvent(new CustomEvent("uptilldawn-navigation-expanded",{detail:{open:visible}}));return()=>{window.dispatchEvent(new CustomEvent("uptilldawn-navigation-expanded",{detail:{open:false}}))}},[visible])
  useEffect(()=>{const dismiss=()=>setSelectedCategory({key:"overview",pathname});window.addEventListener("uptilldawn-navigation-dismiss",dismiss);return()=>window.removeEventListener("uptilldawn-navigation-dismiss",dismiss)},[pathname])
 const isActiveSubtab=(slug:string)=>pathname===route(slug)||(pathname.startsWith(route(slug)+"/")&&slug!=="dashboard")
 return <><nav ref={navigation} aria-label={({nl:"Administratie navigatie",fr:"Navigation administrative",en:"Administration navigation",de:"Verwaltungsnavigation"} as const)[locale]} className="fixed inset-x-0 bottom-0 z-[65] border-t bg-card pb-[env(safe-area-inset-bottom)] lg:sticky lg:top-0 lg:inset-x-auto lg:border-x lg:rounded-xl">
 {visible&&<div id="administration-subtabs" role="region" aria-label={selected.title[locale]} className="border-b bg-card p-2"><strong className="mb-2 block text-xs">{selected.title[locale]}</strong><div className="grid grid-cols-3 gap-1.5 max-h-[38dvh] overflow-x-hidden overflow-y-auto overscroll-contain">{selected.slugs.filter(slug=>slug!=="promotion-discipline"||canManagePromotion).map(slug=>{const m=administrationModules.find(item=>item.slug===slug);const title=slug==="staff"?({nl:"Loonexport",fr:"Export paie",en:"Payroll export",de:"Lohnexport"} as const)[locale]:slug==="timesheets"?({nl:"Werkstaten",fr:"Feuilles de temps",en:"Timesheets",de:"Stundenzettel"} as const)[locale]:slug==="marketing"?({nl:"Promotieoverzicht",fr:"Vue promotion",en:"Promotion overview",de:"Promotion-Übersicht"} as const)[locale]:slug==="promotion-tasks"?({nl:"Promotietaken",fr:"Tâches promotionnelles",en:"Promotion tasks",de:"Promotionaufgaben"} as const)[locale]:slug==="counterparties"?({nl:"Klanten & leveranciers",fr:"Clients et fournisseurs",en:"Customers & suppliers",de:"Kunden & Lieferanten"} as const)[locale]:slug==="personnel"?({nl:"Personeelslijst",fr:"Liste du personnel",en:"Staff directory",de:"Personalverzeichnis"} as const)[locale]:slug==="chat"?({nl:"Chats",fr:"Discussions",en:"Chats",de:"Chats"} as const)[locale]:slug==="promotion-discipline"?({nl:"Promotieblokkeringen",fr:"Blocages promotion",en:"Promotion restrictions",de:"Promotion-Sperren"} as const)[locale]:slug==="rosters"?({nl:"Werkroosters",fr:"Plannings",en:"Rosters",de:"Dienstpläne"} as const)[locale]:slug==="sales"?({nl:"Verkoop",fr:"Ventes",en:"Sales",de:"Verkauf"} as const)[locale]:slug==="profile"?({nl:"Profiel",fr:"Profil",en:"Profile",de:"Profil"} as const)[locale]:m?.title[locale]??slug;const Icon=subtabIcons[slug]??FileText;return <Link key={slug} data-administration-subtab={slug} href={route(slug)} onClick={()=>setSelectedCategory(null)} prefetch={false} aria-current={isActiveSubtab(slug)?"page":undefined} className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 text-center text-[11px] ${isActiveSubtab(slug)?"border-violet-500 text-violet-400":"border-border"}`}><Icon aria-hidden="true" className="h-4 w-4 shrink-0"/><span className="w-full break-words leading-tight">{title}</span></Link>})}</div></div>}
 <div className="grid grid-cols-6 gap-0.5 px-1 py-2">{categories.map(group=>{
  const Icon=categoryIcons[group.key]
  const active=visible?group.key===selected.key:group.key===current
  const label=group.title[locale]
  const className=`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-2 text-[10px] ${active?"bg-violet-500/15 text-violet-400":"text-muted-foreground"}`
  const content=<><Icon className="h-5 w-5" aria-hidden="true"/><span className="w-full break-words text-center leading-tight">{label}</span></>
  if(group.key==="overview"){
   return <Link key={group.key} data-administration-category={group.key} href={route("dashboard")} prefetch={false}
    onClick={event=>{
     if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return
     setSelectedCategory(null)
     // Use the committed URL rather than a potentially stale layout render.
     if(window.location.pathname===route("dashboard")&&!window.location.search&&!window.location.hash)event.preventDefault()
    }} aria-label={label} aria-current={active?"page":undefined} className={className}>{content}</Link>
  }
  return <button type="button" key={group.key} data-administration-category={group.key}
   onClick={event=>{
    focusOnOpen.current=event.detail===0&&selected.key!==group.key
    setSelectedCategory(previous=>previous?.pathname===pathname&&previous.key===group.key?{key:"overview",pathname}:{key:group.key,pathname})
   }}
   aria-pressed={active} aria-label={label} aria-expanded={visible&&selected.key===group.key}
   aria-controls={visible&&selected.key===group.key?"administration-subtabs":undefined} className={className}>{content}</button>
 })}</div>
 </nav></>
}
