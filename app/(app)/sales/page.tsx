import {SalesReport} from '@/components/sales/sales-report'

export const dynamic='force-dynamic'

export default function SalesPage({searchParams}:{searchParams:Promise<{event?:string;workplace?:string;tab?:string;scope?:string;registerReport?:string;receipt?:string}>}){
 return <SalesReport searchParams={searchParams} view="admin"/>
}
