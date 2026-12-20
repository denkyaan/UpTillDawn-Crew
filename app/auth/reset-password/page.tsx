"use client"

import { useState,useTransition } from "react"
import Link from "next/link"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { AlertCircle,CheckCircle2,Eye,EyeOff,Loader2 } from "lucide-react"
import { updatePassword } from "@/lib/actions/auth"
import { initialUiLocale } from "@/lib/locale-preferences"
import { PASSWORD_MIN_LENGTH, passwordPolicyMessage } from "@/lib/password-policy"
import { Card,CardContent,CardHeader } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const sessionNotice={
  nl:["Je wachtwoord is gewijzigd. Afmelden op andere apparaten kon niet worden bevestigd.","Je wachtwoord is gewijzigd. Afmelden op dit apparaat kon niet worden bevestigd. Meld je handmatig af."],
  fr:["Votre mot de passe a été modifié. La déconnexion sur les autres appareils n’a pas pu être confirmée.","Votre mot de passe a été modifié. La déconnexion sur cet appareil n’a pas pu être confirmée. Déconnectez-vous manuellement."],
  en:["Your password was changed. Sign-out on other devices could not be confirmed.","Your password was changed. Sign-out on this device could not be confirmed. Sign out manually."],
  de:["Dein Passwort wurde geändert. Die Abmeldung auf anderen Geräten konnte nicht bestätigt werden.","Dein Passwort wurde geändert. Die Abmeldung auf diesem Gerät konnte nicht bestätigt werden. Melde dich manuell ab."],
} as const

const unconfirmedCopy={
  nl:"De wijziging kon niet worden bevestigd. Probeer eerst in te loggen met je nieuwe wachtwoord. Lukt dat niet, vraag dan een nieuwe herstel-link aan.",
  fr:"La modification n’a pas pu être confirmée. Essaie d’abord de te connecter avec ton nouveau mot de passe. Si cela ne fonctionne pas, demande un nouveau lien de réinitialisation.",
  en:"The change could not be confirmed. First try signing in with your new password. If that fails, request a new reset link.",
  de:"Die Änderung konnte nicht bestätigt werden. Melde dich zuerst mit deinem neuen Passwort an. Falls das nicht klappt, fordere einen neuen Link zum Zurücksetzen an.",
} as const

export default function ResetPasswordPage(){
  const router=useRouter()
  const [show,setShow]=useState(false)
  const [error,setError]=useState<string|null>(null)
  const [unconfirmed,setUnconfirmed]=useState(false)
  const [success,setSuccess]=useState<string|null>(null)
  const [pending,startTransition]=useTransition()

  function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(pending||success||unconfirmed)return
    setError(null);setSuccess(null)
    const formData=new FormData(event.currentTarget)
    const password=String(formData.get("password")||"")
    const confirm=String(formData.get("confirm_password")||"")
    const passwordError=passwordPolicyMessage(password)
    if(passwordError){setError(passwordError);return}
    if(password!==confirm){setError("Wachtwoorden komen niet overeen.");return}
    startTransition(async()=>{
      const result:{code?:string;error?:string;success?:boolean;sessionWarning?:"other_devices"|"this_device";message?:string}|null=await updatePassword(formData).catch(()=>null)
      if(!result||result.code==="password_update_unconfirmed"||result.code==="auth_temporarily_unavailable"){
        setUnconfirmed(true)
        setError(unconfirmedCopy[initialUiLocale()])
        return
      }
      if(result?.error){setError(result.error);return}
      if(result?.success){
        if(result.sessionWarning){
          setSuccess(sessionNotice[initialUiLocale()][result.sessionWarning==="this_device"?1:0])
          return
        }
        setSuccess(result.message||"Wachtwoord is bijgewerkt.")
        window.setTimeout(()=>router.push("/login"),900)
      }
    })
  }

  return <Card className="w-full max-w-md rounded-2xl border-border shadow-lg">
    <CardHeader className="items-center space-y-4 pb-2">
      <Image src="/up-till-dawn-mark.webp" alt="UP TILL DAWN" width={48} height={48} className="h-12 w-12 rounded-xl object-cover"/>
      <div className="text-center"><h1 className="text-xl font-bold">Nieuw wachtwoord</h1><p className="text-sm text-muted-foreground">Gebruik minstens {PASSWORD_MIN_LENGTH} tekens met kleine letter, hoofdletter, cijfer en symbool.</p></div>
    </CardHeader>
    <CardContent className="space-y-4">
      {error&&<div role="alert" className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"><AlertCircle className="h-5 w-5 shrink-0"/>{error}</div>}
      {success&&<div role="status" className="flex gap-2 rounded-xl border border-green-500/30 bg-green-500/5 p-3 text-sm text-green-600"><CheckCircle2 className="h-5 w-5 shrink-0"/>{success}</div>}
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="password">Nieuw wachtwoord</Label>
          <div className="relative">
            <Input id="password" name="password" type={show?"text":"password"} minLength={PASSWORD_MIN_LENGTH} required autoComplete="new-password" className="h-11 rounded-xl pr-10"/>
            <button type="button" aria-label={show?"Verberg wachtwoord":"Toon wachtwoord"} onClick={()=>setShow(v=>!v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              {show?<EyeOff className="h-4 w-4"/>:<Eye className="h-4 w-4"/>}
            </button>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="confirm_password">Bevestig wachtwoord</Label>
          <Input id="confirm_password" name="confirm_password" type="password" minLength={PASSWORD_MIN_LENGTH} required autoComplete="new-password" className="h-11 rounded-xl"/>
        </div>
        <Button type="submit" disabled={pending||Boolean(success)||unconfirmed} className="h-11 w-full rounded-xl">
          {pending&&<Loader2 className="mr-2 h-4 w-4 animate-spin"/>}Wachtwoord opslaan
        </Button>
      </form>
      <Link href="/login" className="block text-center text-sm text-muted-foreground hover:underline">Terug naar inloggen</Link>
    </CardContent>
  </Card>
}
