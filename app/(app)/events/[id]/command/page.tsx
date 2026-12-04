import {EventCommand} from '@/components/events/event-command'

export const dynamic='force-dynamic'

export default function EventCommandPage({params}:{params:Promise<{id:string}>}){
 return <EventCommand params={params}/>
}
