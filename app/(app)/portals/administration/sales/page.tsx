import {SalesReport} from '@/components/sales/sales-report'

export const dynamic='force-dynamic'

export default function AdministrationSales({searchParams}:{searchParams:Promise<{event?:string;workplace?:string}>}){
 return <SalesReport searchParams={searchParams} view="administration"/>
}
