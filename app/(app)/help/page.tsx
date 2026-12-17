import {HelpDestinationCard} from '@/components/layout/help-destination-card'
import { getCurrentUser } from '@/lib/actions/auth'

export default async function HelpPage(){
 const user=await getCurrentUser()
 if(!user)return null
 return <main className="mx-auto max-w-4xl space-y-6 p-4 pb-28 md:p-8">
  <header><h1 className="text-3xl font-bold">Help & ondersteuning</h1><p className="mt-2 text-muted-foreground">Hulp bij het gebruik van het operationele platform.</p></header>
  <section className="grid gap-3 sm:grid-cols-2">
   <HelpDestinationCard destination="events" title="Evenementen" description="Beschikbaarheid en evenementinformatie."/>
   <HelpDestinationCard destination="briefings" title="Briefings" description="Instructies lezen en bevestigen."/>
   <HelpDestinationCard destination="operations" title="Werkuren" description="Aanwezigheid, pauzes en urenregistratie."/>
   <HelpDestinationCard destination="settings" title="Instellingen" description="Account- en appinstellingen."/>
  </section>
  <p className="text-sm text-muted-foreground">Voor vragen over een evenement kun je contact opnemen met je verantwoordelijke of een beheerder via de chat.</p>
 </main>
}
