# Dossier

**A personal morning newspaper for business leaders and their teams. It works with whichever AI you already use. No sign-up, no API keys, no server-side data.**

Live: [dossier-eight-livid.vercel.app](https://dossier-eight-livid.vercel.app)

Dossier reads like a premium broadsheet but it's written for one reader. It pulls live news, markets, central bank rates and deal flow, ranks them for your role and your company, and turns any story into an answer from ChatGPT, Claude, Gemini, Copilot or Perplexity in one tap.

It started as a rebuild of a "CXO intelligence agent" that was shared in a WhatsApp group of executives. That one only worked inside claude.ai, so most people opened it and got nothing back. Dossier was built so it works for everyone in the group, whatever AI they use.

## How it works

1. **Setup in two minutes.** Dossier gives you a prompt. You paste it into your own AI with your LinkedIn profile PDF. The AI replies with a short profile card covering role, company, competitors, clients, people to follow, regions and tickers. You paste the card back and you're done.
2. **Live data on every open.** Headlines, quotes and fundamentals are fetched fresh by small serverless functions. Nothing is precomputed.
3. **Your AI does the thinking.** Every "What it means for me", brief, report and question becomes a carefully built prompt. That prompt carries your profile, your job title and today's verified headlines, and it opens in your AI app. You use your own account, so there are no keys or tokens to manage.

## Features

| Area | What you get |
|---|---|
| Front page | One general ranking for everyone: rivals, industry, economy, people and tech, a scrolling live market tape, and suggested next moves |
| Desks | My Company & Rivals, Industry Moves & People, Industry, India, World, Tech & AI, and your city |
| Markets | Indices, currencies and commodities with sparklines |
| Company Financials | Quarterly revenue, EBITDA, margins and YoY growth for your company and listed rivals |
| Rates Board | RBI, Fed, ECB, BoE, BoJ and PBoC: current rate, last move, next meeting, with a source for each |
| World Map | Tap a region for its news, markets and a briefing |
| Deals & Valuations | The week's acquisitions and funding rounds, deduplicated and sorted by size |
| Expansions & GCCs | New offices, plants, data centres and GCCs, counted by city |
| Strategy Lab | Stress-test a P&L against currency, oil, rates, demand and wage moves |
| Cost Map | Team cost index by country, office rents and pay rises by city |
| Reports | Board, Finance, Expansion, M&A and Talent reports built from today's data |
| Prep | A briefing before you meet a person or a company |
| Ask | Any question. Business questions are answered for you, everything else is answered plainly |
| Group Brief | A WhatsApp-ready brief to forward |

Light and dark themes, a "hide figures" mode for presenting, and it can be added to the home screen as an app.

## Verified news only

The news is only as good as its sources, so filtering is strict:

- **Allowlisted publishers.** Only established outlets (Reuters, Bloomberg, FT, Economic Times, Mint, Business Standard, AFR and others), stock exchanges, central banks and government domains are shown. Everything else is dropped.
- **Press releases are labelled.** Wire releases from PR Newswire, Business Wire and GlobeNewswire are marked *Press release*. A company's own site is marked *Official* only when the domain is the company's own name.
- **No wrong-company stories.** A short name like ALS, SGS or Shell can mean something else entirely. Dossier uses several checks against that:
  - It searches by the full registered name.
  - Your AI lists names that clash with your company, competitors and clients during setup, and those meanings are blocked.
  - Acronyms only pass with a clear business signal.
  - Sport, film and medical stories are dropped unless that is your industry.
  - People must match by surname plus their company or a business context.
- **Junk removed.** Stock quote pages, option chains, "list of acquisitions" pages and similar noise are filtered out.
- **A manual backstop.** Every story has a *Not relevant* button that hides it on that device.

## Privacy

Your profile, preferences and activity log are stored in your browser's `localStorage`. There is no account, no database and no analytics. The serverless functions only see search terms and ticker symbols.

## Tech

- Vanilla JavaScript ES modules, hash routing, no framework, no build step
- Vercel Node serverless functions (`api/`), deployed in Mumbai (`bom1`)
- Google News RSS for headlines, Yahoo Finance public endpoints for quotes and fundamentals
- PWA: web manifest and a network-first service worker
- `node:test` for the test suite

```
api/
  news.js           Google News RSS search, filtered to trusted sources
  quotes.js         Live quotes and sparklines
  fundamentals.js   Quarterly revenue, EBITDA, margins
  icon.js           App icon drawn in code
assets/
  app.js            Pages, routing, rendering
  desks.js          Search plans and relevance filters
  prompts.js        Prompt templates for every AI hand-off
  profile.js        Profile card, setup prompt, parsing
  roles.js          General front-page mix (role lenses retired)
  providers.js      ChatGPT, Claude, Gemini, Copilot, Perplexity hand-off
  lab.js            Strategy Lab model
lib/
  rss.js            RSS parsing
  trusted.js        Publisher allowlist and source labels
data/
  rates.json        Central bank rates, with sources (refreshed weekly)
  costs.json        Cost map data, with sources (refreshed monthly)
tests/              Unit tests for parsing, filters and prompts
```

## Run it yourself

```bash
git clone https://github.com/AdityaArun1435/dossier.git
cd dossier
npm test          # run the test suite
npx vercel dev    # run locally with the API functions
```

To deploy, import the repo into Vercel. There are no environment variables to set.

## Limitations

- Answers come from your AI app and can be wrong. Check anything you act on.
- Yahoo Finance quotes can be delayed and its public endpoints are unofficial.
- Gemini doesn't accept a pre-filled prompt from a link, so for Gemini the prompt is copied for you to paste.
- Rates and cost data are refreshed on a schedule, not live.

## Licence

MIT. See [LICENSE](LICENSE).

## Teams

Anyone can share their Dossier with their team from **Profile → Your team**. Everyone who joins through the invite link sees the same setup (company, rivals, lines of business, regions) and anyone in the team can change it; names, AI app, theme and hidden stories stay personal. Teams are stored privately in Vercel Blob (`api/team.js`, logic in `lib/teams.js`); sharing switches on when a private Blob store is connected to the project (`BLOB_READ_WRITE_TOKEN`). Until then, Profile offers a link that copies the setup onto another phone.
