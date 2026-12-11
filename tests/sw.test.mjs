// The service worker (sw.js), run alone in a sandbox with a fake Cache Storage and a fake network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import vm from 'node:vm';

const CODE = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://finance.example.test';
const PREFIX = 'finance-manager-';

// stores: cache name -> Map(absolute URL -> Response). network(url) -> Response, or throws when offline.
function loadWorker({network, stores = new Map()}) {
  const abs = (r) => new URL(typeof r === 'string' ? r : r.url, ORIGIN + '/').href;
  const bare = (u) => u.split('?')[0];
  const find = (map, req, o) => {
    for (const [k, r] of map) if (o && o.ignoreSearch ? bare(k) === bare(abs(req)) : k === abs(req)) return r.clone();
  };
  const open = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const map = stores.get(name);
    return {
      addAll: async (list) => { for (const r of list) map.set(abs(r), await network(abs(r))); },
      put: async (req, r) => { map.set(abs(req), r); },
      match: async (req, o) => find(map, req, o)
    };
  };
  const on = {};
  const self = {
    location: {origin: ORIGIN}, clients: {claim: async () => {}}, skipWaiting: async () => {},
    addEventListener: (type, fn) => { on[type] = fn; }
  };
  const caches = {
    open: async (n) => open(n),
    keys: async () => [...stores.keys()],
    delete: async (n) => stores.delete(n),
    match: async (req, o) => { for (const m of stores.values()) { const r = find(m, req, o); if (r) return r; } }
  };
  // The worker writes relative URLs; Node's Request only takes absolute ones
  const Request = class extends globalThis.Request { constructor(u, o) { super(new URL(u, ORIGIN + '/'), o); } };
  vm.runInNewContext(CODE, {self, caches, URL, Request, Response, Promise, fetch: async (r) => network(abs(r))});
  const settle = () => new Promise((r) => setTimeout(r, 5));
  return {
    stores,
    async lifecycle(type) { const jobs = []; on[type]({waitUntil: (p) => jobs.push(p)}); await Promise.all(jobs); await settle(); },
    async get(path, mode = 'no-cors') {
      let answer;
      on.fetch({request: {url: ORIGIN + path, method: 'GET', mode}, respondWith: (p) => { answer = p; }, waitUntil: () => {}});
      const r = await answer;
      await settle();
      return r;
    }
  };
}

const online = (url) => new Response('file ' + new URL(url).pathname);
const offline = () => { throw new TypeError('Failed to fetch'); };
const stored = (stores) => [...stores].filter(([n]) => n.startsWith(PREFIX)).flatMap(([, m]) => [...m.keys()]);

test('offline after the first visit, entry.js and d3 are served from the cache', async () => {
  let net = online;
  const sw = loadWorker({network: (u) => net(u)});
  await sw.lifecycle('install');
  net = offline;
  assert.equal(await (await sw.get('/entry.js')).text(), 'file /entry.js');
  assert.equal(await (await sw.get('/vendor/d3-7.9.0.min.js')).text(), 'file /vendor/d3-7.9.0.min.js');
});

test('everything precached exists in the repo', async () => {
  const sw = loadWorker({network: online});
  await sw.lifecycle('install');
  const paths = stored(sw.stores).map((u) => new URL(u).pathname.slice(1) || 'index.html');
  assert.ok(paths.length > 0);
  assert.deepEqual(paths.filter((p) => !existsSync(new URL('../' + p, import.meta.url))), []);
});

test('a 503 is passed through but never stored over the good copy', async () => {
  let net = online;
  const sw = loadWorker({network: (u) => net(u)});
  await sw.lifecycle('install');
  net = () => new Response('error page', {status: 503});
  assert.equal((await sw.get('/index.html', 'navigate')).status, 503);
  net = offline;
  assert.equal(await (await sw.get('/index.html', 'navigate')).text(), 'file /index.html');
});

test('a good answer is stored for later', async () => {
  let net = online;
  const sw = loadWorker({network: (u) => net(u)});
  await sw.get('/extra.js');
  net = offline;
  assert.equal(await (await sw.get('/extra.js')).text(), 'file /extra.js');
});

test('offline, an unknown page opens the app but an unknown script does not get HTML', async () => {
  let net = online;
  const sw = loadWorker({network: (u) => net(u)});
  await sw.lifecycle('install');
  net = offline;
  assert.equal(await (await sw.get('/somewhere', 'navigate')).text(), 'file /');
  assert.equal((await sw.get('/missing.js')).type, 'error');
});

test('activating removes only this app\'s old caches', async () => {
  const stores = new Map([['finance-manager-v1', new Map()], ['other-app-v1', new Map()]]);
  const sw = loadWorker({network: online, stores});
  await sw.lifecycle('install');
  await sw.lifecycle('activate');
  const names = [...stores.keys()];
  assert.ok(!names.includes('finance-manager-v1'), 'the old version is gone');
  assert.ok(names.includes('other-app-v1'), 'another app on the same origin keeps its cache');
  assert.equal(names.filter((n) => n.startsWith(PREFIX)).length, 1, 'the current version stays');
});
