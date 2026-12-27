# Common People (MVP)

One-to-one, platonic connections. Cloudflare Worker + D1, no framework, no build step.

## Run locally

```bash
npm install
npm run db:local   # once, on a fresh database
npm run dev        # http://localhost:8787
npm test           # in a second terminal, while dev is running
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

## Not built yet (before a public launch)

- Email verification, password reset and email notifications (needs an email provider).
- Distance search (area is a text match), profile photos, saved items, payments.
- Appeals workflow and marketplace health by city.
- Privacy policy, terms, and legal review of the 18+ check (currently self-declared).

Password hashing uses 100,000 PBKDF2 rounds, which can exceed the CPU limit of the Workers free plan.
