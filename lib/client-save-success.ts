import {toast} from 'sonner'
import {activeUiLocale} from './locale-preferences.ts'

const saved={
  nl:'Succesvol opgeslagen.',
  fr:'Enregistré avec succès.',
  en:'Saved successfully.',
  de:'Erfolgreich gespeichert.',
} as const

export function showSaveSuccess(){
  toast.success(saved[activeUiLocale()])
}
