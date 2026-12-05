import OriginalPage from '@/app/(app)/briefings/page'
import {OfficeAdminOperation} from '@/components/administration/office-admin-operation'

export const dynamic='force-dynamic'

export default async function AdministrationOperation({searchParams:requested}:{searchParams:Promise<{event?:string;workplace?:string;user?:string;focus?:string;incident?:string}>}){
 // Keep the renderer stable while the shared Office guard suspends on Main.
 const searchParams=Promise.resolve(await requested)
 // Resolve the guard and page in one original request. Avoid a second
 // React suspense/cache boundary around this data-heavy asynchronous view.
 return await OfficeAdminOperation({render:()=>OriginalPage({searchParams})})
}
