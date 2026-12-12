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

// These messages are used only when handling an action error. Keep them out
// of the shared shell's static UI translation catalog.
const ERROR_COPY:Record<string,Record<Exclude<SupportedUiLocale,'nl'>,string>>={
  "Deze actie is pas beschikbaar vanaf de start van het evenement.":{fr:"Cette action sera disponible au début de l’événement.",en:"This action is available when the event starts.",de:"Diese Aktion ist ab Veranstaltungsbeginn verfügbar."},
  "Deze actie is niet meer beschikbaar omdat het evenement is afgelopen.":{fr:"Cette action n’est plus disponible, car l’événement est terminé.",en:"This action is no longer available because the event has ended.",de:"Diese Aktion ist nicht mehr verfügbar, da die Veranstaltung beendet ist."},
  "Je hebt geen toegang tot deze actie.":{fr:"Tu n’as pas accès à cette action.",en:"You don’t have permission to perform this action.",de:"Du hast keine Berechtigung für diese Aktion."},
  "Je sessie is verlopen. Meld je opnieuw aan.":{fr:"Ta session a expiré. Reconnecte-toi.",en:"Your session has expired. Sign in again.",de:"Deine Sitzung ist abgelaufen. Melde dich erneut an."},
  "Je bent momenteel offline. Controleer je internetverbinding en probeer opnieuw.":{fr:"Tu es hors ligne. Vérifie ta connexion Internet et réessaie.",en:"You are offline. Check your internet connection and try again.",de:"Du bist offline. Prüfe deine Internetverbindung und versuche es erneut."},
  "De server reageert momenteel niet. Probeer over enkele ogenblikken opnieuw.":{fr:"Le serveur ne répond pas. Réessaie dans quelques instants.",en:"The server is not responding. Try again in a moment.",de:"Der Server antwortet nicht. Versuche es gleich noch einmal."},
  "Er ging iets mis. Probeer opnieuw. Blijft dit gebeuren, meld de fout via de app.":{fr:"Une erreur est survenue. Réessaie. Si le problème persiste, signale-le dans l’application.",en:"Something went wrong. Try again. If it keeps happening, report the issue in the app.",de:"Etwas ist schiefgelaufen. Versuche es erneut. Melde den Fehler in der App, wenn er weiterhin auftritt."},
  "Deze actie is al uitgevoerd. Vernieuw de pagina om de actuele status te bekijken.":{fr:"Cette action a déjà été effectuée. Actualise la page pour voir le statut actuel.",en:"This action has already been completed. Refresh the page to see the current status.",de:"Diese Aktion wurde bereits ausgeführt. Lade die Seite neu, um den aktuellen Status zu sehen."},
  "De gegevens zijn intussen gewijzigd. Vernieuw de pagina en probeer opnieuw.":{fr:"Les données ont changé. Actualise la page et réessaie.",en:"The data has changed. Refresh the page and try again.",de:"Die Daten wurden geändert. Lade die Seite neu und versuche es erneut."},
  "De ingevoerde gegevens zijn niet geldig. Controleer de gemarkeerde velden en probeer opnieuw.":{fr:"Les données saisies sont invalides. Vérifie les champs signalés et réessaie.",en:"The entered data is invalid. Check the highlighted fields and try again.",de:"Die eingegebenen Daten sind ungültig. Prüfe die markierten Felder und versuche es erneut."},
  "Deze actie kan nu niet worden uitgevoerd. Controleer of je evenement, werkplek of shift actief is.":{fr:"Cette action est indisponible pour le moment. Vérifie que ton événement, ton poste ou ton service est actif.",en:"This action isn’t available right now. Check whether your event, workplace or shift is active.",de:"Diese Aktion ist gerade nicht verfügbar. Prüfe, ob deine Veranstaltung, dein Arbeitsplatz oder deine Schicht aktiv ist."},
  "Ongeldig CSV- of tekstbestand. Controleer de aanhalingstekens.":{fr:"Fichier CSV ou texte invalide. Vérifiez les guillemets.",en:"Invalid CSV or text file. Check the quotation marks.",de:"Ungültige CSV- oder Textdatei. Prüfen Sie die Anführungszeichen."},
  "Het importbestand bevat te veel kolommen.":{fr:"Le fichier d’import contient trop de colonnes.",en:"The import file has too many columns.",de:"Die Importdatei enthält zu viele Spalten."},
}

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
  return (locale==='nl'?undefined:ERROR_COPY[message]?.[locale])??translateRuntimeUi(message,locale)
}

export function isTechnicalErrorText(value:string){
  return /(?:HTTP\s*\d{3}|PGRST\d+|SQLSTATE|rest\/v1|rpc\/|\{["']?(?:code|details|hint))/i.test(value)
}
