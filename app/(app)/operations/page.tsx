import {OperationsWorkspace,type OperationsSearch} from './operations-workspace'

export const dynamic='force-dynamic'

export default function Page({searchParams}:{searchParams?:OperationsSearch}){
 return <OperationsWorkspace searchParams={searchParams}/>
}
