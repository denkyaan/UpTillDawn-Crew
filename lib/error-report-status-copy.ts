export const errorReportStatusCopy = {
  "nl": {
    "sending": "MELDEN…",
    "loading": "OPVOLGING LADEN…",
    "again": "OPNIEUW MELDEN",
    "recheck": "OPVOLGING OPNIEUW CONTROLEREN",
    "send": "FOUT MELDEN",
    "submitting": "Fout wordt gemeld…",
    "unavailable": "Je fout is opgeslagen. De opvolging is nog niet beschikbaar.",
    "failed": "Foutrapport kon niet worden verzonden.",
    "confirmed": "Fout gemeld. Je kunt de opvolging hier bekijken.",
    "noConfirmation": "Geen bevestiging van het foutrapport. Je kunt opnieuw proberen.",
    "unresolved": "Het is nog niet opgelost: een oplossing is nog niet bevestigd.",
    "resolved": "Dit foutrapport is afgehandeld.",
    "dismissed": "Dit foutrapport is gesloten zonder bevestigde oplossing.",
    "manual": "Voor dit rapport is nog een handmatige controle nodig.",
    "reload": "PAGINA HANDMATIG HERLADEN"
  },
  "en": {
    "sending": "REPORTING…",
    "loading": "CHECKING STATUS…",
    "again": "REPORT AGAIN",
    "recheck": "CHECK STATUS AGAIN",
    "send": "REPORT ERROR",
    "submitting": "Sending error report…",
    "unavailable": "Your report was saved. Its status is not available yet.",
    "failed": "The error report could not be sent.",
    "confirmed": "Error reported. You can check its status here.",
    "noConfirmation": "The report was not confirmed. You can try again.",
    "unresolved": "A fix has not been confirmed yet.",
    "resolved": "This error report has been resolved.",
    "dismissed": "This report was closed without a confirmed fix.",
    "manual": "This report still needs a manual review.",
    "reload": "RELOAD PAGE MANUALLY"
  },
  "fr": {
    "sending": "ENVOI…",
    "loading": "VÉRIFICATION DU STATUT…",
    "again": "SIGNALER À NOUVEAU",
    "recheck": "VÉRIFIER À NOUVEAU LE STATUT",
    "send": "SIGNALER UNE ERREUR",
    "submitting": "Envoi du signalement…",
    "unavailable": "Votre signalement a été enregistré. Son statut n’est pas encore disponible.",
    "failed": "Le signalement n’a pas pu être envoyé.",
    "confirmed": "Erreur signalée. Vous pouvez suivre son statut ici.",
    "noConfirmation": "L’envoi n’a pas été confirmé. Vous pouvez réessayer.",
    "unresolved": "Aucune correction n’a encore été confirmée.",
    "resolved": "Ce signalement a été résolu.",
    "dismissed": "Ce signalement a été clôturé sans correction confirmée.",
    "manual": "Ce signalement doit encore être vérifié manuellement.",
    "reload": "RECHARGER LA PAGE MANUELLEMENT"
  },
  "de": {
    "sending": "WIRD GEMELDET…",
    "loading": "STATUS WIRD GEPRÜFT…",
    "again": "ERNEUT MELDEN",
    "recheck": "STATUS ERNEUT PRÜFEN",
    "send": "FEHLER MELDEN",
    "submitting": "Fehlerbericht wird gesendet…",
    "unavailable": "Dein Bericht wurde gespeichert. Der Status ist noch nicht verfügbar.",
    "failed": "Der Fehlerbericht konnte nicht gesendet werden.",
    "confirmed": "Fehler gemeldet. Du kannst den Status hier verfolgen.",
    "noConfirmation": "Der Bericht wurde nicht bestätigt. Du kannst es erneut versuchen.",
    "unresolved": "Eine Korrektur wurde noch nicht bestätigt.",
    "resolved": "Dieser Fehlerbericht wurde als behoben abgeschlossen.",
    "dismissed": "Der Bericht wurde ohne bestätigte Korrektur geschlossen.",
    "manual": "Dieser Bericht muss noch manuell geprüft werden.",
    "reload": "SEITE MANUELL NEU LADEN"
  }
} as const

export const errorReportDialogCopy={
    nl:{label:'Fout melden',description:'De AI helpt het rapport te beoordelen. Een diagnose betekent niet dat de fout is opgelost.',close:'Foutrapport sluiten',detected:'Gedetecteerde fout'},
    en:{label:'Report error',description:'AI helps assess the report. A diagnosis does not mean the error is fixed.',close:'Close error report',detected:'Detected error'},
    fr:{label:'Signaler une erreur',description:'L’IA aide à évaluer le signalement. Un diagnostic ne signifie pas que l’erreur est corrigée.',close:'Fermer le signalement',detected:'Erreur détectée'},
    de:{label:'Fehler melden',description:'Die KI hilft bei der Auswertung. Eine Diagnose bedeutet nicht, dass der Fehler behoben wurde.',close:'Fehlerbericht schließen',detected:'Erkannter Fehler'},
  } as const

export const errorReportMessage = {
  unavailable:'unavailable',
  submitting:'submitting',
  failed:'failed',
  confirmed:'confirmed',
  noConfirmation:'noConfirmation',
  resolved:'resolved',
  dismissed:'dismissed',
  unresolved:'unresolved',
} as const
