import {canUseAdminFinance,invoiceWorkspacePath} from "@/lib/administration/finance-workspace"
import Link from 'next/link'
import {notFound} from 'next/navigation'
import PeppolPreparation from '@/components/administration/peppol-preparation'
import {administrationPageAccess} from '@/lib/administration/page-access'
import AdministrationAccessNotice from '@/components/administration/portal-access-notice'
import {AdministrationUnavailable} from '@/components/administration/administration-unavailable'
import {requestUiLocale} from '@/lib/server-locale'
import {peppolCopy} from '@/lib/administration/peppol-copy'
import PeppolDocumentFields from '@/components/administration/peppol-document-fields'
import {withRequestDeadline} from '@/lib/request-deadline'

export default async function Page({params,adminTool=false}:{params:Promise<{id:string}>;adminTool?:boolean}){
 const access=await administrationPageAccess()
 if(!access.ok){
  if(access.status===503)return <AdministrationUnavailable locale={await requestUiLocale()} inAdmin={adminTool}/>
  return <AdministrationAccessNotice status={access.status}/>
 }
 if(adminTool&&!canUseAdminFinance(access.user))notFound()
 const id=(await params).id.toLowerCase()
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))notFound()
 const doc=await withRequestDeadline(5_500,signal=>access.db.from('admin_financial_documents')
  .select('id,kind,status,buyer_reference,order_reference,delivery_date,delivery_country')
  .eq('id',id).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
 const locale=await requestUiLocale()
 if(!doc||doc.error||doc.data===undefined)return <AdministrationUnavailable locale={locale} inAdmin={adminTool}/>
 if(doc.data===null)notFound()
 if(doc.data.id!==id)return <AdministrationUnavailable locale={locale} inAdmin={adminTool}/>
 const lines=await withRequestDeadline(5_500,signal=>access.db.from('admin_financial_lines')
  .select('id,description,quantity,unit_price,vat_rate,unit_code,vat_category,vat_exemption_reason')
  .eq('document_id',id).order('created_at').order('id').limit(1001).retry(false).abortSignal(signal)).catch(()=>null)
 const retry={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}[locale]
 const lineData=!lines?.error&&Array.isArray(lines?.data)?lines.data:null
 return <main className="mx-auto max-w-4xl space-y-5 p-4">
  <Link className="text-violet-400 underline" href={invoiceWorkspacePath(adminTool)}>← {peppolCopy[locale].finance}</Link>
  <PeppolPreparation key={id} documentId={id} locale={locale} adminTool={adminTool}/>
  {lineData===null?<div role="alert" data-no-translate className="space-y-2"><p>{peppolCopy[locale].error}</p><a className="underline" href="">{retry}</a></div>:
   <PeppolDocumentFields document={doc.data} lines={lineData} canEnrich={Boolean(access.user.isAdmin||access.user.isOwner)} locale={locale} preparationLink={false} adminTool={adminTool}/>}
 </main>
}
