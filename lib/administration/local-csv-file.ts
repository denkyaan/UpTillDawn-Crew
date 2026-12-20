import {withRequestDeadline} from '../request-deadline.ts'

export const unreadableLocalCsv={
 nl:'Het CSV-bestand kon niet gelezen worden. Selecteer het opnieuw.',
 fr:'Le fichier CSV n’a pas pu être lu. Sélectionnez-le à nouveau.',
 en:'The CSV file could not be read. Select it again.',
 de:'Die CSV-Datei konnte nicht gelesen werden. Wähle sie erneut aus.',
} as const

export function readLocalCsvFile(file:Pick<File,'text'>,signal:AbortSignal){
 return withRequestDeadline(6_000,()=>file.text(),signal)
}
