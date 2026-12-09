import OriginalPage from '@/app/(app)/incidents/page'
import {OfficeAdminOperation} from '@/components/administration/office-admin-operation'

export const dynamic='force-dynamic'

export default async function AdministrationOperation({searchParams:requested}:{searchParams:Promise<{event?:string;workplace?:string;user?:string;focus?:string;incident?:string;help?:string;scope?:string}>}){
 // Keep the renderer stable while the shared Office guard suspends on Main.
 const params=await requested
 const searchParams=Promise.resolve(params)
 if(params.help==='1')return <OfficeAdminOperation render={()=>OriginalPage({searchParams,officeHelp:true})} existingCrewHelp/>
 return <OfficeAdminOperation render={()=>OriginalPage({searchParams})}/>
}
