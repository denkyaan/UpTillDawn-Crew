import {WorkplaceWorkspace} from '@/components/crew/workplace-workspace'

export const dynamic='force-dynamic'

export default function WorkplacesPage({searchParams}:{searchParams?:Promise<{event?:string;workplace?:string;register?:string}>}){
 return <WorkplaceWorkspace searchParams={searchParams}/>
}
