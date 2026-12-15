# Anaesthesia Rota Ally

I want to build an AI-assisted rota coordination app for the anaesthetics department at Salisbury District General Hospital. The app needs to be able to understand the job plans and rules around working hours of all staff members on the rota, including consultants, SAS grade anesthetists and trainees. The app should have a global calendar view as well as the ability to view individual staff members' rotas. The app should be able to process and accommodate requests for different forms of leave, including annual, study and compassionate. The app needs to be able to remember key information on the working patterns of particular staff members, such as the number of PAs they work in a week, whether they are less than full time (and what percentage of full time they work), whether there are particular days or lists that they work regularly etc. Ideally, the app needs to be able to retrieve information on the current rota pattern from the CLWRota system (see https://sft.clwrota.com/). CLWRota allows connection to its Central API via an authentication key. I also want the app to have an AI chat feature whereby users can email questions about their rota or leave and the chat assistant will reply to them with the requested information. Anaesthetic trainees have particular training requirements, such as a particular number of days/lists spent in particular subspecialties, and particular numbers of directly supervised and solo lists. The app should be able to keep track of each trainee's requirements and whether the rota is allowing them to meet these. Salisbury District General Hospital has 10 main theaters (numbered one to ten) and three day surgery theaters (A, B and F). The app should allow admins to enter information on the surgical specialty and surgical consultant operating in particular theaters on particular days. Please note that theater operating lists are split into an 'am' and a 'pm' session

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://anaes-concierge.lovable.app

## Develop in Base44

Open [Anaesthesia Rota Ally in Base44](https://app.base44.com/apps/6afe19fdd050e048452feac5/editor/preview). The existing Base Code import contains the current TanStack Start source. Create a branch for a feature, run the repository checks, then merge through the protected-main workflow.

**Selected operating model (14 December 2026): Base44 editing, existing live backend.** Maintain this GitHub-connected source in Base44; merge tested changes and publish through the existing Lovable project. The working CLWRota key stays in the original runtime. Supabase data, authentication, scheduled imports, email, calendars and notifications remain on their existing services. Keep them active and funded.

The Excel checker and junior rota generator are available in this same app at `/rota-checker` and `/rota-generator`. They process workbooks locally and export drafts; the optional planning seed uses the original database with coordinator checks.

See [the hybrid operating and release guide](docs/base44-hybrid-operation-2026-12-14.md). The [earlier independent-backend migration record](docs/base44-migration-2026-12-12.md) and its [metadata inventory](docs/base44-migration-inventory.json) remain historical evidence; the native migration snapshot is retained only for recovery. Keep it offline. The live app handles staff requests at [Access requests](https://anaes-concierge.lovable.app/admin/access-requests).

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm exec --yes --package=bun@1.4.4 -- bun install --frozen-lockfile
npm run dev
```
