import {PORTALS} from "./portal-access.ts"
import {LANGUAGE_STORAGE_KEY,parseAcceptLanguage,parseUiLocale} from "./locale-preferences.ts"

const switchUnavailableCopy={
 nl:["Portaal tijdelijk niet bereikbaar","Je aanmelding is niet beëindigd. Probeer hetzelfde portaal opnieuw te openen.","Opnieuw proberen"],
 fr:["Portail temporairement indisponible","Votre session n’a pas été fermée. Réessayez d’ouvrir le même portail.","Réessayer"],
 en:["Portal temporarily unavailable","You have not been signed out. Try opening the same portal again.","Try again"],
 de:["Portal vorübergehend nicht verfügbar","Du wurdest nicht abgemeldet. Versuche, dasselbe Portal erneut zu öffnen.","Erneut versuchen"],
} as const
export function portalSwitchUnavailable(request:Request,portal:string):Response{
 if(request.signal.aborted||!PORTALS.some(known=>known===portal))
  return new Response(null,{status:307,headers:{Location:"/portals","Cache-Control":"private, no-store"}})
 const prefix=LANGUAGE_STORAGE_KEY+"="
 const stored=request.headers.get("cookie")?.split(";").map(item=>item.trim())
  .find(item=>item.startsWith(prefix))?.slice(prefix.length)
 let decoded=stored
 try{if(stored!==undefined)decoded=decodeURIComponent(stored)}catch{}
 const locale=parseUiLocale(decoded)??parseAcceptLanguage(request.headers.get("accept-language"))??"nl"
 const [title,message,retry]=switchUnavailableCopy[locale]
 // Only fixed translations and known portal names enter this document.
 return new Response(`<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>${title}</title><style>body{font:1rem/1.5 system-ui;margin:0}main{max-width:34rem;margin:10vh auto;padding:1.5rem}a{display:inline-block;padding:.65rem .9rem;border:1px solid;border-radius:.5rem}</style></head><body><main><h1>${title}</h1><p>${message}</p><a href="/portals/switch/${portal}">${retry}</a></main></body></html>`,{
  status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store",
   "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}
 })
}
