// Display-only anonymous fixture routes. The two arbitrary link values are
// never submitted and no verification/reset token or real account is used.
export const publicEntryCases=Object.freeze([
 {id:'signup',path:'/signup'},
 {id:'forgot',path:'/forgot-password'},
 {id:'verify-message',path:'/verify-email?email=qa-public-fixture%40example.invalid'},
 {id:'confirm-missing',path:'/auth/confirm'},
 {id:'confirm-form',path:'/auth/confirm?token_hash=local-display-only&type=email'},
 {id:'recovery-missing',path:'/auth/recovery'},
 {id:'recovery-form',path:'/auth/recovery?token_hash=local-display-only&type=recovery'},
 {id:'reset-page',path:'/auth/reset-password'},
 {id:'disabled-info',path:'/disabled'},
 {id:'access-denial-info',path:'/unauthorized'},
 {id:'pending-anonymous',path:'/pending-approval',destination:'/login'},
 {id:'maker-anonymous',path:'/maker-mode',destination:'/login/admin'},
 {id:'god-login-alias',path:'/god-mode/login',destination:'/login/admin'},
 {id:'god-setup-alias',path:'/god-mode/setup',destination:'/login/admin'},
 {id:'qr-anonymous',path:'/qr',destination:'/login?next=/qr'},
 {id:'qr-link-anonymous',path:'/q/qa-public-fixture',destination:'/login?next=/q/qa-public-fixture'}
].map(e=>Object.freeze({...e,destination:e.destination??e.path})))
const evaluatedURL=(origin,path)=>new URL(path,origin)
export function samePublicEntryDestination(received,origin,path){
 const expected=evaluatedURL(origin,path)
 const actual=received instanceof URL?received:new URL(received)
 return actual.origin===expected.origin&&actual.pathname===expected.pathname&&actual.hash===expected.hash&&
  JSON.stringify([...actual.searchParams].sort())===JSON.stringify([...expected.searchParams].sort())
}
export function readyAnonymousEntry(){
 const headings=[...document.querySelectorAll('h1')].filter(el=>el.getBoundingClientRect().width>0&&el.getBoundingClientRect().height>0)
 return headings.length>0&&document.fonts.status==='loaded'&&!document.querySelector('[data-route-loading="true"],[data-app-error="true"]')
}
export function anonymousEntryFingerprint(){
 const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'}
 const clean=x=>(x||'').replace(/\s+/g,' ').trim()
 const list=(selector,fn)=>[...document.querySelectorAll(selector)].filter(visible).map(fn)
 const label=e=>clean(e.getAttribute('aria-label')||e.textContent)
 const control=e=>({tag:e.tagName,text:label(e),name:e.getAttribute('name'),type:e.getAttribute('type'),
  href:e.getAttribute('href'),required:e.getAttribute('required')!==null,disabled:e.disabled===true,
  autoComplete:e.getAttribute('autocomplete'),placeholder:e.getAttribute('placeholder')})
 const appearance=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);const round=n=>Math.round(n/2)*2
  return {x:round(r.x),y:round(r.y),width:round(r.width),height:round(r.height),color:s.color,font:s.fontSize}}
 return {language:document.documentElement.lang.split('-')[0],title:document.title,
  headings:list('h1,h2',label),actions:list('a[href],button,input:not([type=hidden]),select',control),
  appearance:list('h1,h2,input:not([type=hidden])',appearance),
  horizontalOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth>4}
}
