const app = document.getElementById('app'), nav = document.getElementById('nav'), toast = document.getElementById('toast');
let me = null, areas = [];
const areaSelect = (label, value, any) => el('select', { name: 'area', class: 'grow', 'aria-label': label }, el('option', { value: '' }, any), areas.map(a => el('option', { value: a, selected: a === value }, a)));

// All user text goes in as text nodes, never as HTML.
function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) node[k] = v;
    else if (v === true) node.setAttribute(k, '');
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  node.append(...kids.flat().filter(k => k != null && k !== false));
  return node;
}
const say = msg => { toast.textContent = msg; clearTimeout(say.t); say.t = setTimeout(() => (toast.textContent = ''), 4000); };
async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') { me = null; location.hash = '#/join'; }
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
const run = fn => async e => { e?.preventDefault(); try { await fn(e); } catch (err) { say(err.message); } };
const field = (label, name, attrs = {}) => el('label', {}, label, attrs.rows ? el('textarea', { name, ...attrs }, attrs.value || '') : el('input', { name, ...attrs }));
const check = (label, name, checked) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name, checked }), label);
const form = (submit, ...kids) => el('form', { onsubmit: run(e => { const f = e.target; const d = Object.fromEntries(new FormData(f)); f.querySelectorAll('[type=checkbox]').forEach(c => (d[c.name] = c.checked)); return submit(d, f); }) }, ...kids);
const show = (...kids) => app.replaceChildren(...kids.flat());
const names = { do: 'Do', talk: 'Talk', hang: 'Hang' };

const report = what => run(async () => { const reason = prompt('What is wrong? A moderator will read this.'); if (reason) { await api('/report', 'POST', { ...what, reason }); say('Report sent'); } });
const flirting = what => el('button', { class: 'link', onclick: run(async e => { const button = e.target; await api('/report', 'POST', { ...what, reason: 'Flirting or romantic approach' }); button.textContent = 'Reported. Thank you.'; button.disabled = true; }) }, 'This is flirting');
const block = id => run(async () => { if (confirm('Block this person? You will not see each other again.')) { await api('/block', 'POST', { user: id }); say('Blocked'); location.hash = '#/'; route(); } });

function requestForm(to, ad) {
  // Say so before they type, not after they press Send.
  if (!me.verified) return el('p', { class: 'mute' }, 'Confirm your email to send a request.');
  return el('details', {}, el('summary', { class: 'btn', style: null }, 'Send a request'),
    form(async (d, f) => { await api('/requests', 'POST', { to, ad, note: d.note, contact: d.contact }); f.parentElement.replaceWith(el('p', { class: 'pill hang' }, 'Request sent')); },
      field('Why would you be a good match?', 'note', { rows: 3, required: true, minlength: 10, maxlength: 500 }),
      field('How can they reach you? Shared only if they accept.', 'contact', { required: true, minlength: 3, maxlength: 100, placeholder: 'e.g. Signal or Instagram handle' }),
      el('p', { class: 'mute' }, 'You contact people at your own risk. We do not run background checks.'),
      el('button', {}, 'Send')));
}

function adCard(a, reload) {
  return el('article', { class: 'card' },
    el('div', { class: 'row' }, el('span', { class: `pill ${a.intent}` }, names[a.intent]), el('span', { class: 'mute' }, [a.area, a.online ? 'online ok' : ''].filter(Boolean).join(' · '))),
    el('h2', {}, a.title), a.body && el('p', {}, a.body),
    el('p', { class: 'mute' }, a.name, a.tags ? ' · ' + a.tags.split(',').join(', ') : ''),
    a.mine
      ? el('button', { class: 'ghost', onclick: run(async () => { await api('/ads/' + a.id, 'DELETE'); await reload(); }) }, 'End this ask')
      : [requestForm(a.user_id, a.id), el('div', { class: 'row' }, el('button', { class: 'link', onclick: report({ ad: a.id }) }, 'Report'), flirting({ ad: a.id }), el('button', { class: 'link', onclick: block(a.user_id) }, 'Block'))]);
}
function personCard(p) {
  return el('article', { class: 'card' }, el('h2', {}, p.name), el('p', { class: 'mute' }, [p.area, p.interests.split(',').join(', ')].filter(Boolean).join(' · ')), p.about && el('p', {}, p.about),
    requestForm(p.user_id), el('div', { class: 'row' }, el('button', { class: 'link', onclick: report({ user: p.user_id }) }, 'Report'), flirting({ user: p.user_id }), el('button', { class: 'link', onclick: block(p.user_id) }, 'Block')));
}

const views = {
  verify(token) {
    app.className = 'narrow';
    // A button, so that mail scanners opening the link do not confirm the address.
    show(el('h1', {}, 'Confirm your email'), el('button', { onclick: run(async () => { await api('/verify', 'POST', { token }); me = null; say('Email confirmed'); location.hash = '#/'; }) }, 'Confirm'));
  },
  join() {
    app.className = 'narrow';
    let login = false;
    const draw = () => show(
      el('h1', {}, 'Meet people. Nobody’s hitting on you.'),
      el('p', { class: 'mute' }, 'Find your kind of person, one to one. No dating, no flirting. Your email is never shown.'),
      form(async d => { await api(login ? '/login' : '/register', 'POST', d); me = await api('/me'); location.hash = login ? '#/' : '#/me'; },
        !login && field('Display name', 'name', { required: true, minlength: 3, maxlength: 30, autocomplete: 'nickname' }),
        field('Email', 'email', { type: 'email', required: true, autocomplete: 'email' }),
        field('Password', 'password', { type: 'password', required: true, minlength: login ? 1 : 10, autocomplete: login ? 'current-password' : 'new-password' }),
        !login && check("I'm 18 or older, and I won't use this to flirt, date or sell sex", 'adult', false),
        !login && check('I contact and meet people at my own risk. Common People does not run background checks.', 'risk', false),
        !login && el('a', { href: '/risk.html', target: '_blank' }, 'Read the risks and rules'),
        !login && check('I agree to the Terms and Privacy Policy', 'terms', false),
        !login && el('div', { class: 'row' }, el('a', { href: '/terms.html', target: '_blank' }, 'Terms'), el('a', { href: '/privacy.html', target: '_blank' }, 'Privacy')),
        el('button', {}, login ? 'Sign in' : 'Create account')),
      el('button', { class: 'link', onclick: () => { login = !login; draw(); } }, login ? 'New here? Create an account' : 'Already joined? Sign in'));
    draw();
  },
  async discover() {
    let tab = 'ads', intent = '', q = '', area = '';
    const list = el('div', { class: 'grid' });
    const load = async () => {
      const items = await api(`/${tab}?${new URLSearchParams({ q, intent, area })}`);
      list.replaceChildren(...(items.length ? items.map(i => (tab === 'ads' ? adCard(i, load) : personCard(i))) : [el('div', { class: 'card' }, el('h2', {}, 'Nobody yet.'), el('p', {}, 'Widen your search, or be the first to post.'), el('a', { href: '#/post' }, 'Post an ask'))]));
    };
    const toggle = el('button', { class: 'ghost', onclick: run(async () => { tab = tab === 'ads' ? 'people' : 'ads'; toggle.textContent = tab === 'ads' ? 'Show people' : 'Show asks'; await load(); }) }, 'Show people');
    show(el('h1', {}, 'Discover'),
      form(async d => { ({ q, intent, area } = d); await load(); },
        el('div', { class: 'row' },
          el('input', { class: 'grow', name: 'q', placeholder: 'Interests or activities', 'aria-label': 'Search' }),
          areaSelect('Area', '', 'Any area'),
          el('select', { class: 'grow', name: 'intent', 'aria-label': 'Intent' }, el('option', { value: '' }, 'Any intent'), Object.entries(names).map(([v, n]) => el('option', { value: v }, n))),
          el('button', {}, 'Search'), toggle)),
      list);
    await load();
  },
  post() {
    app.className = 'narrow';
    if (!me.verified) return show(el('h1', {}, 'Confirm your email first.'), el('p', {}, 'Open the link we sent you, then come back and post.'));
    show(el('h1', {}, 'Finish the sentence.'),
      form(async d => { await api('/ads', 'POST', d); say('Your ask is live'); location.hash = '#/'; },
        el('label', {}, 'Intent', el('select', { name: 'intent' }, Object.entries(names).map(([v, n]) => el('option', { value: v }, n)))),
        field('Your sentence', 'title', { value: 'I want to ', required: true, minlength: 8, maxlength: 120 }),
        field('Who are you hoping to meet?', 'body', { rows: 4, maxlength: 1000 }),
        field('Interests, comma separated', 'tags', { maxlength: 200 }),
        el('label', {}, 'General area', areaSelect('General area', me.area, 'Choose an area')),
        check('Online is fine too', 'online', false),
        el('label', {}, 'Stays live', el('select', { name: 'days' }, [14, 7, 30].map(n => el('option', { value: n }, `${n} days`)))),
        el('button', {}, 'Publish ask')));
  },
  async inbox() {
    app.className = 'narrow';
    const rows = await api('/requests');
    const act = (r, a, body) => run(async () => { await api(`/requests/${r.id}/${a}`, 'POST', body); await route(); });
    const safety = (what) => el('div', { class: 'row' }, el('button', { class: 'link', onclick: report(what) }, 'Report'), flirting(what));
    const card = r => el('article', { class: 'card' },
      el('h2', {}, r.name), r.ad && el('p', { class: 'mute' }, r.ad), el('p', {}, r.note),
      r.status === 'accepted' ? [
        el('p', { class: 'pill hang' }, `Reach ${r.name}: ${r.contact}`),
        r.met_both ? el('p', {}, 'You both confirmed you connected.')
          : r.met_me ? el('p', { class: 'mute' }, 'Saved. It counts once they confirm too.')
          : el('button', { class: 'ghost', onclick: act(r, 'met') }, 'We met or talked'),
        safety(r.incoming ? { request: r.id } : { user: r.other })]
      : r.incoming && r.status === 'pending' ? [
        form(async d => { await api(`/requests/${r.id}/accept`, 'POST', d); await route(); },
          field('How can they reach you?', 'contact', { required: true, minlength: 3, maxlength: 100, placeholder: 'e.g. Signal or Instagram handle' }),
          el('p', { class: 'mute' }, 'Accepting is your choice and at your own risk. Meet in public first.'),
          el('button', {}, 'Accept and swap contacts')),
        el('button', { class: 'ghost', onclick: act(r, 'decline') }, 'Decline'),
        safety({ request: r.id })]
      : el('p', { class: 'mute' }, r.status === 'declined' ? 'Declined' : r.status === 'lapsed' ? (r.incoming ? 'Expired' : 'No reply') : 'Waiting for a reply'),
      el('button', { class: 'link', onclick: block(r.other) }, 'Block'));
    show(el('h1', {}, 'Inbox'), rows.length ? rows.map(card) : el('p', {}, 'No requests yet.'));
  },
  async me() {
    app.className = 'narrow';
    me = await api('/me');
    show(el('h1', {}, me.name), el('p', { class: 'mute' }, me.email + ' · only you see this'),
      el('div', { class: 'row' }, el('a', { href: '/terms.html' }, 'Terms'), el('a', { href: '/privacy.html' }, 'Privacy'), el('a', { href: '/risk.html' }, 'Risks and rules')),
      form(async d => { await api('/me', 'PUT', d); me = await api('/me'); say('Saved'); },
        el('label', {}, 'General area', areaSelect('General area', me.area, 'Choose an area')),
        field('Interests, comma separated', 'interests', { value: me.interests, maxlength: 200 }),
        field('About you', 'about', { rows: 4, value: me.about, maxlength: 500 }),
        check('Show my area', 'show_area', !!me.show_area),
        check('Show me under People', 'discoverable', !!me.discoverable),
        check('Accept new requests', 'open_requests', !!me.open_requests),
        check('Email me about requests', 'alerts', !!me.alerts),
        el('button', {}, 'Save profile')),
      me.admin && el('a', { href: '#/admin' }, 'Moderation'),
      el('button', { class: 'ghost', onclick: run(async () => { await api('/logout', 'POST'); me = null; location.hash = '#/join'; }) }, 'Sign out'),
      el('button', { class: 'link', onclick: run(async () => { if (confirm('Delete your account, asks and requests? This cannot be undone.')) { await api('/me', 'DELETE'); me = null; location.hash = '#/join'; } }) }, 'Delete account'));
  },
  async admin() {
    const { reports, stats } = await api('/admin/reports');
    const act = (r, action, note) => run(async () => { await api('/admin/reports/' + r.id, 'POST', { action, note: note.value }); await route(); });
    show(el('h1', {}, 'Moderation'),
      el('div', { class: 'grid' }, Object.entries(stats).map(([k, v]) => el('div', { class: 'card' }, el('span', { class: 'mute' }, k.replace('_', ' ')), el('h2', {}, String(v))))),
      reports.length ? reports.map(r => { const note = el('input', { 'aria-label': 'Reason for action', placeholder: 'Reason for action' });
        return el('article', { class: 'card' }, el('h2', {}, r.reason), el('p', { class: 'mute' }, `${r.target || 'deleted account'} · ${r.strikes} earlier strikes`), el('p', { style: null }, r.content), note,
          el('div', { class: 'row' }, el('button', { class: 'ghost', onclick: act(r, 'dismiss', note) }, 'Dismiss'), el('button', { class: 'ghost', onclick: act(r, 'strike', note) }, 'Add strike'), r.ad_id && el('button', { class: 'ghost', onclick: act(r, 'remove', note) }, 'Remove ask'), el('button', { class: 'danger', onclick: act(r, 'suspend', note) }, 'Suspend account'))); })
        : el('p', {}, 'Queue is clear.'));
  },
};

async function route() {
  app.className = '';
  let [, page = '', id] = location.hash.split('/');
  if (!me && page !== 'join' && page !== 'verify') { try { me = await api('/me'); } catch { page = 'join'; } }
  if (!areas.length) areas = await api('/areas').catch(() => []);
  const view = views[page || 'discover'] || views.discover;
  nav.hidden = page === 'join' || page === 'verify';
  nav.replaceChildren(...[['', 'Discover'], ['inbox', 'Inbox'], ['post', '+ Post'], ['me', 'Me']].map(([p, label]) => el('a', { href: '#/' + p, 'aria-current': p === page && 'page', onclick: () => { if (location.hash === '#/' + p) route(); } }, label)));
  try { await view(id); } catch (e) { say(e.message); }
  if (me && !me.verified && !nav.hidden) app.prepend(el('div', { class: 'card' }, el('strong', {}, 'Confirm your email to post or connect.'), el('button', { class: 'ghost', onclick: run(async () => { await api('/verify/resend', 'POST'); say('Sent. Check your inbox.'); }) }, 'Send the link again')));
}
addEventListener('hashchange', route);
route();
