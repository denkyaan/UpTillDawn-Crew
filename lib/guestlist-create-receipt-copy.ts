export const GUESTLIST_CREATE_UNCONFIRMED={
 nl:'Gast toevoegen niet bevestigd. Controleer eerst de gastenlijst voordat je opnieuw toevoegt.',
 en:'Adding the guest could not be confirmed. Check the guest list before adding them again.',
 fr:'L’ajout de l’invité n’est pas confirmé. Vérifiez la liste des invités avant de réessayer.',
 de:'Das Hinzufügen wurde nicht bestätigt. Prüfe zuerst die Gästeliste, bevor du den Gast erneut hinzufügst.',
} as const

export const GUESTLIST_CHANGE_UNCONFIRMED={
 nl:'Wijziging niet bevestigd. Controleer eerst de gastenlijst voordat je opnieuw probeert.',
 en:'The change could not be confirmed. Check the guest list before trying again.',
 fr:'La modification n’est pas confirmée. Vérifiez la liste des invités avant de réessayer.',
 de:'Die Änderung wurde nicht bestätigt. Prüfe zuerst die Gästeliste, bevor du es erneut versuchst.',
} as const

// Allow the database to report first, then bound a missing action response.
export const GUESTLIST_CREATE_DATABASE_MS=8_000
export const GUESTLIST_CREATE_TRANSPORT_MS=12_000
export const GUESTLIST_CREATE_FORM_MS=14_000
