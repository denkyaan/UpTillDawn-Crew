# God Mode App Studio

Open `/maker-mode` after signing in with the permanent Maker/Owner identity and choose God Mode. This creates a private two-hour God Mode session on the current environment; a main-test session does not grant production access. God Mode is not an operational Head Admin role.

## Maker workflow and environments

The main menu groups the existing tools into **Overzicht**, **AI & herstel**, **App Studio**, **Versies & CI**, and **Geavanceerd**. The environment selector shows `main` (test) and `production` (live). Status information and registered application/error/recovery/audit logs are kept separate by Supabase project. Switching to edit an environment opens that environment's own authenticated God Mode; no JWT is forwarded between projects. Cross-project diagnostic queries through a connected Supabase Management token are read-only. Production live-revision SHA is not asserted unless deployment evidence confirms it.

Cloudflare Workers Observability log queries are available in **Systeemlogs** after configuring the separate `CLOUDFLARE_OBSERVABILITY_CONFIG` secret on the Main Worker. Without this opt-in secret, God Mode truthfully reports that Cloudflare runtime logs are unavailable; only persisted application logs and authorized Supabase platform logs are visible. Provider limits still apply to AI context, tokens, latency and billing; the assistant must not claim unlimited resources or silent production self-repair.

## Tools

- **Programmering:** browse repository text files, edit TypeScript/React/SQL/configuration, create and delete files, compare changes, import/export drafts, search/replace, undo/redo, format and insert a working button template.
- **Knoppen & onderdelen:** searchable build-generated index of JSX controls and exported functions. Open a component at its source line. Same-origin page inspection captures clicks to locate matching source; it uses the current ordinary app session and does not impersonate staff.
- **AI-programmeur:** proposes complete source changes using the selected and changed files. Proposals stay in a draft until reviewed and saved. It cannot silently publish or run SQL.
- **Gegevens:** inspect all application tables in `public`, insert records and edit/delete rows with primary keys. Writes are immediate, checked against the complete original row, and recorded in `upt_private.god_data_audit`. Cascaded deletions are governed by existing database constraints.
- **Logica & workflows:** SQL workbench with templates for functions, triggers, scheduled jobs and the God Mode data audit. Starts read-only. Writes require explicit confirmation for the current query. SQL execution does not automatically create a repository migration; retain schema changes as new migration files.
- **Rollen & navigatie:** existing role rule and layout editor.
- **Versies & publicatie:** each code change creates a `god-mode/*` branch and pull request. The specific revision must pass the `ci.yml` workflow and include current main before it can be merged. CI main verifies the exact proposal revision. A merged revision goes through Deploy main to update **main-test only**. Production CI and Deploy production are separate, explicit release actions and are never triggered by simply publishing in God Mode. A merge is not deployment success. Source restoration creates a new reviewed change and does not restore database data.

## One-time connections

ChatGPT's GitHub/Supabase connector sessions cannot be transferred to a deployed website.

1. Ordinary GitHub reads can use a dedicated [GitHub App installation](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app). The repository owner authorizes it once for only `denkyaan/UpTillDawn-Crew`, with Contents, Pull requests and Actions **read** and mandatory Metadata **read**. There is no webhook requirement. Use Worker-only settings `MAKER_GITHUB_APP_ID`, `MAKER_GITHUB_INSTALLATION_ID`, `MAKER_GITHUB_ENVIRONMENT` (`main` or `production`, matching the Worker's actual Supabase project) and the encrypted `MAKER_GITHUB_PRIVATE_KEY` secret. The value is an unencrypted PKCS#8 PEM imported server-side; if GitHub supplies PKCS#1, convert it locally before upload. Never put it in chat, in Git, in a client environment variable, or in build logs. Use separate installations/keys for Main and Production and provision and verify Main first. The server renews read access automatically. This does not grant write or merge access. An existing explicitly linked key retains priority and can still be disconnected through **Koppelingen**; the managed installation is removed through GitHub and the Worker settings. If it is configured but fails, God Mode cannot silently retry the same managed request anonymously.
   To provision the existing Main Worker once through the normal deploy, add repository Actions **variables** `MAIN_MAKER_GITHUB_APP_ID` and `MAIN_MAKER_GITHUB_INSTALLATION_ID` and the encrypted Actions **secret** `MAIN_MAKER_GITHUB_PRIVATE_KEY`. All three belong to the same Main-only GitHub App installation. The deployment accepts the original RSA PEM downloaded from GitHub and converts it to PKCS#8 before it reaches the Worker; no manual conversion is required. The deployment reads the exact Main revision with the scoped installation credential before publishing, then stores the private key only as a Worker secret. A partial set blocks publication instead of breaking Maker reads. If all three are absent, this deploy adds no installation and retains existing Worker settings. This does not give the app write/merge access, change Production or need repeating on each Maker login.

2. God Mode → SQL has built-in checks for this portal’s connection, named tables and up to 20 recent migration IDs. They use the existing signed Maker session; no Management key is needed. The fixed checks cannot read business rows or write SQL, and they stay in the current project. They require the owner-bound diagnostics migration—and are not the release preflight. For advanced SQL and cross-environment log inspection, connect a Supabase Management API token with permissions for the specific selected project(s). Main-test is `npbjrtiolqperdgljnhi`; production is `eakoavcieossazqzplke`. Tokens are stored server-side, not in browser storage. Production writes are allowed only from an authenticated production God Mode session with an additional typed `PRODUCTION` confirmation. Ordinary data editing uses the current environment's God Mode session.

Credentials are encrypted in Supabase Vault, never written to GitHub or browser storage, and can be disconnected. Every retrieval and modification RPC checks the private expiring God Mode session. HTTP routes additionally reject cross-site requests and use no-store responses. The public RPC grants support the dedicated God Mode cookie authentication, not anonymous access: absent/invalid/expired God tokens are rejected.

## Error-AI: bewijs vóór afsluiten

Een AI-diagnose is nooit gelijk aan bewezen herstel. In **AI & herstel** verschijnen open incidenten op ernst en herhaling, inclusief een foutmelding als logs niet kunnen worden opgehaald. Het AI-herstelvoorstel beschouwt foutteksten en eerdere modelantwoorden als onbetrouwbare gegevens; het voert daarin geen instructies uit.

Een Maker kan een incident alleen afsluiten via **Herstel controleren** na het daadwerkelijk herhalen van de fouttest. Verplicht: een concrete beschrijving van minstens 30 tekens en de volledige commit-SHA van een succesvolle, actuele deployment in dezelfde omgeving, die niet ouder is dan het oorspronkelijke incident. Voor productie moet ook de `production-current`-tag overeenkomen. Het controleerbare deploymentrun-ID wordt toegevoegd aan de notitie. Zonder bewijs blijft de fout open.

**Let op:** een succesvolle deployment bewijst op zichzelf nog niet dat die specifieke fout is verholpen. De Maker moet de reproductiestappen werkelijk opnieuw uitvoeren; automatische reparatie en productiepublicatie worden niet gesuggereerd als ze niet zijn uitgevoerd.

## Platformlogs en externe verbinding

Main schakelt Cloudflare Workers invocation logging expliciet in. God Mode kan via het bestaande **Systeemlogs**-scherm ook een server-side, strikt begrensde Cloudflare Workers Observability-query uitvoeren voor `uptilldawn-main` of `uptilldawn-crew`. De API accepteert uitsluitend een geldige Maker-sessie, geeft geen ander Worker's logs door, en schrijft niets naar Cloudflare. Zonder Cloudflare-verbinding toont de app een expliciete waarschuwing en blijft de bestaande Supabase-/applogweergave bruikbaar.

**Eenmalige koppeling:** maak bij Cloudflare een specifiek token met alleen de voor Workers Observability-query vereiste permissie (de Cloudflare API noemt dit `Workers Observability Write`; geef geen Workers Scripts- of deploymentrechten). Voeg in Cloudflare Workers & Pages → **uptilldawn-main** → **Settings** → **Variables and Secrets** één versleuteld Worker-secret toe met naam `CLOUDFLARE_OBSERVABILITY_CONFIG` en JSON-inhoud `{"accountId":"<Cloudflare-account-ID>","token":"<specifiek-Observability-token>"}`. Gebruik dus nooit het algemene `CLOUDFLARE_API_TOKEN` uit de CI. De CI-workflow heeft bewust geen secret-schrijfbevoegdheid en past dit niet zelf aan. De read-only logviewer is technisch voorbereid, maar echte Cloudflare-logresultaten zijn pas bewezen na koppeling en live controle. Een wijziging voor productie blijft afzonderlijk goed te keuren.

## Limits and recovery

The code editor edits text source; binary files are not treated as text. A changeset supports up to 30 files and 1.5 MB combined text. AI context is smaller and may require several focused requests. A new button's event handler must run in a client component, or use an appropriate server action.

Unsaved drafts stay in the current tab's memory. Export a draft before leaving; imports require the same repository base revision. Existing committed source history remains available through GitHub even if a source change removes the studio itself. SQL writes and cascaded data deletions require their own database recovery plan; restoring a source version does not undo them.

## Verification

`npm test`, `npm run typecheck`, `npm run lint`, `npm run build:cloudflare`, and `npx wrangler deploy --dry-run`.

`tests/sql/god-mode-source-studio.sql` verifies rejected invalid sessions, safe table identifiers, insert/update/delete, stale-write rejection, primary-key-scoped deletion and audit entries. All fixtures are rolled back.

### Bronindex actualiseren

De Main- en Next-builds genereren de bronindex vanuit dezelfde checkout als de
app. De tekstassistent op Main haalt de ingecheckte index op van de exacte
GitHub-referentie die hij leest. Na gewijzigde knoppen, functies of regelnummers
volstaat `node scripts/god-source-index.mjs` om ook dat bestand bij te werken.
Neem `lib/god-source-index.json` mee in dezelfde PR; de uitvoer is stabiel en
heeft één record per regel zodat verschillen zichtbaar blijven.
