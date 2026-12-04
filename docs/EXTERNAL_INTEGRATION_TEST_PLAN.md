# External integrations: safe acceptance plan

Keep ordinary CI credential-free. Run real provider checks only in a dedicated,
explicitly authorized QA environment with synthetic records, segregated
secrets, and an isolated test mailbox. Never use a production merchant,
organizer, bank account, invoice, contract, email address, or RFID balance.

| Service | Credential-free coverage | Provider acceptance |
| --- | --- | --- |
| [Documenso](https://docs.documenso.com/docs/developers/demo-environment) | Validate connection/response bounds and envelope state locally. | Separate demo API key and dummy PDF. Allowlist the official demo host only for non-production test configuration. Create/sign a dummy envelope in the provider and check app refresh with its test ID. In-app dispatch is deliberately disabled and callback flow is not implemented; do not claim those from this test. |
| [SumUp](https://developer.sumup.com/online-payments/testing/) | Validate normalization, duplicate handling, refund and settlement import fixtures. | Pin the dedicated sandbox merchant as well as credentials; seed test sales/refunds and verify supported read/import paths. An unrelated test checkout is not proof of checkout inside the app. |
| [Ponto](https://documentation.myponto.com/custom-integrations) | Validate bounded responses, currency, filtering and deduplication with fabricated bank entries. | Use the fictitious sandbox bank and verify authorized accounts and booked transaction import. Do not send payment requests. |
| [Peppol / Billit](https://docs.billit.be/docs/preparation-of-invoice-receiving-via-peppol) | Validate the actual generated UBL, approved company and paid/prepaid amounts locally. | Use dedicated sandbox test organizations and the restricted Peppol test network for separate transport verification. App currently prepares/exports UBL, not Peppol delivery. |
| [Weeztix](https://docs.weeztix.com/api/dashboard/scan-in-barcode-order/) | Synthetic QR/browser, admission and duplicate and error cases; provider doubles in CI. | No public sandbox confirmed. Obtain an authorized separate organizer event and test OAuth setup. Create [free guest-list test tickets](https://weeztix.com/nl/help/verstuur-gratis-ticket-naar-bezoekers), verify a first scan, repeat scan and cross-event denial; verify on a phone for camera behavior. |
| [EventPay Belgium](https://eventpay.be/contact/) | Verify CSV reconciliation, totals and deduplication with fake statements. | No public sandbox confirmed. Vendor-arranged QA event with test cards and terminal is required for RFID/QR, refunds and top-ups. The app does not execute these payment actions currently. |

Record the environment and app commit, the steps actually attempted, and the
observed result for each case. Distinguish connection, app adapter behavior,
and real test-network acceptance. A missing test tenant, credential, test
card, or implemented action is a blocker for that provider case, not a pass.
