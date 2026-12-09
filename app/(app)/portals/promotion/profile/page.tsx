import {requestUiLocale} from '@/lib/server-locale'
import {ProfileForm} from '@/components/crew/profile-form'
import {PushNotificationSettings} from '@/components/push-notification-settings'
import {LanguageSwitcher} from '@/components/language-switcher'
import {PromotionUnavailable} from '@/components/promotion/promotion-unavailable'
import {promotionSelfServiceAccess} from '../self-service-access'

export const dynamic='force-dynamic'

export default async function PromotionProfile(){
 const [access,locale]=await Promise.all([promotionSelfServiceAccess(),requestUiLocale()])
 if(!access.ok)return access.unavailable?<PromotionUnavailable locale={locale}/>:null
 const {db,user}=access
 const t={
  nl:['Mijn profiel','Taal','Profiel kon niet worden geladen.'],
  fr:['Mon profil','Langue','Impossible de charger le profil.'],
  en:['My profile','Language','Unable to load profile.'],
  de:['Mein Profil','Sprache','Profil konnte nicht geladen werden.'],
 }[locale]
 const [details,preference,options]=await Promise.all([
  db.rpc('upt_own_profile_details'),db.rpc('upt_own_workplace_preference'),db.rpc('upt_profile_workplace_options'),
 ])
 const profile=details.data?.[0]
 const photo=profile?.profile_photo_url?await db.storage.from('profile-photos').createSignedUrl(profile.profile_photo_url,300):null
 return <main className="mx-auto max-w-5xl space-y-5 p-5">
  <h1 className="text-2xl font-bold" data-no-translate>{t[0]}</h1>
  <section className="rounded-xl border p-4">{details.error||!profile?<p role="alert" data-no-translate>{t[2]}</p>:
   <ProfileForm locale={locale} id={user.id} initial={profile} photoUrl={photo?.data?.signedUrl} preferredWorkplaceId={preference.data||null}
    workplaceOptions={(options.data??[]).map(option=>({id:option.id,name:option.name}))} isAdminProfile={user.realRole==='admin'}/>}</section>
  <section className="rounded-xl border p-4"><h2 className="mb-3 text-xl font-bold" data-no-translate>{t[1]}</h2><LanguageSwitcher/></section>
  <PushNotificationSettings/>
 </main>
}
