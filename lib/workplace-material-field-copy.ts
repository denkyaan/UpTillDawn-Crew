import type {SupportedUiLocale} from './locale-preferences'

const nl={
 name:['Materiaalnaam','Gebruik een korte, herkenbare naam.'],
 category:['Categorie (optioneel)','Groepeer materialen die bij elkaar horen.'],
 kind:['Materiaaltype','Kies herbruikbaar materiaal of een verbruiksartikel.'],
 quantity:['Aantal','Vul het aantal stuks in.'],
 condition:['Afwijking','Duid aan of het materiaal ontbreekt of kapot is.'],
 assetCode:['Assetcode (optioneel)','Gebruik de interne code op het materiaal.'],
 barcode:['Barcode (optioneel)','Neem de code over van het etiket.'],
 serial:['Serienummer (optioneel)','Gebruik het serienummer van de fabrikant.'],
 note:['Notitie (optioneel)','Voeg uitleg toe over deze wijziging.'],
 recovery:['Vindplaats (optioneel)','Noteer waar het materiaal is teruggevonden.'],
} as const

export const materialFieldCopy={
 nl,
 en:{
  name:['Material name','Use a short, recognisable name.'],
  category:['Category (optional)','Group materials that belong together.'],
  kind:['Material type','Choose reusable equipment or a consumable.'],
  quantity:['Quantity','Enter the number of items.'],
  condition:['Issue','Choose whether the equipment is missing or damaged.'],
  assetCode:['Asset code (optional)','Use the internal code on the equipment.'],
  barcode:['Barcode (optional)','Copy the code from the label.'],
  serial:['Serial number (optional)','Use the manufacturer’s serial number.'],
  note:['Note (optional)','Add context about this change.'],
  recovery:['Location found (optional)','Note where the equipment was found.'],
 },
 fr:{
  name:['Nom du matériel','Choisissez un nom court et facile à reconnaître.'],
  category:['Catégorie (facultative)','Regroupez le matériel du même type.'],
  kind:['Type de matériel','Choisissez du matériel réutilisable ou un consommable.'],
  quantity:['Quantité','Indiquez le nombre de pièces.'],
  condition:['Anomalie','Indiquez si le matériel est manquant ou endommagé.'],
  assetCode:['Code d’inventaire (facultatif)','Utilisez le code interne inscrit sur le matériel.'],
  barcode:['Code-barres (facultatif)','Recopiez le code figurant sur l’étiquette.'],
  serial:['Numéro de série (facultatif)','Utilisez le numéro de série du fabricant.'],
  note:['Note (facultative)','Ajoutez des précisions sur cette modification.'],
  recovery:['Lieu où le matériel a été retrouvé (facultatif)','Indiquez où vous avez retrouvé le matériel.'],
 },
 de:{
  name:['Materialname','Verwende einen kurzen, eindeutigen Namen.'],
  category:['Kategorie (optional)','Gruppiere zusammengehöriges Material.'],
  kind:['Materialart','Wähle wiederverwendbares Material oder Verbrauchsmaterial.'],
  quantity:['Menge','Gib die Stückzahl an.'],
  condition:['Abweichung','Gib an, ob Material fehlt oder beschädigt ist.'],
  assetCode:['Inventarnummer (optional)','Verwende den internen Code auf dem Material.'],
  barcode:['Barcode (optional)','Übernimm den Code vom Etikett.'],
  serial:['Seriennummer (optional)','Verwende die Seriennummer des Herstellers.'],
  note:['Notiz (optional)','Ergänze eine Erklärung zu dieser Änderung.'],
  recovery:['Fundort (optional)','Notiere, wo das Material gefunden wurde.'],
 },
} satisfies Record<SupportedUiLocale,Record<keyof typeof nl,readonly [string,string]>>
