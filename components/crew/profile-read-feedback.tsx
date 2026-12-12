const copy={
 nl:{profile:'Profiel kon niet worden geladen.',workplace:'Je werkplekvoorkeur of de lijst met werkplekken kon niet worden geladen. Probeer opnieuw vóór je je profiel wijzigt.',retry:'Opnieuw proberen'},
 fr:{profile:'Impossible de charger le profil.',workplace:'Impossible de charger votre poste préféré ou la liste des postes. Réessayez avant de modifier votre profil.',retry:'Réessayer'},
 en:{profile:'Unable to load profile.',workplace:'Could not load your preferred workplace or the workplace list. Try again before editing your profile.',retry:'Try again'},
 de:{profile:'Profil konnte nicht geladen werden.',workplace:'Dein bevorzugter Arbeitsplatz oder die Arbeitsplatzliste konnte nicht geladen werden. Versuche es erneut, bevor du dein Profil änderst.',retry:'Erneut versuchen'},
} as const

export function ProfileReadFeedback({locale,reason}:{locale:keyof typeof copy;reason:'profile'|'workplace'}){
 const t=copy[locale]
 return <div data-profile-read-feedback={reason} data-no-translate className="space-y-2 rounded-xl border p-4">
  <p role="alert">{t[reason]}</p>
  <a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{t.retry}</a>
 </div>
}
