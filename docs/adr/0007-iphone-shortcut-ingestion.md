# ADR-0007: Phone ingestion (iPhone Shortcuts and Android SMS)

Status: Accepted (Milestone 5; Android added December 2026). The server side is built and tested;
the on-device behaviour (feasibility tests I1–I5) is still to be checked on the user's iPhone, and
the Android path hasn't been tried on a real phone.

## Decision

- **Endpoint:** `POST /api/ingest/shortcut`, JSON, authenticated only by a device key
  (`Authorization: Bearer etk_…`). It doesn't use the browser session, so it's excluded from
  the cookie redirect in `proxy.ts`.
- **Device keys:** 256-bit random, shown once, stored as SHA-256. They are revocable, record a
  last-used time, and are limited to 120 submissions an hour. A key has one of two scopes:
  - `full` (iPhone Shortcut): submits, and reads and answers the payments waiting to be explained
    (ADR-0009). Keys made before scopes existed are `full`.
  - `submit` (Android forwarder): only submits. The explain endpoint answers 403.

  The key necessarily lives inside the Shortcut or forwarder app; the guides tell the user never
  to share those, and to revoke the key if they do.
- **Inputs and how they're counted:**
  - `quick_add` (typed by the user) → **manual** entry. The payment app is recorded because
    the user stated it.
  - `sms` (Messages automation, or the Android forwarder) → **automatic** capture once a bank's
    SMS format is parsed.
  - `share` (receipt text, usually via Extract Text from Image) → **user-triggered**.
- **Durability and duplicates:** every submission is written to `transaction_sources` before
  processing, then processed immediately; if that fails, the worker retries it. A submission's
  identity is its `id` field if sent, otherwise a hash of its content (SMS and receipts), or of
  the content plus the minute (Quick Add). Double taps and automations firing twice therefore
  create nothing new.
- **No guessed formats:** a bank's SMS is parsed only once a real one has been seen (so far some
  ICICI, SBI and Bank of Baroda debits). No UPI receipt has been seen. Other
  transaction-like text is kept masked for 7 days in the review queue, and those become the
  samples for parsers. OTP messages are dropped with nothing stored. Other text is ignored.
- **Not attempted:** reading PhonePe or Google Pay notifications. iOS doesn't allow it (see the
  feasibility report), so it stays "Unsupported by the current platform".

## Android (December 2026)

- **What it's for:** a second person's Android phone sends its bank SMS to their own login. Their
  send-only key identifies the login.
- **App:** the open-source "Incoming SMS to URL forwarder" (`tech.bogomolov.incomingsmsgateway`,
  2.4.0, from F-Droid), posting to the same endpoint with `kind: "sms"`. Setup:
  [android-sms.md](../setup/android-sms.md).
- **Why not our own app:** a self-built app would need the same SMS permission and get the same
  Play Protect warnings, and we'd have to build, sign, install and update it. This one already
  filters by sender and text, sends an `Authorization` header, retries, and restarts with the phone.
- **What was checked:** its source, not the built APK. It sends only to addresses the user enters,
  has no analytics or ads, and asks to receive new SMS, not to read stored ones.
- **What leaves the phone:** only SMS whose sender matches the bank and whose text doesn't mention
  an OTP. A broken sender pattern sends nothing, but a broken **text** filter sends everything from
  that sender, so the guide has the user compare it. The server drops OTP messages as well.
- **Accepted limits:** a payment SMS that merely mentions "OTP" stays on the phone. If the tracker
  is down for longer than the retries last (nearly three hours), the SMS isn't sent. The app can
  store failed messages, but that is left off so bank SMS don't pile up in it.
