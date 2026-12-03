# UpTillDawn: één bundel voor de overstap naar Main

De tijdelijke app wordt pas de bestaande Main als dezelfde functies, rollen en schermen werken, zonder verlies van informatie. Productie en opruiming vallen buiten deze bundel. Een groene test in een wegwerpomgeving geeft geen toestemming om om te schakelen.

| Onderdeel | Wat al aangetoond is | Wat nog nodig is op de definitieve versie |
| --- | --- | --- |
| Schermen en bediening | Eerdere geïsoleerde vergelijking: 146 van 146. Vier operationele portalen hadden een echte aanmelding, herlaadtest en afmelding op mobiel en desktop met de Main-testdatabase. | Op dezelfde uiteindelijke Cloudflare-versie de volledige rol-, scherm-, taal- en apparaatmatrix vergelijken, ook in fout- en lege toestanden. |
| Opslaan en dagelijkse werking | Eerder 162 van 163 schrijfacties in een wegwerpdatabase. Evenementconcept en artiestenboeking ook met echte Main-QA-opslag. Alle 24 verplichte Main-databasecontroles slagen. | De schrijfbare zelfstandige build in een afgeschermde omgeving op de echte kernflows controleren: registratie, planning en toewijzing, briefing, check-in, uren, administratie en uitbetaling/export. Bewijs per actie, niet alleen HTTP-succes. |
| Aanmelding, rollen, Maker/God Mode | Hoofdadmin-aanmelding en ondertekende aanvraag met echte Main-QA, zonder de oude app. Registratie met mail en Maker/God Mode lokaal aangetoond. | Behoud van sessies/rollen en de normale registratie- en herstelroutes. Op verzoek is de extra God Mode-proef op Cloudflare uitgesteld; God Mode blijft onderdeel van de app en de geïsoleerde proef. |
| Offline, PWA en capaciteit | Offline privéchat precies één keer opgeslagen na reconnect met echte Main-QA. | Offline en installatie op de relevante toestellen, synchronisatieconflicten, locatie-/tijdflows en capaciteit op de definitieve versie. |
| Externe koppelingen | Buiten de afgesproken testscope. | Geen providerproeven, instellingen of inloggegevens nodig voor de Main-overstap. |
| Omschakeling en herstel | [#666](https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/47144859483): alleen-lezen testversie staat inactief in Cloudflare; bestaande Main-terugvalversie bevestigd; beide actieve apps ongewijzigd. Een aparte cloudrollback is geoefend. | De exacte schrijfbare build, bijbehorende instellingen en het herstelpad koppelen; controle na omschakeling en terugval bij fouten. Geen oude app of gegevens verwijderen. |

De PR-bundel voert de geïsoleerde functionaliteits-, browser-, account-, herstel- en offlineproeven op dezelfde commit uit en schrijft één samenvatting: `main-parity-bundle.json`. Bovenstaande Cloudflare- en herstelcontroles worden niet door die geïsoleerde proef afgevinkt. Productie blijft uit.
