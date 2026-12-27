# Common People (MVP)

One-to-one, platonic connections. Cloudflare Worker + D1, no framework, no build step.

## Run locally

```bash
npm install
npm run db:local   # once, on a fresh database
npm run dev        # http://localhost:8787
npm run dev:test   # for tests: sends mail to a local stand-in
npm test           # in a second terminal, while dev:test is running
```

## Deploy

```bash
npx wrangler d1 create common-people      # put the printed id in wrangler.toml
npx wrangler d1 execute common-people --remote --file=schema.sql
npm run deploy
```

Make yourself a moderator after you register:

```bash
npx wrangler d1 execute common-people --remote --command "UPDATE users SET is_admin = 1 WHERE email = 'you@example.com'"
```

## Platonic only

Romantic or sexual wording is refused in asks, profiles and request notes (obvious phrases only). Every ask, profile and request has a one-tap "This is flirting" report. Those reports go to the top of the queue, and a third strike suspends the account.

## Connect only

There is no in-app chat. A sender attaches a contact handle to a request, the recipient adds theirs to accept, and only then does each see the other's. Declining erases the sender's handle. Blocking cannot take back a handle already shared.

## Own risk

Signup needs a separate own-risk checkbox, and the accepted version is stored per user. `public/risk.html` is a plain-language draft, not a reviewed legal waiver.

## Email

Posting, requesting and accepting need a confirmed email. Mail goes through [Resend](https://resend.com): verify your domain there, set `EMAIL_FROM` in `wrangler.toml`, and add `RESEND_API_KEY` as a secret. Without the key, verification links are written to the Worker logs and no alerts are sent. With it, people are emailed about new and accepted requests, and can turn that off under Me. Unanswered requests expire after 14 days; the sender can try again after 30.

## Legal pages

`public/terms.html`, `public/privacy.html` and `public/risk.html` are drafts. Fill in every `[BRACKET]` and have a lawyer review them before launch.

## Not built yet (before a public launch)

- Password reset.
- Distance search (area is a text match), profile photos, saved items, payments.
- Appeals workflow and marketplace health by city.
- A real age check (18+ is self-declared).

Password hashing uses 100,000 PBKDF2 rounds, which can exceed the CPU limit of the Workers free plan.
