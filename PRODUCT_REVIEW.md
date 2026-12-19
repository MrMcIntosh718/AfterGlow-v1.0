# AfterGlow product review

## What works

Discovery, saved events, planning, expense splitting, and passes form a clear journey. The existing map and calendar export give plans practical value.

## Changes made

- Reworked navigation and discovery around a featured event, prominent search, responsive event cards, and an optional map.
- Added a For you view that prioritizes selected interests and categories from saved events. Interests are stored on the current device.
- Only events explicitly saved by the user have their details stored locally. Unsaved live listings still depend on Ticketmaster after reload.
- Corrected compilation errors in the host form and simulated ticket purchase dialog.

## Priorities for the next release

1. **Shared planning** — Plans and preferences currently live on one device. Add accounts and synchronized plans with explicit member permissions before promising real-time collaboration.
2. **Ticket expectations** — Clearly distinguish sample listings, provider checkout, and simulated passes. Confirm final price and availability with the ticket provider.
3. **Price alerts** — The current toggle stores a preference locally. Delivering actual alerts requires price monitoring and a notification service.
4. **Discovery quality** — Add relevance evaluation, upcoming-date defaults, and location preferences. Verify live search coverage and empty states with real provider data.
5. **Usability testing** — Test keyboard navigation, narrow screens, and the complete discover-to-plan flow with representative users.

## Verification

All 26 automated tests pass through direct Node entry points: 19 unit tests and 7 server integration tests. Two unit tests cover minimum-fee totals and fee breakdowns. Provider integration tests use controlled responses and do not establish live API availability. A production build and both TypeScript checks are currently blocked by the installed `lucide-react` package missing its declared `dist` entry files. On Windows, the ampersand in the project path can interfere with npm command shims.
