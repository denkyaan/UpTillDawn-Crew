# UpTillDawn Crew

UpTillDawn Crew is de crewplanner voor de evenementen van UpTillDawn. Organisatoren, verantwoordelijken, crew, promotie en administratie werken vanuit hun eigen portaal.

**[Open de crew-app](https://crew.uptilldawn.workers.dev)** · [Eerste gebruik](docs/FIRST_USE.md) · [GitHub Actions](https://github.com/denkyaan/UpTillDawn-Crew/actions)

## Wat zit erin?

- **Planning:** evenementen, werkplekken en shifts inplannen, beschikbaarheid doorgeven en vervangingen regelen.
- **Tijdens het evenement:** briefings, taken, check-in en check-out, werk- en pauzetijd, overdrachten, incidenten en materiaalbeheer.
- **Communicatie:** chat per team, evenement of werkplek, privéchat en meldingen.
- **Administratie:** uren en exports, artiestenboekingen, documenten, contracten, facturatie en inventaris.
- **Mobiel en offline:** installeerbare webapp met lokaal bewaarde werkgegevens en wachtrijen die bij opnieuw verbinden synchroniseren, afhankelijk van de functie.

## Versies

| Omgeving | Waarvoor dient ze? |
| --- | --- |
| [Productie](https://crew.uptilldawn.workers.dev) | De crew-app voor dagelijks gebruik. |
| [Main](https://uptilldawn-main.uptilldawn.workers.dev) | Ontwikkeling en afgeschermde acceptatie. |

Externe koppelingen worden, waar beschikbaar, per dienst ingesteld. Main en productie worden apart gepubliceerd.

### Evenementen voorbereiden op Main

- **Evenementen → Dossier & checklist:** doorloop voorbereiding, eventdag en afsluiting. De app controleert alleen wat ze kan afleiden uit opgeslagen gegevens. De organisator bevestigt zelf onder meer artiestenafspraken, fysieke controles en toestemming om te openen.
- **[Administratie → Sales → Kassategels → Standaardindeling](https://uptilldawn-main.uptilldawn.workers.dev/portals/administration/sales?tab=register&scope=template):** bereid Drank en Merch voor met producten uit de standaardinventaris, ook zonder evenement. Kopieer de indeling naar een lege evenementenkassa nadat de bijbehorende voorraad is gekoppeld. Wijzigingen aan de standaardindeling veranderen geen bestaande evenementen en activeren geen verkoop.

## Lokaal ontwikkelen

De bestaande app draait op Next.js, React, Cloudflare Workers en Supabase. Het werk aan de lichtere Vite/Hono-versie staat in [`modern/`](modern/).

Gebruik Node.js 22.6 of nieuwer, een geïsoleerde Supabase-omgeving en een lokale configuratie op basis van [`.env.example`](.env.example). Deel geen geheimen via `NEXT_PUBLIC_*` of commits.

```sh
npm ci
cp .env.example .env.local
# Vul de waarden van je eigen testomgeving in.
npm run dev
```

Controles: `npm run lint`, `npm run typecheck`, `npm test` en `npm run build`. Draai [databaseproeven](tests/sql/) alleen op een wegwerpomgeving; reset of herhaal migraties nooit rechtstreeks op productie.

## Documentatie en herkomst

- [Architectuur](ARCHITECTURE.md)
- [Deploy en herstel](DEPLOYMENT.md)
- [Beveiliging](SECURITY.md)
- [Roadmap](ROADMAP.md)

UpTillDawn Crew is voortgebouwd op [StaffPortal](https://github.com/sarmakska/staff-portal). De [licentie en auteursvermelding](LICENSE) blijven behouden.
