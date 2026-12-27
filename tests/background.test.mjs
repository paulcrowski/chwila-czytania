import assert from 'node:assert/strict';
import { readSites, portalUrl, newSession, readLimits, readWaitSeconds, sessionState, remainingTime } from '../model.mjs';
import { makeBook } from '../book.mjs';

const sites = readSites({ block: 'wyborcza.pl', short: 'https://www.onet.pl/sport\nexample.com', long: 'gazeta.pl' });
assert.deepEqual(sites.short, ['onet.pl', 'example.com']);
assert.deepEqual(readLimits({ short: '1', long: 1440 }), { short: 1, long: 1440, group3: 20, group4: 30 });
for (const short of [0, 1441, '', '1.5', 'abc']) {
  assert.throws(() => readLimits({ short, long: 15 }), /pełną liczbę/);
}
assert.throws(() => readSites({ block: 'onet.pl', short: 'sport.onet.pl', long: '' }), /występuje/);
assert.equal(portalUrl('https://sport.onet.pl/a?q=x&v=y', 'onet.pl'), 'https://sport.onet.pl/a?q=x&v=y');
assert.equal(portalUrl('https://onet.pl.bad.test/', 'onet.pl'), 'https://onet.pl/');
const book = makeBook('Czytanie.txt', 'Raz\n\nDwa ' + 'słowo '.repeat(179));
assert.equal(book.title, 'Czytanie');
assert.equal(book.pages.length, 2);
assert.ok(book.pages[0].startsWith('Raz\n\nDwa'));
assert.equal(book.pages[1], 'słowo');
assert.throws(() => makeBook('Pusty.txt', '   '), /pusty/);
const nearMidnight = new Date(2026, 10, 19, 23, 57).getTime();
assert.equal(remainingTime(newSession('long', nearMidnight), nearMidnight), 15 * 60_000);
assert.equal(sessionState(newSession('long', nearMidnight), +new Date(2026, 10, 20)), 'ready');

function event() {
  return { addListener(fn) { this.fn = fn; } };
}
function storage() {
  const data = {};
  return {
    async get(keys) {
      return Object.fromEntries([keys].flat().map(key => [key, structuredClone(data[key])]));
    },
    async set(values) { Object.assign(data, structuredClone(values)); },
    async clear() { for (const key of Object.keys(data)) delete data[key]; },
    async remove(keys) { for (const key of [keys].flat()) delete data[key]; },
  };
}
let dynamic = [];
let temporary = [];
let badge = "";
let permissions = true;
const requested = [];
let nextAllowed = false;
const tabs = new Map([
  [1, 'https://wykop.pl/wpis/123'],
  [2, 'https://wykop.pl.example.net/'],
  [3, 'https://allowed.example.org/'],
]);
const alarms = new Map();
let activeTab = 1;
let focused = true;
let idle = 'active';
const getURL = path => 'chrome-extension://test/' + path;
globalThis.chrome = {
  permissions: { async contains(details) { requested.push(details); return nextAllowed; } },
  runtime: { id: 'test', getURL, onInstalled: event(), onStartup: event(), onMessage: event() },
  action: {
    async setBadgeText({ text }) { badge = text; },
    async setBadgeBackgroundColor() {},
    async setTitle() {},
  },
  storage: { local: storage(), session: storage(), onChanged: event() },
  windows: {
    onFocusChanged: event(), WINDOW_ID_NONE: -1,
    async getLastFocused() { return { id: 1, focused }; },
  },
  idle: {
    onStateChanged: event(), setDetectionInterval(seconds) { assert.equal(seconds, 60); },
    async queryState(seconds) { assert.equal(seconds, 60); return idle; },
  },
  tabs: {
    onRemoved: event(), onUpdated: event(), onActivated: event(), onReplaced: event(),
    async query({ active } = {}) {
      if (active) return tabs.has(activeTab) ? [await this.get(activeTab)] : [];
      return Promise.all(Array.from(tabs.keys(), id => this.get(id)));
    },
    async get(id) {
      if (!tabs.has(id)) throw new Error('No tab');
      const value = tabs.get(id);
      return { id, active: activeTab === id, ...(typeof value === 'string' ? { url: permissions ? value : undefined } : value) };
    },
    async update(id, { url }) { tabs.set(id, url); },
  },
  alarms: {
    onAlarm: event(),
    async create(name, props) { alarms.set(name, props.when); },
    async get(name) { if (alarms.has(name)) return { scheduledTime: alarms.get(name) }; },
    async clear(name) { return alarms.delete(name); },
  },
  declarativeNetRequest: {
    async getDynamicRules() { return dynamic; },
    async getSessionRules() { return temporary; },
    async updateDynamicRules({ removeRuleIds, addRules }) {
      dynamic = dynamic.filter(rule => !removeRuleIds.includes(rule.id)).concat(addRules);
    },
    async updateSessionRules({ removeRuleIds, addRules }) {
      temporary = temporary.filter(rule => !removeRuleIds.includes(rule.id)).concat(addRules);
    },
  },
};
let now = +new Date(2026, 10, 19, 9, 0);
Date.now = () => now;
await import('../background.js');
function send(message, path, id = 1, documentId) {
  return new Promise(resolve => {
    assert.equal(chrome.runtime.onMessage.fn(message, { id: 'test', url: getURL(path), tab: { id }, documentId }, resolve), true);
  });
}

const configured = { block: ['wykop.pl'], short: ['onet.pl'], long: ['gazeta.pl'] };
assert.deepEqual(await send({ type: 'save-sites', sites: configured }, 'options.html'), {});
assert.equal(tabs.get(1), getURL('reader.html?site=wykop.pl#https://wykop.pl/wpis/123'), 'A Wykop tab already open when the rule is saved must go to the reader');
assert.equal(tabs.get(2), 'https://wykop.pl.example.net/');
assert.equal(tabs.get(3), 'https://allowed.example.org/');

const updateUrl = (id, url, change = { url }) => {
  tabs.set(id, url);
  chrome.tabs.onUpdated.fn(id, change, { id, active: id === activeTab, url });
};
const flush = () => send({ type: 'show' }, 'reader.html?site=wykop.pl', 99);
updateUrl(1, 'https://www.wykop.pl/link/123');
await flush();
assert.equal(tabs.get(1), getURL('reader.html?site=wykop.pl#https://www.wykop.pl/link/123'));

updateUrl(1, 'https://wykop.pl/wpis/cached', { status: 'complete' });
await flush();
assert.equal(tabs.get(1), getURL('reader.html?site=wykop.pl#https://wykop.pl/wpis/cached'));

tabs.set(1, { url: 'https://wykop.pl/wpis/old', pendingUrl: 'https://allowed.example.org/' });
chrome.tabs.onActivated.fn({ tabId: 1 });
await flush();
assert.equal(tabs.get(1).pendingUrl, 'https://allowed.example.org/');

const onet = 'reader.html?site=onet.pl#https://onet.pl/';
assert.equal((await send({ type: 'show' }, onet, 4)).readyAt, now + 30_000);
now += 30_000;
assert.equal((await send({ type: 'enter' }, onet, 4)).url, 'https://onet.pl/');
activeTab = 4;
updateUrl(4, 'https://onet.pl/');
await flush();
assert.equal(tabs.get(4), 'https://onet.pl/', 'A running timed session must still allow the site');
for (let tick = 0; tick < 20; tick++) {
  now += 30_000;
  chrome.alarms.onAlarm.fn({ name: 'session-badge' });
  await flush();
}
updateUrl(4, 'https://onet.pl/nowa');
await flush();
assert.equal(tabs.get(4), getURL('reader.html?site=onet.pl#https://onet.pl/nowa'));

permissions = false;
tabs.set(1, 'https://wykop.pl/');
chrome.tabs.onActivated.fn({ tabId: 1 });
await flush();
assert.equal(tabs.get(1), 'https://wykop.pl/', 'A site whose URL is withheld cannot be inspected');
permissions = true;
chrome.tabs.onActivated.fn({ tabId: 1 });
await flush();
assert.equal(tabs.get(1), getURL('reader.html?site=wykop.pl#https://wykop.pl/'));
tabs.set(1, 'https://wykop.pl/wpis/restored');
chrome.runtime.onStartup.fn();
await flush();
assert.equal(tabs.get(1), getURL('reader.html?site=wykop.pl#https://wykop.pl/wpis/restored'));
console.log('PASS — existing Wykop tab, cached navigation, subdomains, active timed access and expiry');

const popup = 'popup.html';
const popupRule = { type: 'add-current-site', domain: 'example.org', group: 'block' };
const stale = await chrome.storage.local.get(['sites', 'limits']);
assert.match((await send(popupRule, popup)).error, /nie przyznał/);
assert.deepEqual((await chrome.storage.local.get(['sites'])).sites, stale.sites);
nextAllowed = true;
const added = await send(popupRule, popup);
assert.deepEqual(added, { group: 'block', active: false });
assert.deepEqual(requested.at(-1).origins, ['http://*.example.org/*', 'https://*.example.org/*']);
assert.equal(tabs.get(3), getURL('reader.html?site=example.org#https://allowed.example.org/'));
const afterAdd = await chrome.storage.local.get(['sites']);
assert.deepEqual(afterAdd.sites.block, ['wykop.pl', 'example.org']);
assert.match((await send({ type: 'save-sites', sites: stale.sites, limits: stale.limits, expectedSites: stale.sites, expectedLimits: stale.limits }, 'options.html')).error, /innym oknie/);
assert.deepEqual((await chrome.storage.local.get(['sites'])).sites.block, ['wykop.pl', 'example.org']);
assert.match((await send({ ...popupRule, domain: 'sub.wykop.pl' }, popup)).error, /występuje już/);
assert.match((await send({ ...popupRule, group: 'other' }, popup)).error, /poprawną/);
assert.deepEqual(await send({ ...popupRule, group: 'long' }, popup), { group: 'long', active: false });
const moved = (await chrome.storage.local.get(['sites'])).sites;
assert.deepEqual(moved.block, ['wykop.pl']);
assert.deepEqual(moved.long, ['gazeta.pl', 'example.org']);
assert.deepEqual(await send({ type: 'save-sites', sites: moved, limits: stale.limits, expectedSites: moved, expectedLimits: stale.limits }, 'options.html'), {});
console.log('PASS — scoped permission, append and move, immediate block, overlap validation, stale options protection');

const timed = 'reader.html?site=example.org#https://example.org/wpis/12';
assert.equal((await chrome.storage.local.get(['waitSeconds'])).waitSeconds, 30);
for (const invalid of ['', '-1', '0.5', '99x', Infinity, 10 ** 30]) {
  assert.throws(() => readWaitSeconds(invalid), /pełną liczbę sekund/);
}
let previousWait = 30;
for (const [index, waitSeconds] of [60, 120, 0].entries()) {
  const config = await chrome.storage.local.get(['sites', 'limits']);
  const options = { type: 'save-sites', ...config, expectedSites: config.sites, expectedLimits: config.limits,
    expectedWaitSeconds: previousWait, waitSeconds };
  assert.deepEqual(await send(options, 'options.html'), {});
  assert.equal((await chrome.storage.local.get(['waitSeconds'])).waitSeconds, waitSeconds);
  const tabId = 20 + index;
  const start = now;
  const shown = await send({ type: 'show' }, timed, tabId);
  assert.equal(shown.readyAt, start + waitSeconds * 1000);
  assert.equal((await chrome.storage.local.get(['access'])).access.long, undefined);
  if (waitSeconds > 0) {
    now = shown.readyAt - 1;
    assert.match((await send({ type: 'enter' }, timed, tabId)).error, /Odczekaj/);
  }
  previousWait = waitSeconds;
}
assert.deepEqual(await send({ ...popupRule, domain: 'another.example.net' }, popup), { group: 'block', active: false });
assert.equal((await chrome.storage.local.get(['waitSeconds'])).waitSeconds, 0);
const config = await chrome.storage.local.get(['sites', 'limits']);
const invalidSave = { type: 'save-sites', ...config, expectedSites: config.sites, expectedLimits: config.limits, expectedWaitSeconds: 0 };
assert.match((await send({ ...invalidSave, waitSeconds: -1 }, 'options.html')).error, /pełną liczbę sekund/);
assert.match((await send({ ...invalidSave, expectedWaitSeconds: 120, waitSeconds: 60 }, 'options.html')).error, /innym oknie/);
assert.equal((await chrome.storage.local.get(['waitSeconds'])).waitSeconds, 0);
assert.deepEqual(await send({ type: 'enter' }, timed, 22), { url: 'https://example.org/wpis/12' });
assert.equal((await chrome.storage.local.get(['access'])).access.long.startAt, now);
assert.deepEqual(await send({ type: 'show' }, blockedSite(), 30), { group: 'block' });
function blockedSite() { return 'reader.html?site=wykop.pl#https://wykop.pl/'; }
console.log('PASS — default 30, editable 60/120/0, no early entry, explicit click at zero, persistence');

const rejected = await send({ ...popupRule, domain: 'sub.wykop.pl' }, popup);
assert.equal(rejected.errorInfo.key, 'domainOverlap');
const { translator, errorText } = await import('../i18n.mjs');
assert.match(errorText(translator('en'), rejected), /overlaps.*sub\.wykop\.pl/);
console.log('PASS — worker errors carry translatable metadata');

const showOpening = { type: 'show', countOpening: true };
await send(showOpening, blockedSite(), 30, 'first');
await send(showOpening, blockedSite(), 30, 'first');
await send({ type: 'show', countOpening: false }, blockedSite(), 30, 'reload');
await send(showOpening, blockedSite(), 30, 'second');
await send(showOpening, 'reader.html?site=missing.test', 30, 'unconfigured');

const reading = duration => ({ type: 'reading-time', duration });
await Promise.all([
  send(reading(5000), blockedSite(), 30, 'second'),
  send(reading(2500), blockedSite(), 31, 'another'),
]);
await send(reading(30000), blockedSite(), 30, 'second');
await send(reading(5000), 'reader.html?site=missing.test', 30, 'unconfigured');
await send(reading(5000), 'reader.html', 32, 'manual');

const { addReadingProgress, readingSummary } = await import('../reading-progress.mjs');
const getProgress = async () => readingSummary((await chrome.storage.local.get('readingProgress')).readingProgress, now);
const progress = await getProgress();
assert.deepEqual(progress.today, { openings: 2, readingMs: 7500, portalOpens: 2 });
assert.deepEqual(progress.total, progress.today);
now = +new Date(2026, 10, 20, 0, 0, 2);
await send(reading(5000), blockedSite(), 30, 'second');
const nextDay = await getProgress();
assert.deepEqual(nextDay.today, { openings: 0, readingMs: 2000, portalOpens: 0 });
assert.deepEqual(nextDay.total, { openings: 2, readingMs: 12500, portalOpens: 2 });

assert.deepEqual(nextDay.week, nextDay.total);
const legacyDay = '2026-11-20';
const migrated = addReadingProgress({
  day: legacyDay, today: { openings: 3, readingMs: 5000 }, total: { openings: 10, readingMs: 40000 },
}, 2, 0, +new Date(2026, 10, 22));
assert.equal(readingSummary(migrated, +new Date(2026, 10, 26)).week.openings, 5);
assert.equal(readingSummary(migrated, +new Date(2026, 10, 27)).week.openings, 2);
assert.equal(readingSummary(migrated, +new Date(2026, 10, 28)).total.openings, 12);

const { bookIdentity } = await import('../book-position.mjs');
const originalBook = { title: 'Original', pages: ['Text to quote.', 'Second page.'] };
const originalId = await bookIdentity(originalBook);
assert.equal(originalId, await bookIdentity({ ...originalBook, title: 'Renamed' }));
assert.notEqual(originalId, await bookIdentity({ ...originalBook, pages: ['Other text.'] }));
const quote = { text: 'Text to quote.', title: originalBook.title, bookId: originalId, page: 0, paragraph: 0 };
await Promise.all([
  send({ type: 'save-quote', quote }, 'reader.html'),
  send({ type: 'save-quote', quote }, blockedSite()),
]);
await chrome.storage.local.set({ book: { title: 'Another book', pages: ['Another page.'] }, page: 0 });
const { quotes: [savedQuote, duplicate] } = await chrome.storage.local.get('quotes');
assert.equal(duplicate, undefined);
assert.deepEqual({ ...savedQuote, id: undefined }, { ...quote, id: undefined });
assert.deepEqual(await send({ type: 'remove-quote', id: savedQuote.id }, 'reader.html#quotes'), {});
assert.deepEqual((await chrome.storage.local.get('quotes')).quotes, []);

// A shared allowance follows the foreground tab across sites and windows.
const grouped = readSites({ short: 'x.com twitter.com web.telegram.org', long: 'example.org', block: 'wykop.pl' });
await send({ type: 'save-sites', sites: grouped, limits: { short: 1, long: 15 }, waitSeconds: 0 }, 'options.html');
const accessNow = async group => (await chrome.storage.local.get('access')).access[group];
const balance = async (group = 'short') => remainingTime(await accessNow(group), now);
async function activate(id) {
  activeTab = id;
  chrome.tabs.onActivated.fn({ tabId: id });
  await flush();
}
async function setFocus(value) {
  focused = value;
  chrome.windows.onFocusChanged.fn(value ? 1 : -1);
  await flush();
}
async function setIdle(value) {
  idle = value;
  chrome.idle.onStateChanged.fn(value);
  await flush();
}
const twitter = 'reader.html?site=twitter.com#https://twitter.com/';
await send({ type: 'show' }, twitter, 5);
assert.equal((await send({ type: 'enter' }, twitter, 5)).url, 'https://twitter.com/');
now += 5_000;
assert.equal(await balance(), 60_000, 'No charge until a portal is foregrounded');
tabs.set(5, 'https://mobile.x.com/feed');
tabs.set(6, 'https://web.telegram.org/');
tabs.set(7, 'https://work.example.net/');
await activate(5);
assert.equal(badge, '1');
now += 10_000;
await activate(7);
assert.equal(await balance(), 50_000);
assert.equal(badge, '');
assert.equal((await accessNow('short')).runningSince, null);
assert.ok(temporary.some(rule => rule.condition.requestDomains.includes('x.com')));
now += 180_000;
await activate(6);
assert.equal(await balance(), 50_000, 'Time in another tab must not cost any minutes');
assert.equal((await accessNow('short')).domain, 'web.telegram.org');
now += 4_000;
await activate(5);
now += 6_000;
await setFocus(false);
now += 600_000;
await setFocus(true);
assert.equal(await balance(), 40_000, 'Two tabs in a group charge once, other apps are free');
now += 2_000;
await setIdle('idle');
now += 100_000;
await setIdle('locked');
now += 60_000;
await setIdle('active');
assert.equal(await balance(), 38_000, 'No charge when locked or idle');
now += 1_000;
tabs.set(5, { url: undefined });
chrome.tabs.onUpdated.fn(5, { status: 'loading' }, { id: 5, active: true });
await flush();
now += 70_000;
assert.equal(await balance(), 37_000, 'Leaving for a URL without host permission pauses the timer');
await activate(6);
now += 2_000;
tabs.delete(6);
activeTab = 7;
chrome.tabs.onRemoved.fn(6);
await flush();
now += 80_000;
assert.equal(await balance(), 35_000, 'Closing a tab pauses the timer');
await send({ type: 'show' }, timed, 8);
assert.ok((await send({ type: 'enter' }, timed, 8)).url);
tabs.set(8, 'https://example.org/');
await activate(8);
now += 5_000;
tabs.set(5, 'https://x.com/');
await activate(5);
assert.equal(await balance('long'), 895_000);
assert.equal(await balance(), 35_000);
now += 5_000;
await activate(7);
assert.equal(await balance('long'), 895_000, 'Only the focused group can spend its balance');
assert.equal(await balance(), 30_000);
await activate(5);
now += 30_000;
chrome.alarms.onAlarm.fn({ name: 'session-badge' });
await flush();
assert.equal(await balance(), 0);
assert.equal(tabs.get(5), getURL('reader.html?site=x.com#https://x.com/'));
assert.equal(tabs.get(8), 'https://example.org/');
assert.equal((await send({ type: 'show' }, twitter, 5)).used, true);
console.log('PASS — focus, URL without permission, groups, idle, lock, close, resume, exact expiry');

await activate(8);
now += 30_000;
chrome.alarms.onAlarm.fn({ name: 'session-badge' });
await flush();
const atCheckpoint = await balance('long');
await chrome.storage.session.clear();
now += 600_000;
chrome.runtime.onStartup.fn();
await flush();
assert.equal(await balance('long'), atCheckpoint, 'Restart preserves the last checkpoint without charging offline time');
now += 1_800_000;
await setFocus(false);
assert.ok(atCheckpoint - await balance('long') <= 30_000, 'Do not bill an entire sleep gap');
now = +new Date(2026, 10, 21, 0, 0, 0);
chrome.alarms.onAlarm.fn({ name: 'session-badge' });
await flush();
assert.equal(tabs.get(8), getURL('reader.html?site=example.org#https://example.org/'));
assert.equal(temporary.length, 0);
assert.equal((await send({ type: 'show' }, twitter, 5)).readyAt, now);
console.log('PASS — restart, sleep and midnight while paused');

const legacy = { day: '2026-11-21', startAt: now - 60_000, endAt: now + 240_000, minutes: 5, domain: 'x.com', closed: false };
await chrome.storage.local.set({ access: { short: legacy, long: { ...legacy, endAt: now - 1, closed: true } } });
chrome.runtime.onInstalled.fn();
await flush();
now += 90_000;
assert.equal(await balance(), 240_000, 'Retain the unused portion from the previous release');
assert.equal((await send({ type: 'show' }, timed, 8)).used, true, 'An already exhausted group stays closed');
console.log('PASS — legacy allowance migration');
