# Automatisering over heel UpTillDawn Crew

Scope: bestaande Main, alle rollen. De QR- en werkplekfix is een deelverbetering,
niet het einde van deze opdracht. Code of een migratie in de repository is geen
bewijs dat een actie op de huidige Main volgens planning loopt.

| Werkstroom | Al aanwezig in broncode | Volgende concrete verbetering en grens |
|---|---|---|
| Registratie, rollen en twee rollen per account | Verificatie, wachtrij voor goedkeuring, reminders | Alleen geverifieerde en nog open aanvragen signaleren; geen automatische goedkeuring of rolwijziging. |
| Admin: beschikbaarheid, planning en eventafsluiting | Bezettingscontrole, bestaande wachtrij/vervanging, planningsvoorstellen, readiness en signaal wanneer afsluiten mogelijk is | Versterk de bestaande voorstellen: geen geblokkeerde kandidaten, respecteer wachtrij en voorkeur binnen de geldende prioriteit. Geen nieuwe automatische toewijzingsroute. |
| Verantwoordelijke, briefings, incidenten en inventaris | Afgebakende taak-/incidentopvolging, checklist en overdracht | Koppel open uitzonderingen aan de bestaande werkplekoverdracht met een eigenaar; geen zelf afgevinkte checklist of automatisch opgelost incident. |
| Personeel, QR, chauffeur, pauzes en uren | Afgebakende QR-acties, shiftherinneringen, pauze/no-show, ritreminders | Bied een ontbrekende registratie als uitzondering aan met de bekende tijdstempels. Geen locatie, gewerkte tijd of correctie verzinnen. |
| Uren naar Administratie | Ingediende/afgekeurde/goedgekeurde staten, intakebericht en export van goedgekeurde uren | Maak ontbrekende, geblokkeerde en exportklare uren zichtbaar per event in de bestaande werkvoorraad. Goedkeuren, vergrendelen en betalen blijven afzonderlijke acties. |
| Promotie, chat en bewijs | Meldingen bij toewijzing/wijziging; geverifieerd bewijs kan taak afronden; vertaling en leesstatus | Licht alleen werkelijk open opvolging uit. Geen social post publiceren, geen bewijs afleiden zonder review, geen dubbele herinnering. |
| Administratie: boekhouding, documenten, contracten, voorraad en deadlines | Deadlines, document-/reconciliatiehulpmiddelen en werkvoorraad | Zet herkenning en matching om in controleerbare voorstellen. Geen factuur versturen, betaalopdracht uitvoeren, contract tekenen of definitief boeken. |
| Scan, ticketing, merch, bar, tokens en bank | Interne QR-routes en reconciliatie; aparte providerconfiguratie | Automatiseer lokale validatie, herhaalscans en uitzonderingen. Geen echte leverancier, betaling of RFID-actie testen of aansturen zonder aparte opdracht. |
| Maker/God Mode, meldingen, offline en betrouwbaarheid | Diagnostiek, audit, herstelvoorstellen, offline wachtrij en aparte jobs | Iedere geautomatiseerde stroom moet aantoonbaar draaien; een defecte controle mag andere controles niet stilleggen. Geen autonome productie-uitrol of destructief herstel. |

## Basismeting

- Per stroom: trigger, rol/rechten, verwachte automatische uitkomst en wat bewust
  handmatig blijft. Stel ook vast wat gebeurt als er niets te doen valt.
- Bij fout of herhaling: geen dubbele taak of melding; een relevante en
  privacyveilige waarschuwing; herstel zonder eerdere successen terug te draaien.
- Bewijs apart vastleggen: broncode, synthetische test, daadwerkelijk uitgevoerd
  op Main. Externe koppelingen en fysieke apparaten staan apart.
- Geen extra tabs of register van bestaande meldingen maken. Gebruik de bestaande
  werklijsten en de bestaande automatiseringsweergave.

## Eerste app-brede wijziging in voorbereiding

Isoleer fouten in de centrale klus die shifts, pauzes, operationele signalen,
incidenten, kwaliteits- en datawaarschuwingen, en admin-opvolging uitvoert.
Werk per geslaagde stroom de controletijd bij in plaats van bij elke ingeschakelde
regel. De aparte jobs voor personeel, verantwoordelijkheden, administratie en
andere functies blijven bestaan en mogen niet als geslaagd gelden omdat een
andere job draaide. Geen wijzigingen aan rollen, levertijden, externe
integraties, definitieve goedkeuringen, of de productiedatabase.

Dezelfde bundel corrigeert de bestaande planningsvoorstellen: geblokkeerde
accounts vallen af, al toegelaten leden worden eerst beoordeeld, en nieuwe
deelnemers worden niet vóór oudere wachtenden voorgesteld. De voorkeur telt
binnen de toegelaten groep. De bestaande automatische urenmelding opent nu
direct de ingediende uren voor het juiste event, met de bestaande toegangsgrens.
Geen betaal-, goedkeur- of toewijzingsactie wordt toegevoegd.

Main-controle van alleen schema-informatie: de leesrechten voor Administratie
waren aanwezig, maar de intakefunctie én trigger ontbraken. De migratie sluit
die kloof door de juiste trigger alleen toe te voegen als deze ontbreekt.
Een afwijkende bestaande trigger wordt niet overschreven. De test start
zonder trigger, voert dezelfde migratie tweemaal uit en bewijst één melding
voor de bevoegde ontvanger na indiening, zonder goedkeuring uit te voeren.


## Testmoment en opruiming

Tijdens de aanpassingen blijft deze PR een concept. Alleen de bestaande
snelle CI draait: bronnen, lint, typen, unit- en contracttests, één lokale
build en de kleine geïsoleerde PostgreSQL-fixtures. De uitgebreide job start
pas bij **Ready for review** op dezelfde PR, na geslaagde snelle CI, en gebruikt
de wegwerpdatabase en synthetische accounts. Hij publiceert niets en gebruikt
geen echte provider. Pas bij een groene eindtest voor de ongewijzigde kandidaat
is er sprake van gereedheid voor Main-uitrol. Productie staat los van deze PR.

Opgeruimd: de tweede uitvoering van de shellsyntax-test in de lange job.
Dezelfde test draait al in de verplichte snelle job waarop de lange job wacht.
De unit- en SQL-tests die via patronen worden ingeladen, handmatige
diagnostiek, en unieke controles voor rollen, QR en offline blijven behouden.

De bestaande herinneringsstroom wacht op e-mailbevestiging vóór het
Admin-verzoek, en onthoudt geen afleverpogingen naar geblokkeerde of
niet-goedgekeurde ontvangers. Een voltooid taaklid of iemand die zijn shift
afwees krijgt geen nieuw open-taaksignaal. Herhaling blijft veilig; deze
aanpassing bevestigt geen accounts en sluit geen taken of incidenten.

Verantwoordelijke meldingen controleren opnieuw of iemand de toegewezen
werkplek nog mag beheren en negeren gearchiveerde events. Promotietaken blijven
in Promotie: de gewone personeelsplanner verstuurt daarvoor geen dubbel
bericht. Deadlineberichten voor logistiek, vergunningen en taken openen het
juiste dossier in de bestaande werkvoorraad, ook als het dossier verderop in
de lijst staat. Geen goedkeuring, acceptatie of betaling wordt geautomatiseerd.


De vier oude losse contracttests vielen buiten de automatische
`*.test.mjs`-selectie. De zeven unieke controles uit die bestanden zijn
samengevoegd in `tests/administration-contract-workflow.test.mjs`, zodat ze
voortaan ook in snelle CI draaien. De oude bestanden zijn verwijderd.

## Opruiming van afgeronde overstapjobs

CI Main verwijdert de eenmalige publicatie en het verwijdercommando voor de
voormalige tijdelijke Main. Deploy Main verwijdert de historische recoveryjob
voor één specifieke testpoging. Verouderde markers blijven onschadelijk en
starten geen release. De normale publicatie naar bestaande Main, de vorige
Worker-versie voor rollback en de ingebouwde publieke smokecheck blijven
intact. Dit verandert geen app-data en start geen productieworkflow.

De bestaande lokale OCR kan na herkenning een factuur voorstellen op basis
van een expliciet factuurnummer. Er wordt alleen gezocht in de bestaande,
geautoriseerde lijst op het scherm. Bij meerdere nummers of meerdere
overeenkomsten kiest de gebruiker zelf. De koppeling is een navigatielink:
ze activeert geen upload, boeking, ondertekening of wijziging.

De bestaande operationele werkvoorraad toont bij een verouderd start- of
stopsignaal meteen of er al een exacte, zichtbare aanvraag klaarstaat. De app
doet geen aanwezigheids- of tijdcorrecties zelf. God Mode onderscheidt recente,
verouderde en ontbrekende controles van een fout bij het ophalen.

De werkstaten tonen exportgereedheid en blokkades voor het geselecteerde
evenement. Dezelfde databankcontroles bewaken de download. De CSV krijgt
UTC-tijdstempels in het formaat dat de bestaande export verwacht. Er wordt
niet automatisch geëxporteerd, goedgekeurd of betaald.
