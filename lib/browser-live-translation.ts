import {withRequestDeadline} from './request-deadline.ts'
import {readStrictJson} from './strict-json-body.ts'

export type LiveTranslationLocale = 'nl' | 'fr' | 'en' | 'de'

type Detection = { detectedLanguage?: string; confidence?: number }
type Detector = { detect(text:string):Promise<Detection[]> }
type BrowserLanguageDetector = { create():Promise<Detector> }
type BrowserTranslatorInstance = { translate(text:string):Promise<string> }
type BrowserTranslator = {
  create(options:{sourceLanguage:string;targetLanguage:string}):Promise<BrowserTranslatorInstance>
}

function baseLanguage(value:string|undefined|null){
  return value?.trim().toLowerCase().split(/[-_]/)[0] || ''
}

async function browserTranslate(text:string,targetLanguage:LiveTranslationLocale,signal:AbortSignal){
  const browser=globalThis as unknown as {
    LanguageDetector?:BrowserLanguageDetector
    Translator?:BrowserTranslator
  }
  if(!browser.LanguageDetector||!browser.Translator)return null
  const detector=await browser.LanguageDetector.create()
  signal.throwIfAborted()
  const detections=await detector.detect(text)
  signal.throwIfAborted()
  const sourceLanguage=baseLanguage(detections[0]?.detectedLanguage)
  if(!sourceLanguage)return null
  if(sourceLanguage===targetLanguage)return text
  const translator=await browser.Translator.create({sourceLanguage,targetLanguage})
  signal.throwIfAborted()
  return translator.translate(text)
}

async function serverTranslate(text:string,targetLanguage:LiveTranslationLocale,signal?:AbortSignal){
  const limit=12_000
  return withRequestDeadline(limit,async requestSignal=>{
    const response=await fetch('/api/translate-chat',{
      method:'POST',credentials:'same-origin',redirect:'error',signal:requestSignal,
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({text,targetLanguage}),
    })
    if(requestSignal.aborted||!response.ok){
      void response.body?.cancel().catch(()=>{})
      requestSignal.throwIfAborted()
      return null
    }
    const data=await readStrictJson(response,64*1024,{signal:requestSignal,timeoutMs:limit}).catch(()=>{
      if(!response.body?.locked)void response.body?.cancel().catch(()=>{})
      return null
    })
    requestSignal.throwIfAborted()
    if(!data||typeof data!=='object'||Array.isArray(data)||'error' in data||'code' in data)return null
    return 'translated' in data&&typeof data.translated==='string'&&data.translated.trim()?data.translated:null
  },signal)
}

export async function liveTranslateText(text:string,targetLanguage:LiveTranslationLocale,signal?:AbortSignal){
  try{
    const translated=await withRequestDeadline(3000,localSignal=>browserTranslate(text,targetLanguage,localSignal),signal)
    if(translated&&!signal?.aborted)return translated
  }catch{
    // Fall back to the authenticated Workers AI endpoint.
  }

  if(signal?.aborted)throw new Error('LIVE_TRANSLATION_UNAVAILABLE')
  try{
    const translated=await serverTranslate(text,targetLanguage,signal)
    if(translated&&!signal?.aborted)return translated
  }catch{
    // The UI will show a localized unavailable message.
  }

  throw new Error('LIVE_TRANSLATION_UNAVAILABLE')
}
