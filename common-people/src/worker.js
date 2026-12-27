const DAY = 864e5;
const fail = (status, error) => { throw Object.assign(new Error(error), { status }); };
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function hashPassword(password, salt = random(16)) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256);
  return `${salt}:${hex(bits)}`;
}
const text = (v, max, label, min = 0) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min) fail(400, `${label} is required`);
  if (s.length > max) fail(400, `${label} is too long`);
  return s;
};
// Catches the obvious cases only. Reports and moderators handle the rest.
const ROMANTIC = /\b(hook(ing)?[- ]?ups?|fwb|friends with benefits|one[- ]night stand|sugar (daddy|mommy|momma|baby)|escort services?|sext(ing)?|send nudes|sexy|are you single|date me|single (girls?|guys?|ladies|women|men)|(cute|hot) (single )?(girls?|guys?|ladies|women|men)|looking for (a |an )?(date|girlfriend|boyfriend|romance|lover)|cuddle buddy)\b/i;
const platonic = (...parts) => ROMANTIC.test(parts.join(' \n ')) && fail(400, 'Common People is platonic only. Take the romantic or sexual wording out.');
// Contact details are swapped only through an accepted request.
const CONTACT = /[\w.+-]+@[\w-]+\.\w{2,}|(?:\d[\s().-]{0,2}){9,}\d|(?:^|\s)@[a-z0-9_.]{3,}|https?:\/\/|www\.|\b(instagram|insta|snapchat|whatsapp|telegram)\s*[:=]/i;
const noContact = (...parts) => CONTACT.test(parts.join(' \n ')) && fail(400, 'Leave out phone numbers, emails, links and handles. You swap them when a request is accepted.');
// A fixed list, so "LA" and "Los Angeles" cannot miss each other.
const AREAS = ['Downtown', 'Echo Park', 'Silver Lake', 'Hollywood', 'West Hollywood', 'Koreatown', 'Santa Monica', 'Venice', 'Culver City', 'Westwood', 'Pasadena', 'Glendale', 'Burbank', 'Long Beach', 'South Bay', 'San Fernando Valley', 'Elsewhere in LA', 'Outside LA'];
const place = v => { const a = text(v, 60, 'Area'); if (a && !AREAS.includes(a)) fail(400, 'Pick an area from the list'); return a; };
const words = v => (v || '').slice(0, 80).toLowerCase().split(/\s+/).filter(w => w.length > 1).slice(0, 6);
// Matches any word; more matching words rank higher. `column` is always a literal from this file.
const score = (column, list, first) => list.length ? list.map((_, i) => `(instr(lower(${column}), ?${first + i}) > 0)`).join(' + ') : '1';
const LAPSE = 14 * DAY, RETRY = 30 * DAY;
const FLIRTING = 'Flirting or romantic approach';
const tags = v => [...new Set(text(v, 200, 'Interests').toLowerCase().split(',').map(t => t.trim()).filter(Boolean))].slice(0, 10).join(',');

// Blocks apply in both directions. `col` is always a literal from this file.
const notBlocked = col => `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = ?1 AND b.blocked = ${col}) OR (b.blocked = ?1 AND b.blocker = ${col}))`;

async function throttle(db, key, limit, ms) {
  await db.prepare('DELETE FROM attempts WHERE created < ?').bind(Date.now() - DAY).run();
  const since = Date.now() - ms;
  const { n } = await db.prepare('SELECT COUNT(*) n FROM attempts WHERE key = ? AND created > ?').bind(key, since).first();
  if (n >= limit) fail(429, 'Too many tries. Wait a while and try again.');
  await db.prepare('INSERT INTO attempts VALUES (?, ?)').bind(key, Date.now()).run();
}

async function startSession(db, userId) {
  const token = random(32);
  await db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').bind(await sha(token), userId, Date.now() + 30 * DAY).run();
  return { 'set-cookie': `s=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${30 * 86400}` };
}

const TERMS = '2026-12-27'; // change when terms.html, privacy.html or risk.html change
// Without an API key the link goes to the Worker logs, so only the operator can see it.
async function sendVerification(env, db, origin, userId, email) {
  const token = random(32);
  await db.batch([
    db.prepare('DELETE FROM verifications WHERE user_id = ? OR expires < ?').bind(userId, Date.now()),
    db.prepare('INSERT INTO verifications VALUES (?, ?, ?)').bind(await sha(token), userId, Date.now() + DAY),
  ]);
  const link = `${origin}/#/verify/${token}`;
  if (!env.RESEND_API_KEY) return console.log(`Verification link for ${userId}: ${link}`);
  await mail(env, email, 'Confirm your email for Common People', `Confirm your email:\n\n${link}\n\nThe link works for 24 hours. If you did not sign up, ignore this.`);
}

async function mail(env, to, subject, body) {
  const res = await fetch(env.EMAIL_API_URL || 'https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text: body }),
  });
  if (!res.ok) console.error('Email send failed', res.status, await res.text());
}

const confirmed = user => user.verified || fail(403, 'Confirm your email first. The link is in your inbox.');
// Alerts carry no names, notes or handles: an inbox is not private.
async function alert(env, db, origin, userId, subject) {
  const to = await db.prepare('SELECT u.email FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.id = ? AND u.verified = 1 AND p.alerts = 1').bind(userId).first();
  if (!to || !env.RESEND_API_KEY) return;
  await mail(env, to.email, subject, `${subject}.\n\nOpen your inbox: ${origin}/#/inbox\n\nTurn these emails off under Me.`).catch(e => console.error(e));
}

const routes = [];
const on = (method, path, handler, open = false) => routes.push({ method, re: new RegExp(`^/api${path.replace(/:\w+/g, '([\\w-]+)')}$`), handler, open });

on('POST', '/register', async ({ db, body, ip, env, url }) => {
  await throttle(db, `reg:${ip}`, 10, DAY);
  const email = text(body.email, 200, 'Email', 3).toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Enter a valid email');
  const name = text(body.name, 30, 'Display name', 3);
  if (!/^[\w.-]+$/.test(name)) fail(400, 'Display name: letters, numbers, . _ - only');
  if (typeof body.password !== 'string' || body.password.length < 10 || body.password.length > 200) fail(400, 'Password needs 10 or more characters');
  if (body.adult !== true) fail(400, 'Confirm you are 18 or older and agree to keep it platonic');
  if (body.risk !== true) fail(400, 'Accept that you contact and meet people at your own risk');
  if (body.terms !== true) fail(400, 'Agree to the Terms and Privacy Policy');
  const id = random(12);
  try {
    await db.batch([
      db.prepare('INSERT INTO users (id, email, pass, risk_terms, created) VALUES (?, ?, ?, ?, ?)').bind(id, email, await hashPassword(body.password), TERMS, Date.now()),
      db.prepare('INSERT INTO profiles (user_id, name) VALUES (?, ?)').bind(id, name),
    ]);
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'That email or display name is taken');
    throw e;
  }
  // A mail outage must not lose the new account. The user can ask for another link.
  await sendVerification(env, db, url.origin, id, email).catch(e => console.error(e));
  return json({ ok: true }, 201, await startSession(db, id));
}, true);

on('POST', '/login', async ({ db, body, ip }) => {
  const email = text(body.email, 200, 'Email', 3).toLowerCase();
  await throttle(db, `login:${ip}:${email}`, 10, 15 * 60e3);
  const user = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  const password = text(body.password, 200, 'Password', 1);
  const salt = user?.pass.split(':')[0];
  // Hash even for unknown emails so timing does not reveal which accounts exist.
  const hashed = await hashPassword(body.password, salt);
  if (!user || !password || hashed !== user.pass) fail(401, 'Wrong email or password');
  if (user.suspended) fail(403, 'This account is suspended');
  return json({ ok: true }, 200, await startSession(db, user.id));
}, true);

on('GET', '/areas', async () => json(AREAS), true);

on('POST', '/verify', async ({ db, body }) => {
  const token = await sha(text(body.token, 64, 'Link', 64));
  const row = await db.prepare('SELECT user_id FROM verifications WHERE token = ? AND expires > ?').bind(token, Date.now()).first() || fail(400, 'That link has expired. Ask for a new one.');
  await db.batch([db.prepare('UPDATE users SET verified = 1 WHERE id = ?').bind(row.user_id), db.prepare('DELETE FROM verifications WHERE token = ?').bind(token)]);
  return json({ ok: true });
}, true);

on('POST', '/verify/resend', async ({ db, user, env, url }) => {
  if (user.verified) return json({ ok: true });
  await throttle(db, `verify:${user.id}`, 3, 60 * 60e3);
  await sendVerification(env, db, url.origin, user.id, user.email);
  return json({ ok: true });
});

on('POST', '/logout', async ({ db, token }) => {
  await db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
  return json({ ok: true }, 200, { 'set-cookie': 's=; HttpOnly; Secure; Path=/; Max-Age=0' });
});

on('GET', '/me', async ({ db, user }) => {
  const profile = await db.prepare('SELECT name, area, about, interests, show_area, discoverable, open_requests, alerts FROM profiles WHERE user_id = ?').bind(user.id).first();
  return json({ ...profile, email: user.email, verified: !!user.verified, admin: !!user.is_admin });
});

on('PUT', '/me', async ({ db, user, body }) => {
  platonic(body.about, body.interests);
  noContact(body.about, body.interests);
  await db.prepare('UPDATE profiles SET area = ?, about = ?, interests = ?, show_area = ?, discoverable = ?, open_requests = ?, alerts = ? WHERE user_id = ?')
    .bind(place(body.area), text(body.about, 500, 'About'), tags(body.interests), +!!body.show_area, +!!body.discoverable, +!!body.open_requests, +!!body.alerts, user.id).run();
  return json({ ok: true });
});

on('DELETE', '/me', async ({ db, user }) => {
  await db.prepare('DELETE FROM users WHERE id = ?').bind(user.id).run();
  return json({ ok: true });
});

const AD = `SELECT a.id, a.intent, a.title, a.body, a.tags, a.online, CASE WHEN p.show_area THEN a.area ELSE '' END area, p.name, p.user_id, a.user_id = ?1 mine
  FROM ads a JOIN profiles p ON p.user_id = a.user_id JOIN users u ON u.id = a.user_id
  WHERE a.removed = 0 AND u.suspended = 0 AND a.expires > ?2`;
// instr() rather than LIKE, so % and _ typed by a user are ordinary characters.
on('GET', '/ads', async ({ db, user, url }) => {
  const list = words(url.searchParams.get('q'));
  const intent = url.searchParams.get('intent') || '';
  const area = url.searchParams.get('area') || '';
  const hits = score("a.title || ' ' || a.body || ' ' || a.tags", list, 5);
  const { results } = await db.prepare(`${AD} AND ${notBlocked('a.user_id')}
    AND (?3 = '' OR a.intent = ?3)
    AND (?4 = '' OR a.online = 1 OR (p.show_area = 1 AND a.area = ?4))
    AND (${hits}) > 0
    ORDER BY (${hits}) DESC, a.created DESC LIMIT 60`).bind(user.id, Date.now(), intent, area, ...list).all();
  return json(results);
});

on('POST', '/ads', async ({ db, user, body }) => {
  confirmed(user);
  const { n } = await db.prepare('SELECT COUNT(*) n FROM ads WHERE user_id = ? AND removed = 0 AND expires > ?').bind(user.id, Date.now()).first();
  if (n >= 3) fail(429, 'You can have 3 live asks at once');
  await throttle(db, `ad:${user.id}`, 10, DAY);
  platonic(body.title, body.body, body.tags);
  noContact(body.title, body.body, body.tags);
  if (!['do', 'talk', 'hang'].includes(body.intent)) fail(400, 'Pick Do, Talk or Hang');
  const days = [7, 14, 30].includes(+body.days) ? +body.days : 14;
  const id = random(12);
  await db.prepare('INSERT INTO ads (id, user_id, intent, title, body, tags, area, online, expires, created) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(id, user.id, body.intent, text(body.title, 120, 'Your sentence', 8), text(body.body, 1000, 'Details'), tags(body.tags), place(body.area), +!!body.online, Date.now() + days * DAY, Date.now()).run();
  return json({ id }, 201);
});

on('DELETE', '/ads/:id', async ({ db, user, params }) => {
  const r = await db.prepare('UPDATE ads SET removed = 1 WHERE id = ? AND user_id = ?').bind(params[0], user.id).run();
  if (!r.meta.changes) fail(404, 'Not found');
  return json({ ok: true });
});

on('GET', '/people', async ({ db, user, url }) => {
  const list = words(url.searchParams.get('q'));
  const area = url.searchParams.get('area') || '';
  const hits = score("p.name || ' ' || p.about || ' ' || p.interests", list, 3);
  const { results } = await db.prepare(`SELECT p.user_id, p.name, p.about, p.interests, CASE WHEN p.show_area THEN p.area ELSE '' END area
    FROM profiles p JOIN users u ON u.id = p.user_id
    WHERE p.discoverable = 1 AND u.verified = 1 AND u.suspended = 0 AND p.user_id != ?1 AND ${notBlocked('p.user_id')}
    AND (?2 = '' OR (p.show_area = 1 AND p.area = ?2))
    AND (${hits}) > 0
    ORDER BY (${hits}) DESC, u.created DESC LIMIT 60`).bind(user.id, area, ...list).all();
  return json(results);
});

on('POST', '/requests', async ({ db, user, body, env, url }) => {
  confirmed(user);
  await throttle(db, `req:${user.id}`, 15, DAY);
  const note = text(body.note, 500, 'A short note', 10);
  const to = text(body.to, 40, 'Recipient', 1);
  if (to === user.id) fail(400, 'That is you');
  platonic(note);
  noContact(note);
  const contact = text(body.contact, 100, 'How to reach you', 3);
  const target = await db.prepare(`SELECT p.open_requests, p.discoverable FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ?2 AND u.suspended = 0 AND ${notBlocked('p.user_id')}`).bind(user.id, to).first();
  if (!target || !target.open_requests) fail(403, 'This person is not taking requests');
  let adId = null;
  if (body.ad) {
    const ad = await db.prepare('SELECT id FROM ads WHERE id = ? AND user_id = ? AND removed = 0 AND expires > ?').bind(String(body.ad), to, Date.now()).first();
    if (!ad) fail(404, 'That ask has ended');
    adId = ad.id;
  } else if (!target.discoverable) fail(403, 'This person is not taking requests');
  // Old unanswered or declined requests are cleared after a while. Both look the same to the sender.
  await db.prepare("DELETE FROM requests WHERE status != 'accepted' AND ((from_id = ?1 AND to_id = ?2 AND created < ?3) OR (from_id = ?2 AND to_id = ?1 AND status = 'pending' AND created < ?4))").bind(user.id, to, Date.now() - RETRY, Date.now() - LAPSE).run();
  try {
    await db.prepare('INSERT INTO requests (id, from_id, to_id, ad_id, note, created, from_contact) SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE NOT EXISTS (SELECT 1 FROM requests WHERE from_id = ?3 AND to_id = ?2)')
      .bind(random(12), user.id, to, adId, note, Date.now(), contact).run().then(r => { if (!r.meta.changes) fail(409, 'They already sent you a request. Check your inbox.'); });
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'You already sent this person a request');
    throw e;
  }
  await alert(env, db, url.origin, to, 'You have a new request on Common People');
  return json({ ok: true }, 201);
});

const THREAD = `SELECT r.id, r.note, r.status, r.to_id = ?1 incoming, p.name, p.user_id other, a.title ad, CASE WHEN r.status = 'accepted' THEN CASE WHEN r.from_id = ?1 THEN r.to_contact ELSE r.from_contact END END contact, CASE WHEN r.from_id = ?1 THEN r.met_from ELSE r.met_to END met_me, r.met_from AND r.met_to met_both, r.created
  FROM requests r JOIN profiles p ON p.user_id = CASE WHEN r.from_id = ?1 THEN r.to_id ELSE r.from_id END JOIN users u ON u.id = p.user_id LEFT JOIN ads a ON a.id = r.ad_id
  WHERE (r.from_id = ?1 OR r.to_id = ?1) AND u.suspended = 0 AND ${notBlocked('p.user_id')}`;
const thread = async (db, user, id) => (await db.prepare(`${THREAD} AND r.id = ?2`).bind(user.id, id).first()) || fail(404, 'Not found');

on('GET', '/requests', async ({ db, user }) => {
  const { results } = await db.prepare(`${THREAD} ORDER BY r.created DESC LIMIT 100`).bind(user.id).all();
  // A sender is never told they were declined: declined and ignored both end in "lapsed".
  return json(results.map(({ created, ...r }) => {
    const old = Date.now() - created > LAPSE;
    if (!r.incoming && r.status !== 'accepted') return { ...r, status: old ? 'lapsed' : 'pending' };
    return r.status === 'pending' && old ? { ...r, status: 'lapsed' } : r;
  }));
});

on('POST', '/requests/:id/:answer', async ({ db, user, params, body, env, url }) => {
  const [id, answer] = params;
  if (answer === 'met') return markMet({ db, user, params });
  if (!['accept', 'decline'].includes(answer)) fail(404, 'Not found');
  const t = await thread(db, user, id);
  if (!t.incoming || t.status !== 'pending') fail(403, 'Not allowed');
  if (answer === 'accept') confirmed(user);
  if (answer === 'accept' && Date.now() - t.created > LAPSE) fail(403, 'This request has expired');
  if (answer === 'accept') await db.prepare("UPDATE requests SET status = 'accepted', to_contact = ? WHERE id = ?").bind(text(body.contact, 100, 'How to reach you', 3), id).run();
  else await db.prepare("UPDATE requests SET status = 'declined', from_contact = '' WHERE id = ?").bind(id).run();
  if (answer === 'accept') await alert(env, db, url.origin, t.other, 'Your request was accepted on Common People');
  return json({ ok: true });
});

async function markMet({ db, user, params }) {
  const t = await thread(db, user, params[0]);
  if (t.status !== 'accepted') fail(403, 'Not connected yet');
  await db.prepare(`UPDATE requests SET ${t.incoming ? 'met_to' : 'met_from'} = 1 WHERE id = ?`).bind(t.id).run();
  return json({ ok: true });
}

on('POST', '/block', async ({ db, user, body }) => {
  const target = text(body.user, 40, 'User', 1);
  if (target === user.id) fail(400, 'That is you');
  if (!(await db.prepare('SELECT 1 FROM users WHERE id = ?').bind(target).first())) fail(404, 'Not found');
  await db.prepare('INSERT OR IGNORE INTO blocks VALUES (?, ?)').bind(user.id, target).run();
  return json({ ok: true });
});

// The server copies the reported content, so a reporter cannot invent it and moderators see only that item.
on('POST', '/report', async ({ db, user, body }) => {
  await throttle(db, `report:${user.id}`, 20, DAY);
  const reason = text(body.reason, 500, 'Reason', 3);
  let target, content, adId = null;
  if (body.ad) {
    const a = await db.prepare('SELECT * FROM ads WHERE id = ?').bind(String(body.ad)).first() || fail(404, 'Not found');
    [target, content, adId] = [a.user_id, `Ask: ${a.title}\n${a.body}`, a.id];
  } else if (body.request) {
    const t = await thread(db, user, String(body.request));
    if (!t.incoming) fail(403, 'Not allowed');
    [target, content] = [t.other, `Request note: ${t.note}`];
  } else {
    const p = await db.prepare('SELECT * FROM profiles WHERE user_id = ?').bind(String(body.user)).first() || fail(404, 'Not found');
    [target, content] = [p.user_id, `Profile: ${p.name}\n${p.about}`];
  }
  await db.prepare('INSERT INTO reports (id, reporter, target, ad_id, reason, content, created) VALUES (?,?,?,?,?,?,?)').bind(random(12), user.id, target, adId, reason, content, Date.now()).run();
  return json({ ok: true }, 201);
});

const admin = user => user.is_admin || fail(404, 'Not found');

on('GET', '/admin/reports', async ({ db, user }) => {
  admin(user);
  const { results } = await db.prepare("SELECT r.id, r.reason, r.content, r.ad_id, r.created, p.name target, u.suspended, (SELECT COUNT(*) FROM reports x WHERE x.target = r.target AND x.status IN ('strike','remove')) strikes FROM reports r LEFT JOIN profiles p ON p.user_id = r.target LEFT JOIN users u ON u.id = r.target WHERE r.status = 'open' ORDER BY r.reason = ? DESC, r.created LIMIT 100").bind(FLIRTING).all();
  const stats = await db.prepare(`SELECT (SELECT COUNT(*) FROM users) users, (SELECT COUNT(*) FROM ads WHERE removed = 0 AND expires > ?) live_asks,
    (SELECT COUNT(*) FROM requests) requests, (SELECT COUNT(*) FROM requests WHERE status = 'accepted') accepted, (SELECT COUNT(*) FROM requests WHERE met_from AND met_to) connections`).bind(Date.now()).first();
  return json({ reports: results, stats });
});

on('POST', '/admin/reports/:id', async ({ db, user, params, body }) => {
  admin(user);
  const action = body.action;
  if (!['dismiss', 'strike', 'remove', 'suspend'].includes(action)) fail(400, 'Unknown action');
  const note = text(body.note, 500, 'A reason', action === 'dismiss' ? 0 : 3);
  const report = await db.prepare("SELECT * FROM reports WHERE id = ? AND status = 'open'").bind(params[0]).first() || fail(404, 'Not found');
  const work = [
    db.prepare('UPDATE reports SET status = ? WHERE id = ?').bind(action, report.id),
    db.prepare('INSERT INTO moderation_actions (report_id, admin_id, action, note, created) VALUES (?,?,?,?,?)').bind(report.id, user.id, action, note, Date.now()),
  ];
  if (action === 'remove') {
    if (!report.ad_id) fail(400, 'Only asks can be removed. Dismiss or suspend.');
    work.push(db.prepare('UPDATE ads SET removed = 1 WHERE id = ?').bind(report.ad_id));
  }
  // A third upheld report suspends the account.
  const { n } = await db.prepare("SELECT COUNT(*) n FROM reports WHERE target = ? AND status IN ('strike','remove')").bind(report.target).first();
  if (action === 'suspend' || ((action === 'strike' || action === 'remove') && n >= 2)) work.push(db.prepare('UPDATE users SET suspended = 1 WHERE id = ?').bind(report.target), db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(report.target));
  await db.batch(work);
  return json({ ok: true });
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      for (const route of routes) {
        const match = url.pathname.match(route.re);
        if (!match || route.method !== request.method) continue;
        const db = env.DB;
        let body = {};
        if (request.method !== 'GET') {
          // Cross-site pages cannot send a same-origin Origin header.
          if (request.headers.get('origin') !== url.origin) fail(403, 'Bad origin');
          const raw = await request.text();
          if (raw.length > 10000) fail(413, 'Too large');
          try { body = JSON.parse(raw || '{}') || {}; } catch { fail(400, 'Bad JSON'); }
        }
        const cookie = request.headers.get('cookie')?.match(/(?:^|; )s=([a-f0-9]{64})/)?.[1];
        const token = cookie ? await sha(cookie) : null;
        const user = token && await db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ? AND u.suspended = 0').bind(token, Date.now()).first();
        if (!route.open && !user) fail(401, 'Sign in first');
        return await route.handler({ env, db, body, url, user, token, params: match.slice(1), ip: request.headers.get('cf-connecting-ip') || 'local' });
      }
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      if (!e.status) console.error(e);
      return json({ error: e.status ? e.message : 'Something went wrong' }, e.status || 500);
    }
  },
};
