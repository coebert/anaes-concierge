# Base44 migration — 12 December 2026

Status: **incomplete**. Source-code import and a rendered sign-in page are verified; they do not prove independent operation, authenticated access, data migration or production cutover.

## Development entry point

The existing Base44 app is now named **Anaesthesia Rota Ally** (formerly `anaes-concierge`), ID `6afe19fdd050e048452feac5`:

https://app.base44.com/apps/6afe19fdd050e048452feac5/editor/preview

It is a Base Code import of `coebert/anaes-concierge`. Main is protected. Create a branch in Base44 to develop features; test and merge through its repository workflow. The imported TanStack Start application must retain its routes, server functions and security rules. Do not replace it with a static copy or a new dashboard that omits existing features.

The repository and active Base44 main generation both point to `152af34ecbafc2757c3a7ba3497edddaf7612c5a` at this check. The preview opens the Salisbury Anaesthetics Rota sign-in page. No staff account was used for acceptance testing.

## Confirmed remaining dependencies

* Database and identity: the application still calls the original Supabase service. Base44 has no migrated domain entities, only its built-in User schema. There are 66 source public base tables, eight views and 89 public function contracts. SQL row policies, restricted/decrypting views, atomic leases and quotas cannot be replaced by an unrestricted generic entity proxy.
* CLWRota: the configured report URLs use `https://sftcr.rotamap.net` (Salisbury Central Reporting). That verified host has been set as `CLWROTA_BASE_URL` in Base44. The original source README's `sft.clwrota.com` is the personal rota site and must not replace the configured Central Reporting host. The API key was not present in the import, the source vault's named secrets or relevant email/setup records. No key was rotated or guessed.
* Credentials: the imported environment file contains database public connection settings only. Server database credentials, CLWRota credentials, webhook secrets and notification credentials are not in that file. Listing Base44 Secrets confirmed only the newly configured `CLWROTA_BASE_URL`. Values were never printed. Stored-secret names alone are not proof the imported server consumes them.
* AI: `src/lib/ai-gateway.server.ts`, chat, the audit tool and custom-rule parsing use the Lovable AI gateway. They must move to Base44's authenticated AI integration while preserving membership, tool permissions, quotas and durable concurrency limits.
* Email: `src/lib/gmail.server.ts` still calls the Lovable connector gateway. A Base44 Gmail connection and approved scopes must be verified before moving email processing. No messages were sent during this work.
* Scheduling: 15 active jobs remain in the source PostgreSQL scheduler. Ten directly target Lovable URLs; four call CLWRota trigger functions; one calls a local database function. No destination schedule was activated and no source job was disabled. Preserve split sync steps, bounded date windows, shared rate limiting, leases, retry/idempotency and existing notification behaviour.
* Hosting/auth: no Base44 production deployment or authenticated end-to-end check has been verified. Supabase sign-in, the Lovable OAuth broker, source-origin passkeys, calendar feed tokens, push subscriptions and original entry links require explicit continuity handling. Never transfer password hashes or silently grant administrative rights.

## Reconciliation baseline

`base44-migration-inventory.json` records metadata only: source schema, exact table row counts, public function signatures and schedules at inspection time. It contains no staff records, raw notes, credential values or full cron commands. Each count is a separate SQL read; it is not a frozen, transactionally consistent export. Capture a fresh consistent source snapshot and reconcile changes before cutover.

Key counts: profiles 129; rota assignments 45,118; leave requests 6,256; theatre sessions 19,662; rota assignment source-details 17,926; theatre source-label rows 8,350. IDs, foreign keys, timestamps, histories and encrypted-field semantics must reconcile, not just counts. Preserve unknown/freshness/publication distinctions and the one-row-per-half-day import safeguards in AGENTS.md.

## Cutover conditions

1. Provision the destination backend and identity mapping, preserving active membership, administrator/coordinator permissions, self-only practice summaries and service-only raw source/HR fields. Keep private staging inaccessible to app users.
2. Implement and test the data layer and existing server functions on Base44; migrate source rows in stable pages with source-ID mappings and canonical content hashes. Verify foreign keys, duplicates, encrypted views and rejected access before admitting users.
3. Securely configure and exercise the real CLWRota API from Base44. Verify staff, rota and leave steps, bounded backfill, replay safety, partial failure, stale-row protection and coverage accounting against the source.
4. Replace AI/email gateways and scheduled jobs; verify Base44 billing and provider permissions. Keep new scheduled writes inactive until reconciliation and manual execution succeed. Avoid duplicate notifications during parallel operation.
5. Verify the complete app signed in on desktop/mobile, leave CRUD/approval, theatre/duty views, appraisal reports/CSV/PDF, audits, access requests, passkeys, calendar feeds and notifications. Run the existing regression, type, lint, build and disposable database security checks.
6. Publish and verify the Base44 release, preserve original links, reconcile final deltas and only then disable source writers/jobs with a tested rollback plan.

The migration is not certified complete by this document. Do not retire Lovable or switch staff to the imported preview on the basis of these checks.

## Central API credential handoff

The owner confirmed there is no retained record of the existing key. A secure browser sign-in to Salisbury Central Reporting succeeded. Its Admin page showed organisation editing, but no Applications option was available in the visible navigation.

Rotamap's signed-in [key creation guide](https://help.rotamap.net/central_reporting/reporting/central_api/connecting_to_central_api.html#creating-authentication-key) says a Central Reporting account with Admin capabilities creates a per-application key under **Admin → Applications**. The key is shown only once. **Reset key revokes the previous key immediately.** Request a separate application named `Anaesthesia Rota Ally - Base44 migration`, with access limited to the required Salisbury anaesthetic reporting data where supported. Preserve the old application's key until cutover and verification succeed. Application classification (internal/external) must reflect the organisation's actual integration arrangement.

A person with the required administration access must create and securely save the new credential, then enter it as `CLWROTA_API_KEY` in Base44 Secrets. The actual secret must not enter chat, the repository, this report or a report URL. The already configured `CLWROTA_BASE_URL` is `https://sftcr.rotamap.net`. No credential was generated, reset or revoked in this session.

## Validation in this migration branch

The source was installed from the unchanged committed lockfile with Bun 1.4.4. The first regression run found a portability defect in the date-format lint test: it invoked a global `bunx`, and a failed subprocess was interpreted as an empty lint report. The test now invokes the installed ESLint CLI through the current Node executable and fails on subprocess errors. The allowed-date test can no longer pass because the linter did not run.

After that correction, 2,114 tests passed and 87 were skipped (including database-dependent checks that require their separate disposable harnesses). Both date-format guard tests, lint for the changed test file and the final type check passed. No application runtime code changed.

The production build's worker-global check passed, but the build process was killed with exit 137 during bundling. This is an unresolved release check, not a successful build. The live imported preview remains on the previously verified source generation. No app was published, no data was migrated and no source scheduler was changed by this branch.
