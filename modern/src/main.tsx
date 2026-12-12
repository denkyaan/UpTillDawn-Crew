import {StrictMode,Suspense,lazy,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Route,Routes,useNavigate} from 'react-router-dom'
import {trackRoutePreloadFailure} from './shared/route-load-recovery'
import {StartupRecovery} from './shared/startup-recovery'
window.addEventListener('vite:preloadError',trackRoutePreloadFailure)
// The outer bundles load before the routes' own error boundaries exist.
const recoverStartup=()=>({default:StartupRecovery})
const OriginalAuth=lazy(()=>import('./screens/original-auth').catch(recoverStartup))
const OriginalApplication=lazy(()=>import('./screens/original-application').catch(recoverStartup))
function NavigationBridge(){
 const navigate=useNavigate()
 useEffect(()=>{
  const go=(event:Event)=>{const path=(event as CustomEvent<string>).detail;if(typeof path==='string'&&path.startsWith('/')&&!path.startsWith('//')&&!path.includes('\\'))void navigate(path)}
  window.addEventListener('upt-source-navigate',go);return()=>window.removeEventListener('upt-source-navigate',go)
 },[navigate])
 return null
}
const html=document.documentElement
new MutationObserver(()=>{
 const language=html.lang.split('-')[0]
 const link=document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
 if(link&&['nl','fr','en','de'].includes(language))link.href='/manifest-'+language+'.webmanifest'
}).observe(html,{attributeFilter:['lang']})
const authPaths=['/login','/login/:portal','/signup','/forgot-password','/auth/reset-password','/verify-email','/pending-approval','/disabled','/unauthorized','/auth/recovery','/auth/confirm']
const authScreen=<OriginalAuth/>
function App(){
 return <BrowserRouter><NavigationBridge/><Suspense fallback={null}><Routes>
  {authPaths.map(path=><Route key={path} path={path} element={authScreen}/>)}
  <Route path="*" element={<OriginalApplication/>}/>
 </Routes></Suspense></BrowserRouter>
}
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)
if(import.meta.env.PROD&&'serviceWorker' in navigator)
 window.addEventListener('load',()=>{void navigator.serviceWorker.register('/sw.js').catch(()=>{})})
