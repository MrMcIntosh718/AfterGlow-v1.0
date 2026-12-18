# Afterglow

Afterglow helps people discover live events, compare ticket options, and organize outings with friends. The app uses Vite, Express, React, and TypeScript.

## Features

- Search live Ticketmaster events by keyword, city, state, or ZIP code, with curated sample events when no API key is configured
- Compare ticket listings and see provider-hosted checkout links for live events
- Browse an interactive map and open driving directions
- Build itineraries with schedules, crew RSVPs, checklists, calendar export, and shareable links
- Track shared expenses, settlements, and per-person budget limits
- Create community events and preview simulated passes in the local wallet
- Get event and travel-specific packing suggestions

## Requirements

- Node.js 20.9 or later
- npm
- Optional: Ticketmaster Discovery API key for live events
- Optional: Mapbox public token for the interactive map

## Setup

```bash
npm install
Copy-Item .env.example .env.local
```

Add any API keys to `.env.local`; keep this file private. Start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Commands

```bash
npm run dev    # Start the local server
npm run lint   # Type-check client and server code
npm test       # Run unit and server tests
npm run build  # Type-check and create a production build
npm start      # Start the production server
```

## Environment variables

| Variable | Purpose |
| --- | --- |
| `TICKETMASTER_API_KEY` | Optional server-side Ticketmaster event search key |
| `NEXT_PUBLIC_MAPBOX_TOKEN` | Optional browser-visible Mapbox token; restrict it by URL in Mapbox settings |
| `EVENTBRITE_TOKEN`, `SEATGEEK_CLIENT_ID` | Optional server-side event provider credentials |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Optional server-side payment configuration |
| `PASSKIT_CLIENT_ID`, `PASSKIT_CLIENT_SECRET`, `PASSKIT_PROGRAM_ID` | Optional PassKit wallet issuance credentials |
| `HOST`, `PORT` | Optional server bind settings; defaults are `127.0.0.1` and `3000` |

Ticketmaster checkout remains provider-hosted. Only use tracked links and affiliate IDs approved for your account. Sample listings and wallet passes are demos; Afterglow does not process payments or issue real tickets.

## Notes

- API rate limits use process memory and reset when the server restarts.
- Itineraries, saved events, hosted events, and demo passes are stored in browser `localStorage`.
- Never commit `.env.local` or other files containing credentials.
