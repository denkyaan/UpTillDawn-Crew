import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const root=new URL('../',import.meta.url)
const routes={crew:'app/(app)/settings/page.tsx',administration:'app/(app)/portals/administration/profile/page.tsx',promotion:'app/(app)/portals/promotion/profile/page.tsx'}
const files=Object.fromEntries(Object.entries(routes).map(([name,url])=>[name,new URL(url,root).href]))
const feedback=['components/crew/profile-read-feedback','components/administration/administration-unavailable','components/promotion/promotion-unavailable']
const observed=new Set([...Object.values(files),...feedback.map(path=>new URL(path+'.tsx',root).href)])
const slot=Symbol.for('upt.profile.entry.runtime'),state='globalThis[Symbol.for("upt.profile.entry.runtime")]'
const jsx=JSON.stringify(import.meta.resolve('react/jsx-runtime'))
const stubs={
 'next/link':'import {jsx} from '+jsx+';export default ({prefetch,...props})=>jsx("a",props)',
 'next/navigation':'export function redirect(path){throw Error("REDIRECT:"+path)}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/lib/administration/access':'export const administrationAccess=async()=>'+state+'.access',
 '../self-service-access':'export const promotionSelfServiceAccess=async()=>'+state+'.access',
 '@/components/language-switcher':'import {jsx} from '+jsx+';export const LanguageSwitcher=()=>jsx("select",{"data-fixture-language":true})',
 '@/components/push-notification-settings':'import {jsx} from '+jsx+';export const PushNotificationSettings=({locale})=>jsx("section",{"data-fixture-push-locale":locale})',
 '@/components/crew/profile-form':'import {jsx} from '+jsx+';export const ProfileForm=props=>jsx("form",{"data-profile-fixture":props.id,"data-preferred":props.preferredWorkplaceId??"","data-photo":props.photoUrl??"","data-admin-profile":props.isAdminProfile,children:props.initial.full_name})',
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL&&observed.has(context.parentURL)&&Object.hasOwn(stubs,id))return {
   url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true,
  }
  if(id.startsWith('@/')){
   const path=new URL(id.slice(2),root)
   const file=new URL(path.href+'.tsx')
   if(observed.has(file.href))return next(file.href,context)
   return next(new URL(path.href+'.ts').href,context)
  }
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(!observed.has(url))return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const pages={}
try{for(const [name,file] of Object.entries(files))pages[name]=(await import(file)).default}finally{hook.deregister()}

const actorId='10000000-0000-4000-8000-000000000001',post='10000000-0000-4000-8000-000000000002'
const profile={id:actorId,full_name:'Fixture Name',email:'fixture@example.invalid',home_address:null,phone_number:null,date_of_birth:null,
 national_register_number:null,iban:null,profile_photo_url:'fixture/profile.webp'}
const user={id:actorId,email:'fallback@example.invalid'}
const ack=data=>({data,error:null})
const failed={data:null,error:{code:'timeout'}}
const responses={
 upt_own_profile_details:ack([profile]),upt_own_workplace_preference:ack(post),
 upt_profile_workplace_options:ack([{id:post,name:'Fixture post'}]),upt_current_is_owner:ack(false),
}
async function render(route,locale,options={}){
 const expected={...responses,...options.receipts}
 const reads=[],previews=[]
 const actor={id:actorId,realRole:options.admin?'admin':'staff',isAdmin:Boolean(options.admin)}
 const db={auth:{getUser:async()=>({data:{user:options.noUser?null:user},error:null})},rpc(name){
  assert.ok(Object.hasOwn(expected,name),name)
  const q={retry(value){assert.equal(value,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
   then(resolve,reject){reads.push(name);return Promise.resolve(expected[name]).then(resolve,reject)},
  }
  return q
 },storage:{from(bucket){assert.equal(bucket,'profile-photos');return {
  async createSignedUrl(path,seconds){previews.push(path);assert.equal(seconds,300);return options.preview??ack({signedUrl:'/fixture-photo'})},
 }}}}
 globalThis[slot]={locale,actor,db,access:options.access??{ok:true,db,user:actor}}
 try{return {html:renderToStaticMarkup(await pages[route]()),reads,previews}}finally{delete globalThis[slot]}
}

test('none of the three Original profile portals treats a partial profile as editable',async()=>{
 for(const route of Object.keys(routes))for(const locale of ['nl','en','fr','de']){
  for(const receipt of [ack([{id:actorId}]),{data:[profile]},{data:[profile],error:false}]){
   const {html,previews}=await render(route,locale,{receipts:{upt_own_profile_details:receipt}})
   assert.match(html,/data-profile-read-feedback="profile"/)
   assert.match(html,/href=""/)
   assert.doesNotMatch(html,/data-profile-fixture=/)
   assert.deepEqual(previews,[])
  }
 }
})

test('Original Personal, Administration and Promotion keep device preferences available on profile or workplace retry',async t=>{
 const localized={
  nl:['Mijn profiel','Opnieuw proberen','Profiel kon niet worden geladen.','Je werkplekvoorkeur'],
  en:['My profile','Try again','Unable to load profile.','Could not load your preferred workplace'],
  fr:['Mon profil','Réessayer','Impossible de charger le profil.','Impossible de charger votre poste préféré'],
  de:['Mein Profil','Erneut versuchen','Profil konnte nicht geladen werden.','Dein bevorzugter Arbeitsplatz'],
 }
 for(const route of Object.keys(routes))await t.test(route,async()=>{
  for(const [locale,[title,retry,profileError,workplaceError]] of Object.entries(localized)){
   const good=await render(route,locale)
   assert.ok(good.html.includes(route==='crew'?'Mijn profiel':title),route+locale)
   assert.match(good.html,new RegExp('data-profile-fixture="'+actorId+'" data-preferred="'+post+'" data-photo="/fixture-photo"'))
   assert.match(good.html,/Fixture Name/)
   assert.deepEqual(good.previews,[profile.profile_photo_url])
   for(const [rpc,receipt,reason,text] of [
    ['upt_own_profile_details',failed,'profile',profileError],
    ['upt_own_profile_details',ack([{...profile,phone_number:42}]),'profile',profileError],
    ['upt_own_workplace_preference',{data:null},'workplace',workplaceError],
    ['upt_own_workplace_preference',ack(undefined),'workplace',workplaceError],
    ['upt_own_workplace_preference',ack('   '),'workplace',workplaceError],
    ['upt_profile_workplace_options',{data:[]},'workplace',workplaceError],
    ['upt_profile_workplace_options',failed,'workplace',workplaceError],
   ]){
    const unknown=await render(route,locale,{receipts:{[rpc]:receipt}})
    assert.ok(unknown.html.includes('data-profile-read-feedback="'+reason+'"'))
    assert.ok(unknown.html.includes(text))
    assert.ok(unknown.html.includes(retry))
    assert.match(unknown.html,/href=""/)
    assert.match(unknown.html,/data-fixture-language="true"/)
    assert.ok(unknown.html.includes('data-fixture-push-locale="'+locale+'"'))
    assert.doesNotMatch(unknown.html,/data-profile-fixture=/)
   }
   const empty=await render(route,locale,{receipts:{
    upt_own_profile_details:ack([{...profile,full_name:null,profile_photo_url:null}]),
    upt_own_workplace_preference:ack(null),upt_profile_workplace_options:ack([]),
   }})
   assert.match(empty.html,/data-preferred="" data-photo=""/)
   assert.doesNotMatch(empty.html,/data-profile-read-feedback=/)
   assert.deepEqual(empty.previews,[])
  }
 })
})

test('an optional missing photo does not block editing; Core Admin does not query unrelated preferences',async()=>{
 for(const route of Object.keys(routes))for(const preview of [failed,{data:{signedUrl:'/unacknowledged'}},ack({signedUrl:42}),ack({signedUrl:'   '})]){
  const admin=await render(route,'en',{admin:true,preview,receipts:{upt_current_is_owner:{data:true}}})
  assert.match(admin.html,/data-photo="" data-admin-profile="true"/)
  assert.doesNotMatch(admin.html,/data-profile-read-feedback|href="\/god-mode\/login"/)
  assert.deepEqual(admin.reads,route==='crew'?['upt_own_profile_details','upt_current_is_owner']:['upt_own_profile_details'])
 }
 const owner=await render('crew','en',{admin:true,receipts:{upt_current_is_owner:ack(true)}})
 assert.match(owner.html,/href="\/god-mode\/login"/)
})

test('portal access outages keep the local retry and do not load a partial preferences page',async()=>{
 const access={ok:false,status:503,unavailable:true}
 const localized={en:['Administration temporarily unavailable','Promotion temporarily unavailable'],
  nl:['Administratie tijdelijk niet beschikbaar','Promotie tijdelijk niet beschikbaar'],
  fr:['Administration temporairement indisponible','Promotion temporairement indisponible'],
  de:['Verwaltung vorübergehend nicht verfügbar','Promotion vorübergehend nicht verfügbar']}
 for(const [locale,titles] of Object.entries(localized))for(const [index,route] of ['administration','promotion'].entries()){
  const unavailable=await render(route,locale,{access})
  assert.ok(unavailable.html.includes(titles[index]))
  assert.match(unavailable.html,/href=""/)
  assert.doesNotMatch(unavailable.html,/data-fixture-language|data-fixture-push-locale|data-profile-fixture/)
  assert.deepEqual(unavailable.reads,[])
 }
 const anonymous=await render('crew','nl',{noUser:true})
 assert.equal(anonymous.html,'')
 assert.deepEqual(anonymous.reads,[])
})
