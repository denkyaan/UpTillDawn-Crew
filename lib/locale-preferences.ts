export const SUPPORTED_UI_LOCALES = ['nl','fr','en','de'] as const
export type SupportedUiLocale = typeof SUPPORTED_UI_LOCALES[number]
export type LocaleSource = 'device'|'manual'

const supported = new Set<string>(SUPPORTED_UI_LOCALES)
export const LANGUAGE_STORAGE_KEY='uptilldawn-language'
export const LANGUAGE_SOURCE_KEY='uptilldawn-language-source'
export const LANGUAGE_CHANGE_EVENT='uptilldawn-language-change'
export const LANGUAGE_APPLIED_EVENT='uptilldawn-language-applied'

export function parseUiLocale(value:string|null|undefined):SupportedUiLocale|null{
  const locale=value?.trim().toLowerCase().split(/[-_]/)[0]
  return locale&&supported.has(locale)?locale as SupportedUiLocale:null
}

export function parseAcceptLanguage(value:string|null|undefined):SupportedUiLocale|null{
  if(!value)return null
  let best:SupportedUiLocale|null=null, weight=0
  for(const part of value.split(',')){
    const [range,quality]=part.split(';')
    const locale=parseUiLocale(range)
    if(!locale)continue
    const q=quality===undefined?1:Number(/^\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)\s*$/i.exec(quality)?.[1])
    // q=0 is an explicit refusal. Keep header order for equal preferences.
    if(q>weight){weight=q;best=locale}
  }
  return best
}

export function deviceUiLocale():SupportedUiLocale{
  if(typeof navigator==='undefined')return 'nl'
  const primary=parseUiLocale(navigator.language)
  if(primary)return primary
  for(const candidate of navigator.languages||[]){
    const locale=parseUiLocale(candidate)
    if(locale)return locale
  }
  return 'nl'
}

function readPreference(key:string){
  try{return window.localStorage.getItem(key)}catch{}
}

export function storedUiLocale():SupportedUiLocale|null{
  return parseUiLocale(readPreference(LANGUAGE_STORAGE_KEY))
}

export function storedUiLocaleSource():LocaleSource|null{
  const source=readPreference(LANGUAGE_SOURCE_KEY)
  return source==='manual'||source==='device'?source:null
}

export function initialUiLocale():SupportedUiLocale{
  if(typeof window==='undefined')return 'nl'
  // Every fresh app start follows the device/browser language. A manual
  // selection still applies immediately for the active session, but it does
  // not pin future app starts to an outdated device language.
  return deviceUiLocale()
}

export function initialUiLocaleSource():LocaleSource{
  return 'device'
}

export function persistUiLocale(locale:SupportedUiLocale,source:LocaleSource){
  const suffix='; path=/; max-age=31536000; samesite=lax'
  try{
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY,locale)
    window.localStorage.setItem(LANGUAGE_SOURCE_KEY,source)
  }catch{}
  try{
    document.cookie=LANGUAGE_STORAGE_KEY+'='+locale+suffix
    document.cookie=LANGUAGE_SOURCE_KEY+'='+source+suffix
  }catch{}
}

export function requestUiLocale(locale:SupportedUiLocale){
  persistUiLocale(locale,'manual')
  globalThis.window?.dispatchEvent(new CustomEvent(LANGUAGE_CHANGE_EVENT,{detail:locale}))
}

export function activeUiLocale():SupportedUiLocale{
  if(typeof document!=='undefined'){
    const html=parseUiLocale(document.documentElement.lang)
    if(html)return html
  }
  const stored=storedUiLocale()
  if(stored)return stored
  return deviceUiLocale()
}
