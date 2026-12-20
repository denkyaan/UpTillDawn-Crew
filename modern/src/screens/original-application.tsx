import {QR_LOGIN_RETURN,qrLoginPreference} from "../../../lib/qr-login-continuity.ts"
import {originalSearchParams} from '../compat/search-params'
import {Component,Suspense,lazy,startTransition,useEffect,useMemo,useState,type ReactNode,type ComponentType} from 'react'
import {Navigate,Route,Routes,matchPath,useLocation,useParams} from 'react-router-dom'
import {ThemeProvider} from 'next-themes'
import {AuthProvider,useAuth} from 'main-source/lib/providers.tsx'
import {AdminSelectionProvider} from 'main-source/lib/admin-selection-context.tsx'
import {LazyPwaRegister} from 'main-source/components/lazy-client-bootstraps.tsx'
import {WorkspaceContinuity} from 'main-source/components/auth/workspace-continuity.tsx'
import {Toaster} from 'main-source/components/ui/sonner.tsx'
import {FirstUseInstallPrompt} from 'main-source/components/first-use-install-prompt.tsx'
import {LocaleSync} from '@/components/locale-sync'
import AppLayout from 'main-source/app/(app)/layout.tsx'
import OriginalLoading from 'main-source/app/(app)/loading.tsx'
import SettingsLoading from 'main-source/app/(app)/settings/loading.tsx'
import OriginalError from 'main-source/app/(app)/error.tsx'
import NotFound from '../original/not-found'
import {routes} from 'main-source/routes'
import {OriginalRequest,originalRoutePromise} from '../original/runtime'
import {IncidentAccessRedirect} from '../original/incident-access-redirect'
import {godModeEntryRedirect} from '../shared/god-mode-entry'
import {needsRouteReload} from '../shared/route-load-recovery'
import {ProtectedStartupRecovery} from '../shared/startup-recovery'
import styles from '../app.css?inline'

// A dedicated portal still resolves its original permission-gated layout
// before rendering any children; unrelated routes don't download the layout.
const AdministrationLayout=lazy(()=>import('main-source/app/(app)/portals/administration/layout.tsx'))
const PromotionLayout=lazy(()=>import('main-source/app/(app)/portals/promotion/layout.tsx'))

// Save notices are persisted in a cookie until the toaster reads them.
const PushPermissionPrompt=lazy(()=>import('main-source/components/push-permission-prompt.tsx')
 .then(module=>({default:module.PushPermissionPrompt})).catch(()=>({default:()=>null})))
const SaveSuccessToaster=lazy(()=>import('main-source/components/save-success-toaster.tsx').then(module=>({default:module.SaveSuccessToaster})))
const pages=routes.map(r=>({...r,Page:lazy(r.load)}))
class Boundary extends Component<{children:ReactNode;reset:()=>void;revision:string},{error:Error|null;revision:string}>{
 state={error:null as Error|null,revision:this.props.revision}
 static getDerivedStateFromProps(props:{revision:string},state:{revision:string}){return props.revision!==state.revision?{error:null,revision:props.revision}:null}
 static getDerivedStateFromError(error:Error){return {error}}
 render(){if(this.state.error?.message==='DOCUMENT_NOT_FOUND')return <NotFound/>;if(this.state.error?.message==='DOCUMENT_REDIRECT')return null;return this.state.error?<OriginalError error={this.state.error} reset={()=>{if(needsRouteReload(this.state.error)){window.location.reload();return}this.setState({error:null});this.props.reset()}}/>:this.props.children}
}
function Loading({settings=false}:{settings?:boolean}){
 const [waitingTooLong,setWaitingTooLong]=useState(false)
 useEffect(()=>{
  const timeout=setTimeout(()=>setWaitingTooLong(true),9000)
  return ()=>clearTimeout(timeout)
 },[])
 // Offer an explicit same-route retry without exposing protected content or
 // interpreting a slow authorization read as a signed-out session.
 if(waitingTooLong)return <div data-app-error="true" data-protected-route-recovery>
  <ProtectedStartupRecovery/>
 </div>
 return settings?<SettingsLoading/>:<OriginalLoading/>
}
function Page({Screen,revision}:{Screen:ComponentType<Record<string,unknown>>;revision:string}){
 const values=useParams(),location=useLocation()
 const params=useMemo(()=>originalRoutePromise(Object.fromEntries(Object.entries(values).filter(([name])=>name!=='*'))),[values])
 const searchParams=useMemo(()=>originalRoutePromise(originalSearchParams(location.search)),[location.search])
 return <Boundary revision={revision} reset={()=>window.dispatchEvent(new Event('upt-source-refresh'))}><Suspense fallback={<Loading settings={location.pathname==='/settings'}/>}><Screen params={params} searchParams={searchParams}/></Suspense></Boundary>
}
function AuthenticatedRoutes(){
 const location=useLocation(),auth=useAuth()
 const [revision,setRevision]=useState(0)
 useEffect(()=>{const refresh=()=>startTransition(()=>setRevision(n=>n+1));window.addEventListener('upt-source-refresh',refresh);return()=>window.removeEventListener('upt-source-refresh',refresh)},[])
 useEffect(()=>{document.body.classList.add('font-sans','antialiased');return()=>document.body.classList.remove('font-sans','antialiased')},[])
 useEffect(()=>{
  if(auth.loading||auth.user)return
  const qr=qrLoginPreference(location.pathname)
  if(qr)try{window.sessionStorage.setItem(QR_LOGIN_RETURN,qr)}catch{/* Login remains usable without storage. */}
 },[auth.loading,auth.user,location.pathname])
 // Scope and error state are discarded on identity, role, query or route change.
 const identityKey=[auth.user?.id,auth.roleMode,auth.isOwner].join(':')
 const requestKey=[identityKey,location.key,revision].join(':')
 const content=useMemo(()=><Routes>{pages.map(({path,Page:Screen})=>{
  let node=<Page Screen={Screen} revision={requestKey}/>
  if(path.startsWith('/portals/administration'))node=<AdministrationLayout>{node}</AdministrationLayout>
  if(path.startsWith('/portals/promotion'))node=<PromotionLayout>{node}</PromotionLayout>
  if(!['/maker-mode','/qr','/q/:code'].includes(path)&&!path.startsWith('/god-mode'))node=<AppLayout>{node}</AppLayout>
  return <Route key={path} path={path} element={node}/>
 })}<Route path="*" element={<AppLayout><NotFound/></AppLayout>}/></Routes>,[requestKey])
 if(auth.loading)return <Loading/>
 // A failed permission read is not a verified denial. Keep the requested
 // route and reveal no protected content until the profile can be confirmed.
 if(auth.profileUnavailable)return <div data-app-error="true" data-session-profile-recovery>
  <ProtectedStartupRecovery/>
 </div>
 // The QR location is only a return preference; the original page still
 // validates the signed session and resolves the resource after login.
 const godModeTarget=godModeEntryRedirect(location.pathname,{signedIn:!!auth.user,owner:auth.isOwner})
 if(godModeTarget)return <Navigate to={godModeTarget} replace/>
 if(!auth.user&&(['/maker-mode','/qr'].includes(location.pathname)||
    matchPath('/q/:code',location.pathname)))return <Navigate to="/login" replace/>
 // The original /shifts source is an authenticated alias of /workplaces.
 // Resolve it at the router boundary BEFORE the asynchronous Next-source
 // AppLayout/Page Suspense wrappers. Redirecting only the nested route
 // child can leave the URL at /shifts indefinitely when its parent is
 // suspended. The destination still uses the exact original AppLayout,
 // signed-user RPC/RLS checks and workplace permissions; no access is granted.
 if(location.pathname==='/shifts'&&auth.user)
  return <Navigate to="/workplaces" replace/>
 // These three existing source pages unconditionally redirect. Preserve the
 // same authenticated alias before async source rendering, retaining all
 // destination layouts and their signed authorization checks.
 if(auth.user&&(location.pathname==='/admin/management'||location.pathname==='/admin/health'))
  return <Navigate to="/admin" replace/>
 if(auth.user&&location.pathname==='/portals/administration/overview')
  return <Navigate to="/portals/administration" replace/>
 // Signed and remaining routes retain their original per-page auth checks.
 const original=<OriginalRequest key={identityKey} revision={requestKey}><Boundary key={identityKey} revision={requestKey} reset={()=>setRevision(n=>n+1)}><Suspense fallback={<Loading/>}>{content}</Suspense></Boundary></OriginalRequest>
 // Original /incidents redirects non-admin users without a current shift or
 // work context to /events. Like /shifts, this redirect must resolve before
 // the suspended source layout. Recheck the SAME RLS-filtered work data,
 // not a cached local role or a client-provided permission.
 if(location.pathname==='/incidents'&&auth.user&&auth.profile)
  return <IncidentAccessRedirect key={identityKey} userId={auth.user.id} isAdmin={auth.roleMode==='admin'} loading={<Loading/>}>{original}</IncidentAccessRedirect>
 return original
}
export default function OriginalApplication(){
 return <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange><style>{styles}</style>
  <AuthProvider><AdminSelectionProvider><WorkspaceContinuity/><LazyPwaRegister/><FirstUseInstallPrompt/><Suspense fallback={null}><PushPermissionPrompt/></Suspense><Suspense fallback={null}><SaveSuccessToaster/></Suspense><AuthenticatedRoutes/><Toaster richColors position="top-right"/></AdminSelectionProvider></AuthProvider>
  <LocaleSync clientRendered/>
 </ThemeProvider>
}
