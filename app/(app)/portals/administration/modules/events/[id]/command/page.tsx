import {EventCommand} from '@/components/events/event-command'

export const dynamic='force-dynamic'

export default function AdministrationEventCommandPage({params}:{params:Promise<{id:string}>}){
 return <EventCommand params={params} workspace="administration"/>
}
