import {readOwnProfileSettings} from '@/lib/own-profile-settings-read'
import {ProfileReadFeedback} from '@/components/crew/profile-read-feedback'
import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import {redirect} from 'next/navigation'
import {administrationAccess} from '@/lib/administration/access'
import {requestUiLocale} from '@/lib/server-locale'
import {ProfileForm} from '@/components/crew/profile-form'
import {PushNotificationSettings} from '@/components/push-notification-settings'
import {LanguageSwitcher} from '@/components/language-switcher'

export const dynamic='force-dynamic'

export default async function AdministrationProfile(){
 const access=await administrationAccess()
 if(!access.ok){
  if(access.status===503)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  redirect(access.status===401?'/login/administration':'/portals')
 }
 const {db,user}=access
 const locale=await requestUiLocale()
 const t=({nl:{title:'Mijn profiel',language:'Taal'},fr:{title:'Mon profil',language:'Langue'},en:{title:'My profile',language:'Language'},de:{title:'Mein Profil',language:'Sprache'}} as const)[locale]
 const isAdminProfile=user.realRole==='admin'
 const {profile,workplaceReadFailed,photoUrl,preferredWorkplaceId,workplaceOptions}=await readOwnProfileSettings(db,user.id,isAdminProfile)
 return <main className="mx-auto max-w-5xl space-y-5 p-5"><h1 className="text-2xl font-bold">{t.title}</h1>
  <section className="rounded-xl border p-4">{!profile?<ProfileReadFeedback locale={locale} reason="profile"/>:workplaceReadFailed?<ProfileReadFeedback locale={locale} reason="workplace"/>:<ProfileForm locale={locale} id={user.id} initial={profile} photoUrl={photoUrl} preferredWorkplaceId={preferredWorkplaceId} workplaceOptions={workplaceOptions} isAdminProfile={isAdminProfile}/>}</section>
  <section className="rounded-xl border p-4"><h2 className="mb-3 text-xl font-bold">{t.language}</h2><LanguageSwitcher/></section>
  <PushNotificationSettings locale={locale}/>
 </main>
}
