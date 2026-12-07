export const legacyEventRevenueLabel={
 nl:'Netto-inkomsten uit verkooptransacties (excl. eigen kassa)',
 fr:'Recettes nettes des transactions de vente (hors caisse intégrée)',
 en:'Net sales transactions (excludes the built-in register)',
 de:'Nettoerlös aus Verkäufen (ohne integrierte Kasse)',
} as const

export const eventRegisterCopy={
 nl:{title:'Eindsaldo eigen kassa',booked:'Geboekt contant',before:'Contante verkoop vóór afronding',issued:'Bonnen uitgegeven',redeemed:'Bonnen aangenomen',outstanding:'Bonnen in omloop',note:'Geboekt volgens de kassabonnen. Dit bedrag is niet fysiek geteld en staat los van de verkooptransacties hierboven.',inactive:'Voor dit evenement is geen eigen kassa actief en zijn er geen kassabonnen geboekt.',archived:'Het archief toont geen kassasaldo.',unknown:'Het geboekte kassasaldo kon niet worden bevestigd.',retry:'Kassasaldo opnieuw laden'},
 fr:{title:'Solde final de la caisse intégrée',booked:'Espèces enregistrées',before:'Ventes en espèces avant arrondi',issued:'Bons émis',redeemed:'Bons encaissés',outstanding:'Bons en circulation',note:'Montant tiré des reçus, non compté physiquement et distinct des transactions de vente ci-dessus.',inactive:'Aucune caisse intégrée active ni aucun reçu enregistré pour cet événement.',archived:'Le solde de caisse n’est pas affiché dans les archives.',unknown:'Le solde de caisse enregistré n’a pas pu être confirmé.',retry:'Recharger le solde de caisse'},
 en:{title:'Built-in register closing balance',booked:'Recorded cash',before:'Cash sales before rounding',issued:'Vouchers issued',redeemed:'Vouchers accepted',outstanding:'Vouchers in circulation',note:'Based on register receipts, not on a physical cash count. These figures are separate from the sales transactions above.',inactive:'This event has no active built-in register and no registered receipts.',archived:'The archive does not display the register balance.',unknown:'The recorded register balance could not be verified.',retry:'Reload register balance'},
 de:{title:'Endsaldo der integrierten Kasse',booked:'Gebuchtes Bargeld',before:'Barverkäufe vor Rundung',issued:'Ausgegebene Bons',redeemed:'Angenommene Bons',outstanding:'Bons im Umlauf',note:'Der Betrag stammt aus Kassenbelegen und wurde nicht physisch gezählt. Er ist von den obigen Verkaufstransaktionen getrennt.',inactive:'Für diese Veranstaltung gibt es weder eine aktive integrierte Kasse noch gebuchte Belege.',archived:'Im Archiv wird kein Kassensaldo angezeigt.',unknown:'Der gebuchte Kassensaldo konnte nicht bestätigt werden.',retry:'Kassensaldo neu laden'},
} as const

export const eventRegisterCorrectionCopy={
 nl:{pending:'Open kassacorrecties',zero:'Geen open kassacorrecties.',unknown:'Open kassacorrecties konden niet worden bevestigd.',review:'Bekijk kassacorrecties',hint:'Controleer dit vóór je de cijfers als definitief gebruikt. Een melding verandert de geboekte bedragen niet.'},
 fr:{pending:'Corrections de caisse en attente',zero:'Aucune correction de caisse en attente.',unknown:'Impossible de confirmer les corrections de caisse en attente.',review:'Voir les corrections de caisse',hint:'Vérifiez ce point avant de considérer les chiffres comme définitifs. Un signalement ne modifie pas les montants enregistrés.'},
 en:{pending:'Pending register corrections',zero:'No pending register corrections.',unknown:'Pending register corrections could not be confirmed.',review:'View register corrections',hint:'Check this before treating the figures as final. A report does not change recorded amounts.'},
 de:{pending:'Offene Kassenkorrekturen',zero:'Keine offenen Kassenkorrekturen.',unknown:'Offene Kassenkorrekturen konnten nicht bestätigt werden.',review:'Kassenkorrekturen ansehen',hint:'Prüfe dies, bevor du die Zahlen als endgültig behandelst. Eine Meldung ändert keine gebuchten Beträge.'},
} as const
