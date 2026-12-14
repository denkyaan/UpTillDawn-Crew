import {PlatformWorkspace} from '@/components/admin/platform-workspace'

export const dynamic='force-dynamic'

export default async function PlatformPage({searchParams}:{searchParams?:Promise<{assetsPage?:string}>}){
 const params=await searchParams
 return <PlatformWorkspace assetsPage={params?.assetsPage}/>
}
