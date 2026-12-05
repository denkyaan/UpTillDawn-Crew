import {getCurrentUser} from '@/lib/actions/auth'
import {redirect} from 'next/navigation'
import {PersonnelApprovals,type PersonnelApprovalSearch} from '@/components/admin/personnel-approvals'

export const dynamic='force-dynamic'

export default async function Page({searchParams}:{searchParams?:Promise<PersonnelApprovalSearch>}){
 const current=await getCurrentUser()
 if(!current?.isAdmin)redirect('/')
 return <PersonnelApprovals params={searchParams?await searchParams:{}}/>
}
