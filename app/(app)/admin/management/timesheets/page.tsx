import AdministrationTimesheets from "@/app/(app)/portals/administration/timesheets/page"

export const dynamic = "force-dynamic"

export default function Page({searchParams}:{searchParams:Promise<{event?:string;user?:string;status?:string;page?:string;mode?:string}>}){
 return AdministrationTimesheets({searchParams,workspace:"admin"})
}
