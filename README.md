# FlightSearch

Finds flights from every airport you can reach from Philadelphia without a car, cheapest fare first.

## What it does

- **Airports:** PHL, EWR, TTN, BWI, JFK and LGA. Tap one to leave it out, before or after searching.
- **Price:** ranked by airfare alone. The estimated train or transit cost sits beside it and never changes the order.
- **Dates:** one date or a range of up to 60 days, one-way or round trip.
- **Quirks:** plain-language labels such as "No transit in time" or "Tight connection", with the reason in the details.
- **Explore a layover:** finds trips with enough free time to see a city on the way.
- **Copy:** puts one flight option on your clipboard as text (times, price, train estimate, link) to save wherever you like. The app has no saved searches.
- **Links:** each result opens Google Flights with those exact flights chosen.

## Put it online (Cloudflare)

1. In the Cloudflare dashboard: **Workers & Pages → Create → Import a repository**, and pick this one. There is no build command. Every push to `main` then deploys.
2. Get a free key at [serpapi.com](https://serpapi.com/) (250 searches a month).
3. In the Worker's **Settings → Variables and Secrets**, add these as type **Secret**:
   - `SERPAPI_KEY`: the key. It stays on the server.
   - `SITE_PASSCODE` (recommended): any passcode. Without it, anyone who finds the address can use up your searches.

Until the key is set, the page offers a preview with made-up fares, clearly labeled.

## What a search costs

| Search | SerpApi searches |
| --- | --- |
| One date | 1 |
| One-way range up to 7 days | 1 per day |
| Longer range, or any round-trip range | 4 (price calendar, then the 3 cheapest days) |
| Explore a layover | up to 3 more, plus 1 if you name a city |
| Opening return or onward flights, or another day | 1 |

If SerpApi refuses a calendar request for several airports at once, the Worker asks once per airport, so a calendar can cost up to 6 more. The browser reuses results for 3 hours.

## Keep up to date

`public/js/transit.js` holds every transit time, cost and first-arrival estimate, with sources noted. Edit it when fares or timetables change, then update `CHECKED`.

## Code

- `src/worker.js`: the API routes and input checks
- `src/serpapi.js`: the only file that knows about SerpApi, so the data source can be swapped
- `src/sample.js`: the made-up preview fares
- `public/js/`: `quirks.js` (labels, ranking), `layover.js` (free-time math), `links.js` (Google Flights links), `places.js` (city lookup), `app.js` (the page)

```bash
npm install
npm test
echo 'SERPAPI_KEY=...' > .dev.vars   # ignored by git
npm run dev
```

Personal use only: SerpApi collects Google's results without an agreement with Google.
Airport list from [OurAirports](https://ourairports.com/data/) (public domain). Font: Hanken Grotesk (OFL).
