# Base44 editing with the existing live backend

Rob selected this arrangement on 14 December 2026 so the app can be maintained in Base44 without moving or replacing its working CLWRota credential.

| Responsibility | Location | Operational rule |
| --- | --- | --- |
| Application source and feature editing | Base44 Base Code app `6afe19fdd050e048452feac5`, connected to `coebert/anaes-concierge` | Make an isolated branch, run checks, review and merge its GitHub PR. |
| Published app | https://anaes-concierge.lovable.app | Publish the merged source through the existing Lovable project; a Base44 code edit alone is not a live deployment. |
| CLWRota reporting credential and imports | Existing Lovable runtime and scheduler | Retain the current credential in place; do not export, reset or copy it. |
| Staff, leave, rota, protected fields and history | Existing Supabase database | Keep one operational database and the existing permissions, encryption, paging, leases and triggers. |
| Sign-in, passkeys, calendar and notifications | Existing services and public origins | Preserve the current identity and public links; do not create parallel schedules or notifications. |
| Excel checker and junior rota draft generation | Browser workers in the existing application | Input workbooks stay local. SHO/registrar groups remain explicit and separate. Drafts do not publish assignments. |
| Native Base44 rewrite `6b1d6b73a17cdcc45ae63121` | Offline recovery archive | Preserve its private snapshot and leave all cutover flags disabled. This copy has no production role. |

## Single staff service from 15 December 2026

Use the published app for all staff activity. Keep the Base44 editor linked to the same GitHub main branch. Once a change is merged, compare the GitHub and Lovable revisions and the active commit in the Base44 main preview. Refresh the import if needed. Publish the tested Lovable revision and check the live service. Never start a second import schedule or move staged data over live edits.

Staff request access at `/signup`. Administrators review the same records at `/admin/access-requests`. Use **Check account** to distinguish a saved decision from activation. This checks the linked sign-in record without modifying it or sending email. An approved, unconfirmed invitee should use their original invitation. Keep the decision history when troubleshooting delivery.

## Scope and dependencies

This is a development migration with the original production runtime retained. It is not a claim that the application is hosted independently on Base44. The original Lovable project, its hosting/integration usage and Supabase must stay available and funded. No subscription or billing settings are changed automatically.

The imported Base44 editor is https://app.base44.com/apps/6afe19fdd050e048452feac5/editor/preview . The separate native editor is not the canonical location for maintaining this live release.

The reporting key in the original runtime remains private and is not needed in Base44 to edit or publish this GitHub-connected source through Lovable. The OpenAI key previously entered into the independent native preview is not a CLWRota credential and must not be used to validate or import reporting data.

The former independent-backend migration checklist in `base44-migration-2026-12-12.md` remains a historical record. Database transfer, identity cutover and moving the CLWRota key are not prerequisites for this selected arrangement.

## New rota tools

- `/rota-checker`: browser-only .xlsx import, clash/rest/working-time checks, missing-evidence reporting, same-group proposals and highlighted values-only export.
- `/rota-generator`: separate SHO and registrar cover, LTFT, leave/study/NOC requests, fixed/context duties, contract limits and values-only Excel drafts.
- OOH minimum: one SHO and one registrar before 08:00 and after 17:00 on weekdays, and throughout weekends and England/Wales bank holidays. No ordinary-weekday 08:00–17:00 minimum.
- Long days 08:00–20:30; nights 20:00–08:30. Shift definitions remain editable.
- The optional live seed reads only active trainee clinical profiles, allowance FTE and pending/approved leave dates/types. It requires active membership and a verified coordinator/admin role, uses complete stable pagination and fails on truncated/failed reads. It does not read reasons, contacts or GMC fields.
- The seed does not infer SHO/registrar groups or working-hour budgets. Half-day leave blocks whole dates until local review; all external duties, study times and NOC requests must be confirmed.
- The GOV.UK bank-holiday helper is authenticated and does not use the CLWRota key.

## Validation and release

The port includes the original 62 checker/generator/import/export/holiday regression checks plus five tests for live-seed authorization, privacy, pagination, cap enforcement and later-page failure.

Before treating this branch as released: pass the repository's lint, dependency, supply-chain, type, full unit, feature-worker and production-build checks; merge through protected main; publish the existing Lovable app; verify the new pages in the original signed-in account, including the live coordinator seed. Do not activate the separate native writer or freeze the original database.

## Observed source health

Metadata-only inspection on 14 December found successful staff import at 03:10 UTC, leave import at 03:30 UTC and rota import at 14:05 UTC, with 31 successful rota runs among 33 runs in the preceding 24 hours. The 15:05 rota run was partial. These observations demonstrate that imports are operating; they do not certify every source record or imply that all runs succeed. No raw protected text or credential was read.

