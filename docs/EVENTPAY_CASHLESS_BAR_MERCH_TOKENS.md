# EventPay Belgium — cashless Bar, Merch en Tokens (functionele en technische specificatie)
Status: vastgelegde gebruikerseis; **geen werkende live-betaalkoppeling**. Deze documentatie voegt geen productiesleutels, betaalacties of dubbele tabbladen toe. De cashless leverancier is **EventPay BV, eventpay.be**. Betalingen via PayPal-QR zijn een aparte betaalstap en moeten worden gekoppeld aan de juiste kassatransactie.

## Operationele flows per werkpost
De camera leest QR-codes; de provider bepaalt of het ticket, de afboeking of
de opwaardering werkelijk is bevestigd. In de EventPay-modus bouwt UpTillDawn geen extra eigen cashless-wallet naast EventPay.

| Werkpost | QR en betaalwijze | Bewijs voordat de app afrondt |
| --- | --- | --- |
| Inkom | Camera leest het toegangsticket; Weeztix valideert. Aan de deur: cash of PayPal-QR. | Koppel bevestigde deurbetaling aan geldige Weeztix-tickets. Betalen is op zich geen toegangsvalidatie. |
| Tokens | Camera leest de EventPay-kaart/wallet. Opladen met cash of PayPal-QR. | Toon nieuw saldo uitsluitend na geaccepteerde EventPay-opwaardering voor dat bedrag, event en die wallet. |
| Bar | Camera leest de EventPay-QR; kies drank uit de bestaande barmenu's. Betaling uit EventPay-tegoed. | EventPay bevestigt de afboeking; verwerk verkoop en voorraad maar één keer. |
| Merch | Verkoop via EventPay vanuit de bestaande merchcatalogus; PayPal-QR of cash. | Koppel de bevestigde betaling aan de EventPay-verkoop; verlaag voorraad per variant maar één keer. |

Een toegewezen kassamedewerker kan ontvangen cash bevestigen via een
toegestane kassaflow. PayPal-QR is een afzonderlijke betaalcode, nooit
de Weeztix-ticketcode of de EventPay-walletcode. Voor automatische koppeling:
gebruik een afzonderlijke betaalreferentie, verifieer de bevestiging met
het exacte bedrag en vergelijk de bevestigde ontvangst met de EventPay- of
Weeztix-order. Toon bij onzekerheid geen geslaagde betaling. Gebruik alleen
de bestaande werkposten en integratie-instellingen, zonder extra tabs.

## Fysieke EventPay-terminals
- Koppel vaste en mobiele terminals aan een evenement en een werkpost. De
  app en terminals volgen één EventPay-bron voor bevestigde verkopen,
  opwaarderingen en terugbetalingen; de app verstuurt geen tweede boeking
  voor een transactie die al op een terminal is uitgevoerd.
- Gebruik een officiële, geverifieerde live feed indien ondersteund en
  haal gemiste transacties geordend in na een herverbinding. Verwerk per
  unieke EventPay-referentie maximaal één effectenreeks, ook bij dubbel,
  verlaat of in gewijzigde volgorde afgeleverde berichten.
- Toon duidelijk of de gegevens live, vertraagd of alleen uit CSV zijn.
  Een recente geïmporteerde transactie bewijst geen actieve terminalsync.
- Test met echte **testterminals** en proefkaarten, zonder echte betalingen:
  terminalverkoop en appverkoop op hetzelfde event, gelijktijdige wijzigingen,
  verkeerde werkpost, herhaling, netwerkuitval, herstel, refund en verschilrapport.
  Vraag de leverancier welke identifiers, statusmeldingen, toegangsrechten
  en live vertraging werkelijk ondersteund worden.

## Systeemgrenzen, geld en boekhouding
- **Top-up is geen verkoop van consumpties** en mag **niet opnieuw als omzet worden opgeteld** bij latere bar/merch-betalingen. Financiële reconciliatie maakt onderscheid tussen opgeladen klanttegoed/verplichting, betaalde consumpties, terugbetalingen, chargebacks, vergoedingen en uitbetalingen door EventPay.
- De huidige UpTillDawn-transactiefunctie `upt_sales_record` accepteert een gebruikerkeuze 'cash' of 'card' zonder extern betaalbewijs. **Niet gebruiken om een EventPay-transactie te bevestigen of saldo af te boeken**. Een eventuele bestaande handmatige registratie mag niet worden vermengd met EventPay-geldstromen.
- Gebruik per betaling een unieke providertransactie-ID, event-ID, werkplek-ID en unieke idempotency-/orderreferentie; bij dubbele callback/webhook nooit een tweede afboeking of voorraadmutatie. Controleer bedrag, valuta EUR, status, catalogusprijs en eventbinding vóór afhandeling.
- Geen afschrijving bij timeout, offline of onbekende providerstatus; status = **onzeker**, veilig heropvragen/reconciliëren. EventPay heeft mogelijk eigen offlineprocedures: die mogen niet door een lokale UpTillDawn-QR-acceptatie worden nagebootst.
- Refunds via officiële EventPay-terugboeking met afzonderlijke gebeurtenis, audit trail en beperkte rechten. Saldo- en transactiegegevens nooit als vrij bewerkbare adminvelden.
- Kaart-QR/RFID-inhoud kan een identificator of gevoelige bearer-code zijn. Niet loggen, niet in URLs met analytics, niet in meldingen/chats, niet als platte tekst in database. Alleen tokenized/geverifieerde providerreferentie bewaren voor noodzakelijke reconciliatie.
- Bij ontbrekende leverancierkoppeling: verkoop en herladen gebeurt op de **EventPay-terminal/app**; de UpTillDawn-app mag alleen statusinformatie weergeven die aantoonbaar uit gesynchroniseerde providergegevens komt.

## Technische verificatie vóór implementatie en activatie
1. Officiële EventPay-documentatie of partnercontract verkrijgen voor: card/wallet lookup, top-up, order/charge, refunds, webhooks of transactie-export, productcatalogus, btw/bekers en offline-afhandeling. De publieke API wordt op `docs.eventpay.be` vermeld, maar de specifieke endpoints, credentials en toegang zijn nog **niet geverifieerd**. **Geen endpoints verzinnen**.
2. Verifiëren of de QR en RFID van dezelfde fysieke kaart via een door EventPay ondersteunde canonical wallet-ID gekoppeld kunnen worden. Niet aannemen dat de twee codes identiek zijn of dat generieke Web NFC iOS ondersteunt.
3. Rol- en shift-gebaseerde autorisatie, externe-eventmapping en zowel Admin als Administratie bevoegde configuratierechten (zonder zelfkeurige betaling).
4. Gecertificeerde reader-/POS-ondersteuning: QR-camera in PWA; RFID via officiële EventPay-reader/terminal of formeel ondersteunde hardware. iOS Safari biedt geen Web NFC en de meeste RFID-betaalkaarten zijn geen algemene NDEF-tags.
5. E2E-sandbox: geldige/onbekende/geroofde kaart, onvoldoende saldo, dubbele scan, dubbele bevestiging, verloren netwerk, timeout na daadwerkelijke betaling, refund, andere werkpost/event, prijswijziging, bekerwaarborg, gesynchroniseerde voorraad en finance. **Geen echte kaart/saldo gebruiken voor tests**.
6. Geen live-betalingen zonder succesvolle provider-test en autorisatie. Hoofdadmin en Administratie mogen de bestaande integraties/configuratie beheren conform hun huidige rechten; productie pas via de afzonderlijke expliciete releaseprocedure.

## Referenties
- https://eventpay.be/oplossingen/
- https://eventpay.be/oplossingen/eventapp/
- https://eventpay.be/integraties/
- https://eventpay.be/responsible-disclosure/ (vermeldt openbare EventPay API en docs.eventpay.be)
- https://developer.mozilla.org/en-US/docs/Web/API/Web_NFC_API

## Open afhankelijkheid
De werkelijk werkende in-app betaalactie vergt ondersteunde EventPay-API-/POS-integratierechten plus testtoegang. Tot dan is dit een **specificatie**, niet een werkende betaalterminal. De financiële, kaart- en rolvalidatie mogen niet worden omzeild om een gesimuleerde 'verkoop geslaagd'-melding te tonen.
