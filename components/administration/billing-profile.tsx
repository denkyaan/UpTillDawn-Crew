import {confirmBillingProfile,readBillingProfile,readBillingRevision} from "@/lib/administration/billing-profile-receipt"
import {PlatformOperationFailure} from "@/lib/administration/platform-operation-receipts"
import {adminBillingPath,billingWorkspacePath,canUseAdminFinance,financeWorkspaceField,officeBillingPath,wantsAdminFinance} from "@/lib/administration/finance-workspace"
import {revalidatePath} from 'next/cache'
import {redirect} from 'next/navigation'
import type {SupabaseClient} from '@supabase/supabase-js'
import {administrationPageAccess} from '@/lib/administration/page-access'
import {billingParty,billingFields} from '@/lib/administration/peppol-server'
import {peppolPartyIssues,normalizeEnterprise} from '@/lib/administration/peppol'
import {requestUiLocale} from '@/lib/server-locale'
import {BillingAddressFields} from '@/components/administration/billing-address-fields'
import {peppolCopy,peppolFieldLabels,localeIndex} from '@/lib/administration/peppol-copy'

const fieldLengths={name:200,street_address:300,postal_code:32,city:120,country_code:2,enterprise_number:50,vat_number:50,tax_registration:100,peppol_endpoint:200,iban:34} as const
async function save(form:FormData){
 'use server'
 const access=await administrationPageAccess()
 const adminTool=wantsAdminFinance(form),path=billingWorkspacePath(adminTool)
 if(adminTool&&(!access.ok||!canUseAdminFinance(access.user)))redirect("/unauthorized")
 if(!access.ok)redirect(path+'?billing=error')
 const db=access.db as unknown as SupabaseClient
 const values=Object.fromEntries(billingFields.map(key=>[key,String(form.get(key)??'').trim()]))
 if(Object.values(values).some(value=>value.length>300||/[\u0000-\u001f]/.test(value)))redirect(path+'?billing=error')
 values.country_code=values.country_code.toUpperCase()
 values.enterprise_number=normalizeEnterprise(values.enterprise_number,values.country_code)
 values.vat_number=values.vat_number.replace(/[.\s-]/g,'').toUpperCase()
 values.iban=values.iban.replace(/\s/g,'').toUpperCase()
 const existing=await readBillingRevision(signal=>db.from('admin_billing_profile')
  .select('singleton,updated_at').eq('singleton',true).abortSignal(signal).maybeSingle().retry(false))
 if((existing?.updated_at??'')!==String(form.get('version')??''))redirect(path+'?billing=error')
 try{
  await confirmBillingProfile(signal=>(existing?
   db.from('admin_billing_profile').update(values).eq('singleton',true).eq('updated_at',existing.updated_at):
   db.from('admin_billing_profile').insert({...values,singleton:true}))
   .select('singleton').retry(false).abortSignal(signal))
 }catch(error){
  if(error instanceof PlatformOperationFailure&&error.kind==='unknown')throw error
  redirect(path+'?billing=error')
 }
 revalidatePath(officeBillingPath)
 revalidatePath(adminBillingPath)
}
async function approve(form:FormData){
 'use server'
 const access=await administrationPageAccess()
 const adminTool=wantsAdminFinance(form),path=billingWorkspacePath(adminTool)
 if(adminTool&&(!access.ok||!canUseAdminFinance(access.user)))redirect("/unauthorized")
 if(!access.ok||(!access.user.isAdmin&&!access.user.isOwner))redirect(path+'?billing=error')
 const db=access.db as unknown as SupabaseClient
 const profile=await readBillingRevision(signal=>db.from('admin_billing_profile')
  .select('*').eq('singleton',true).abortSignal(signal).maybeSingle().retry(false))
 if(!profile||profile.updated_at!==form.get('version')||peppolPartyIssues(billingParty(profile),'seller').length)redirect(path+'?billing=error')
 try{
  await confirmBillingProfile(signal=>db.from('admin_billing_profile').update({approved_by:access.user.id,approved_at:new Date().toISOString()})
   .eq('singleton',true).eq('updated_at',profile.updated_at).select('singleton').retry(false).abortSignal(signal))
 }catch(error){
  if(error instanceof PlatformOperationFailure&&error.kind==='unknown')throw error
  redirect(path+'?billing=error')
 }
 revalidatePath(officeBillingPath)
 revalidatePath(adminBillingPath)
}
export default async function BillingProfile({failed=false,adminTool=false}:{failed?:boolean;adminTool?:boolean}){
 const access=await administrationPageAccess()
 if(!access.ok||adminTool&&!canUseAdminFinance(access.user))return null
 const result=await readBillingProfile(signal=>(access.db as unknown as SupabaseClient)
  .from('admin_billing_profile').select('*').eq('singleton',true).abortSignal(signal).maybeSingle().retry(false))
 const locale=await requestUiLocale(),t=peppolCopy[locale],index=localeIndex[locale]
 if(!result.available){
  const retry={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}[locale]
  return <section data-no-translate className="space-y-2 p-5">
   <p role="alert">{t.error}</p>
   <a href="" className="inline-flex rounded-lg border px-3 py-2 font-semibold">{retry}</a>
  </section>
 }
 const {profile}=result
 const party=billingParty(profile)
 const issues=peppolPartyIssues(party,'seller')
 return <section aria-label={t.company} className="mx-auto mb-8 max-w-6xl space-y-4 rounded-xl border bg-card p-5">
  <h2 className="text-xl font-semibold">{t.company}</h2><p role="status">{profile?.approved_at?t.approved:t.unapproved}</p><p className="text-sm text-muted-foreground">{t.changed}</p>
  {failed&&<p role="alert" className="text-red-400">{t.conflict}</p>}
  <form action={save} className="grid gap-3 sm:grid-cols-2">{adminTool&&<input type="hidden" name={financeWorkspaceField} value="admin"/>}<input type="hidden" name="version" value={String(profile?.updated_at??'')}/>
   <BillingAddressFields locale={locale} defaults={{street_address:party.street_address,postal_code:party.postal_code,city:party.city,country_code:party.country_code}}/>
   {billingFields.filter(key=>!['street_address','postal_code','city','country_code'].includes(key)).map(key=><label key={key} className="space-y-1 text-sm">{peppolFieldLabels[key][index]}<input name={key} defaultValue={party[key]||((key==='country_code')?'BE':'')} maxLength={fieldLengths[key]} placeholder={key==='peppol_endpoint'?'0208:0123456749':undefined} className="block w-full rounded-lg border bg-background p-3"/></label>)}
   <button type="submit" className="rounded-lg bg-violet-600 px-4 py-3 text-white">{t.save}</button>
  </form>
  {profile&&!profile.approved_at&&issues.length>0&&<ul className="list-disc pl-5 text-sm">{issues.map((issue,i)=><li key={i}>{peppolFieldLabels[issue.path.split('.').at(-1) as keyof typeof peppolFieldLabels]?.[index]??t.company}: {t[issue.code]}</li>)}</ul>}
  {profile&&!profile.approved_at&&(access.user.isAdmin||access.user.isOwner)&&<form action={approve}>{adminTool&&<input type="hidden" name={financeWorkspaceField} value="admin"/>}<input type="hidden" name="version" value={String(profile.updated_at??'')}/><button disabled={issues.length>0} type="submit" className="rounded-lg border border-violet-500 px-4 py-3 disabled:opacity-50">{t.approve}</button></form>}
 </section>
}
