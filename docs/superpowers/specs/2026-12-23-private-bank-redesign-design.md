# Private bank redesign

**Why:** the app worked but looked like any finance template. The owner asked for a premium design,
using the method in [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0).

## Approaches

Three looks were mocked up: 1 Private bank (dark, soft gold, accounts drawn as cards), 2 Daylight
(white, deep green), 3 Bold colour (blue panel). The owner picked 1. A passbook look was rejected earlier.

## Direction

- **Product:** shows one person in India what they really spent, captured from their bank alerts.
- **Character:** composed, exact, a little warm.
- **World:** a private bank's desk: graphite, brass, card stock.
- **Moments:** the month's line in soft gold, and the owner's accounts drawn as cards.
- **Signature:** the stacked cards, repeated only in the app icon.

## Rules

- Neutral graphite surfaces, three text roles, one accent (gold in dark, bronze in light). Green, amber
  and red only carry meaning. Dark and light both follow the device setting.
- Instrument Sans, bundled in the repo so nothing is fetched. Weights 400 to 600, tabular figures.
- Overview: net spending, chart and accounts first, then a strip of four figures. Categories are a
  ranked list with bars instead of a donut. All other sections remain, lower down.
- Transaction rows share one layout; a status adds a line of text with a dot, not outlined pills.
- Long definitions on Overview and Reports fold behind "What's included".
- Every page, sign-in, the offline page and the app icons follow the same tokens.

## Not changing

Features, calculations, the API, the database and dependencies. At most three accounts are drawn as
cards; the rest are one link away in Settings.

## Checks

Lint, types, unit and integration tests, the browser tests at desktop and phone sizes, and
screenshots in dark and light.
