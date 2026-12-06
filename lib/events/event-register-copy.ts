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
