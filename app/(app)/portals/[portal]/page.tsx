import Link from 'next/link'
import { requestUiLocale } from '@/lib/server-locale'
import { currentPortalAssignments } from '@/lib/portal-access-server'
import { notFound, redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/actions/auth'
import { LazyAdministrationOverviewDashboard } from '@/components/administration/lazy-administration-overview-dashboard'
import { canOpenPortal, type PortalAssignment } from '@/lib/portal-access'

const portalCopy = {
  nl: { unavailable: "Portaal niet beschikbaar", unavailableDesc: "De toegangscontrole kan momenteel niet worden uitgevoerd. Probeer later opnieuw.", returnToPortals: "Terug naar portalen" },
  fr: { unavailable: "Portail indisponible", unavailableDesc: "Le contrôle d’accès ne peut pas être effectué actuellement. Veuillez réessayer plus tard.", returnToPortals: "Retour aux portails" },
  en: { unavailable: "Portal unavailable", unavailableDesc: "Access verification is currently unavailable. Please try again later.", returnToPortals: "Back to portals" },
  de: { unavailable: "Portal nicht verfügbar", unavailableDesc: "Die Zugriffsprüfung ist derzeit nicht verfügbar. Bitte versuche es später erneut.", returnToPortals: "Zurück zu den Portalen" },
} as const

export const dynamic = 'force-dynamic'

export default async function PortalPage({ params }: { params: Promise<{ portal: string }> }) {
  const { portal } = await params
  if (portal !== 'promotion' && portal !== 'administration') notFound()
  const current = await getCurrentUser()
  if (!current) redirect('/login')
  const locale = await requestUiLocale()
  const t = portalCopy[locale]
  // Verified administrators and the Maker already have portal access.
  // Only role-assigned users need this live RLS-protected membership lookup.
  // Avoid extra Worker/PostgREST work on every privileged portal navigation.
  const { data, error } = !current.realIsAdmin && !current.isOwner
    ? await currentPortalAssignments()
    : { data: [] as PortalAssignment[], error: null }
  if (error && !current.realIsAdmin && !current.isOwner) return <main className="p-6"><h1 className="text-xl font-bold">{t.unavailable}</h1><p className="mt-3">{t.unavailableDesc}</p><Link prefetch={false} href="/portals" className="mt-4 inline-block text-violet-400">{t.returnToPortals}</Link></main>
  if (!current.realIsAdmin && !current.isOwner && !canOpenPortal(portal, (data ?? []) as PortalAssignment[], {
    approved: current.approved,
    blocked: current.account_blocked === true,
  })) return <main className="mx-auto max-w-3xl space-y-4 p-6" role="alert">
    <h1 className="text-2xl font-bold">{({nl:"Geen toegang tot dit portaal",fr:"Accès à ce portail refusé",en:"No access to this portal",de:"Kein Zugang zu diesem Portal"} as const)[locale]}</h1>
    <p>{({nl:"Je account heeft geen goedgekeurde rol voor dit portaal. Controleer je portaalrollen of vraag een beheerder om toegang.",fr:"Votre compte ne possède pas de rôle approuvé pour ce portail. Vérifiez vos rôles ou contactez un administrateur.",en:"Your account has no approved role for this portal. Check your portal roles or contact an administrator.",de:"Dein Konto hat keine genehmigte Rolle für dieses Portal. Prüfe deine Portalrollen oder kontaktiere einen Administrator."} as const)[locale]}</p>
    <Link prefetch={false} href="/portals/roles" className="inline-flex rounded-lg border border-violet-500 px-4 py-2 text-violet-400">{({nl:"Mijn portaalrollen",fr:"Mes rôles de portail",en:"My portal roles",de:"Meine Portalrollen"} as const)[locale]}</Link>
  </main>

  if ((!current.approved || current.account_blocked === true) && !current.isOwner) redirect('/portals')

  // Each administrative module is available once through the persistent
  // six-category navigation. The home page is a compact read-only work pulse.
  if (portal === 'administration') return <>
   {current.isAdmin&&!current.account_blocked&&<div className="mx-auto max-w-6xl px-4 pt-4 md:px-8">
    <Link prefetch={false} data-qa-control="office-operations-open" href="/portals/administration?view=operations" className="rounded-lg border px-3 py-2 text-sm font-semibold">{({nl:'Live operationeel overzicht',fr:'Aperçu opérationnel en direct',en:'Live operations overview',de:'Operative Live-Übersicht'} as const)[locale]}</Link>
   </div>}
   <LazyAdministrationOverviewDashboard locale={locale} currentUserId={current.id} admin={Boolean(current.realIsAdmin||current.isOwner)} />
  </>

  // Keep the dynamic route consistent with the canonical static Promotion page.
  const {default:PromotionHome}=await import('../promotion/page')
  return PromotionHome()
}
