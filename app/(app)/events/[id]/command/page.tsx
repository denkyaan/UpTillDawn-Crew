import Link from 'next/link'
import {notFound,redirect} from 'next/navigation'
import {AdministrationUnavailable} from '@/components/administration/administration-unavailable'
import {readArtistBooking} from '@/lib/administration/artist-booking-read'
import {EventCommand} from '@/components/events/event-command'
import {adminArtistRegisterPath,adminContractRegisterPath,eventArtistId,eventArtistWorkspacePath,eventArtistWorkspaceSelection} from '@/lib/events/event-artist-workspace'
import {getCurrentUser} from '@/lib/actions/auth'
import {createClient} from '@/lib/supabase/crew-server'
import {requestUiLocale} from '@/lib/server-locale'

export const dynamic='force-dynamic'

export default async function EventCommandPage({params,searchParams}:{params:Promise<{id:string}>;searchParams?:Promise<{artists?:unknown;booking?:unknown;version?:unknown;error?:string;edit?:string;q?:string;kind?:string;page?:string;historyPage?:string;communicationSaved?:string;reminderUnconfirmed?:string}>}){
 const query=await searchParams
 const selection=eventArtistWorkspaceSelection(query)
 if(selection===null)return <EventCommand params={params}/>
 if(!selection)notFound()
 const event=eventArtistId((await params).id)
 if(!event)notFound()
 const user=await getCurrentUser()
 if(!user)redirect('/login')
 if(!user.isOwner&&(!user.realIsAdmin||!user.approved||user.account_blocked))notFound()
 if(selection.view==='new'){
   const {default:NewArtistBooking}=await import('@/app/(app)/portals/administration/modules/artists/new/page')
   return <NewArtistBooking params={Promise.resolve({adminArtistEvent:event})}/>
  }
 if('bookingId' in selection){
  const scope={id:selection.bookingId,adminArtistEvent:event}
  if(selection.view==='booking'){
   const {default:ArtistBookingDetail}=await import('@/app/(app)/portals/administration/modules/artists/[id]/page')
   return <ArtistBookingDetail params={Promise.resolve(scope)} searchParams={Promise.resolve({historyPage:query?.historyPage,communicationSaved:query?.communicationSaved,reminderUnconfirmed:query?.reminderUnconfirmed})}/>
  }
  if(selection.view==='agreement'){
   const {default:ArtistAgreementDraft}=await import('@/app/(app)/portals/administration/modules/artists/[id]/agreement/page')
   return <ArtistAgreementDraft params={Promise.resolve(scope)}/>
  }
  if(selection.view==='signing'){
   const {default:ArtistSigningCheck}=await import('@/app/(app)/portals/administration/modules/artists/[id]/agreement/signing-check/[versionId]/page')
   return <ArtistSigningCheck params={Promise.resolve({...scope,versionId:selection.versionId})}/>
  }
  const [db,locale]=await Promise.all([createClient(),requestUiLocale()])
  const bookingRead=await readArtistBooking(signal=>db.from('admin_artist_bookings').select('id,event_id')
   .eq('id',selection.bookingId).eq('event_id',event).retry(false).abortSignal(signal).maybeSingle(),selection.bookingId,event)
  if(bookingRead.kind==='unavailable')return <AdministrationUnavailable locale={locale} inAdmin/>
  if(bookingRead.kind!=='ready')notFound()
  if(selection.view==='contacts'){
   const {default:ContactDirectory}=await import('@/app/(app)/portals/administration/counterparties/page')
   return <ContactDirectory params={Promise.resolve({adminArtistEvent:event,artistBooking:selection.bookingId})} searchParams={Promise.resolve({error:query?.error,edit:query?.edit,q:query?.q,kind:query?.kind,page:query?.page})}/>
  }
  const {AdministrationAiBookingNotes}=await import('@/components/administration/administration-ai-booking-notes')
  const back=({nl:'Terug naar boeking',fr:'Retour à la réservation',en:'Back to booking',de:'Zurück zur Buchung'} as const)[locale]
  return <main className="mx-auto max-w-4xl space-y-4 p-4 pb-28 md:p-8">
   <Link href={eventArtistWorkspacePath(event,{view:'booking',bookingId:selection.bookingId})} className="font-semibold text-violet-400">← {back}</Link>
   <AdministrationAiBookingNotes key={selection.bookingId} locale={locale} initialBookingId={selection.bookingId} lockedBooking/>
  </main>
 }
 const [db,locale,{ArtistContractRoster}]=await Promise.all([createClient(),requestUiLocale(),import('@/components/administration/artist-contract-roster')])
 const back=({nl:'Terug naar evenementdossier',fr:'Retour au dossier de l’événement',en:'Back to event dossier',de:'Zurück zur Veranstaltungsakte'} as const)[locale]
 return <main className="mx-auto max-w-6xl space-y-4 p-4 pb-28 md:p-8">
  <Link href={`/events/${event}/command`} className="font-semibold text-violet-400">← {back}</Link>
  <nav className="flex flex-wrap gap-3 text-sm text-violet-400">
   <Link href={adminArtistRegisterPath}>{({nl:"Alle boekingen",fr:"Toutes les réservations",en:"All bookings",de:"Alle Buchungen"} as const)[locale]}</Link>
   <Link href={adminContractRegisterPath+"?event="+event}>{({nl:"Contractregister",fr:"Registre des contrats",en:"Contract register",de:"Vertragsregister"} as const)[locale]}</Link>
  </nav>
  <ArtistContractRoster db={db} requestedEvent={event} locale={locale}
   createHref={()=>eventArtistWorkspacePath(event,{view:'new'})}
   agreementHref={bookingId=>eventArtistWorkspacePath(event,{view:'agreement',bookingId})}/>
 </main>
}
