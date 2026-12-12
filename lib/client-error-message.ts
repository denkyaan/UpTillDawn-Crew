import { activeUiLocale, type SupportedUiLocale } from '@/lib/locale-preferences'
import { translateRuntimeUi } from '@/lib/ui-translation-runtime'

type ErrorLike={message?:unknown;code?:unknown;status?:unknown;statusText?:unknown}

const SAFE_MESSAGES={
  eventNotStarted:'Deze actie is pas beschikbaar vanaf de start van het evenement.',
  eventEnded:'Deze actie is niet meer beschikbaar omdat het evenement is afgelopen.',
  notPermitted:'Je hebt geen toegang tot deze actie.',
  signIn:'Aanmelden vereist.',
  noAccess:'Geen toegang.',
  sessionExpired:'Je sessie is verlopen. Meld je opnieuw aan.',
  offline:'Je bent momenteel offline. Controleer je internetverbinding en probeer opnieuw.',
  unavailable:'De server reageert momenteel niet. Probeer over enkele ogenblikken opnieuw.',
  generic:'Er ging iets mis. Probeer opnieuw. Blijft dit gebeuren, meld de fout via de app.',
  duplicate:'Deze actie is al uitgevoerd. Vernieuw de pagina om de actuele status te bekijken.',
  stale:'De gegevens zijn intussen gewijzigd. Vernieuw de pagina en probeer opnieuw.',
  invalid:'De ingevoerde gegevens zijn niet geldig. Controleer de gemarkeerde velden en probeer opnieuw.',
  inactive:'Deze actie kan nu niet worden uitgevoerd. Controleer of je evenement, werkplek of shift actief is.',
} as const

function rawMessage(error:unknown){
  if(error instanceof Error)return error.message
  if(error&&typeof error==='object'){
    const value=(error as ErrorLike).message
    if(typeof value==='string')return value
  }
  return typeof error==='string'?error:''
}

export function humanizeAppError(error:unknown,locale:SupportedUiLocale=activeUiLocale()):string{
  const raw=rawMessage(error).trim()
  let message:string=SAFE_MESSAGES.generic
  if(/^aanmelden vereist\.?$/i.test(raw))message=SAFE_MESSAGES.signIn
  else if(/^geen toegang\.?$/i.test(raw))message=SAFE_MESSAGES.noAccess
  else if(/pas beschikbaar vanaf de start van het evenement|event(?: is)? not (?:started|active)|before (?:the )?event start/i.test(raw))message=SAFE_MESSAGES.eventNotStarted
  else if(/evenement (?:is )?afgelopen|event (?:has )?ended|event closed/i.test(raw))message=SAFE_MESSAGES.eventEnded
  else if(/jwt|session|token.*expired|not authenticated|aanmelden vereist/i.test(raw))message=SAFE_MESSAGES.sessionExpired
  else if(/permission|forbidden|unauthorized|geen toegang|not allowed/i.test(raw))message=SAFE_MESSAGES.notPermitted
  else if(/already|duplicate|unique constraint|23505/i.test(raw))message=SAFE_MESSAGES.duplicate
  else if(/stale|conflict|changed since|version mismatch|409/i.test(raw))message=SAFE_MESSAGES.stale
  else if(/invalid input|validation|bad request|malformed|22023|22P02/i.test(raw))message=SAFE_MESSAGES.invalid
  else if(/shift|workplace|event.*active|active.*event/i.test(raw))message=SAFE_MESSAGES.inactive
  else if(/network|fetch failed|failed to fetch|offline|internet/i.test(raw))message=SAFE_MESSAGES.offline
  else if(/timeout|timed out|gateway|service unavailable|temporarily unavailable/i.test(raw))message=SAFE_MESSAGES.unavailable
  else if(raw&&!/(?:HTTP\s*\d{3}|PGRST\d+|P\d{4}|SQLSTATE|postgres|supabase|rest\/v1|rpc\/|\{["']?(?:code|message|details))/i.test(raw))message=raw
  return translateRuntimeUi(message,locale)
}

export function isTechnicalErrorText(value:string){
  return /(?:HTTP\s*\d{3}|PGRST\d+|SQLSTATE|rest\/v1|rpc\/|\{["']?(?:code|details|hint))/i.test(value)
}
