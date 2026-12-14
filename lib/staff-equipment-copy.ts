import type {SupportedUiLocale} from './locale-preferences'

const indices={nl:0,fr:1,en:2,de:3} as const
const labels={
 created:['Aangemaakt','Créé','Created','Angelegt'],
 restocked:['Bijgevuld','Réapprovisionné','Restocked','Aufgefüllt'],
 issued:['Uitgegeven','Distribué','Issued','Ausgegeben'],
 returned:['Teruggebracht','Rendu','Returned','Zurückgegeben'],
 damaged:['Beschadigd','Endommagé','Damaged','Beschädigt'],
 missing:['Vermist','Manquant','Missing','Vermisst'],
 'restored-damaged':['Hersteld','Réparé','Repaired','Repariert'],
 'restored-missing':['Teruggevonden','Retrouvé','Found','Wiedergefunden'],
 sold:['Verkocht','Vendu','Sold','Verkauft'],
 'sale-refund':['Verkoop teruggeboekt','Vente remboursée','Sale refunded','Verkauf erstattet'],
 pending:['Wacht op controle','En attente de validation','Awaiting review','Wartet auf Prüfung'],
 approved:['Bevestigd','Confirmé','Confirmed','Bestätigt'],
 rejected:['Afgewezen','Refusé','Rejected','Abgelehnt'],
 cancelled:['Geannuleerd','Annulé','Cancelled','Storniert'],
} as const
const unknown=['Status niet beschikbaar','État indisponible','Status unavailable','Status nicht verfügbar'] as const

export function staffEquipmentLabel(locale:SupportedUiLocale,value:string){
 const key=Object.hasOwn(labels,value)?value as keyof typeof labels:null
 return (key?labels[key]:unknown)[indices[locale]]
}
