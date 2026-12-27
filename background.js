import {
  DEFAULT_WAIT_SECONDS, BUCKETS, EMPTY_SITES, MINUTES, domainOrigins, groupFor, inDomain, newSession, normalizeDomain, portalUrl,
  readLimits, readSites, readWaitSeconds, readerPath, redirectRules, sessionState,
  CHECKPOINT_MS, remainingTime, syncSession,
} from './model.mjs';
import { appError, translator } from './i18n.mjs';
import { addReadingProgress, MAX_READING_SLICE_MS } from './reading-progress.mjs';

const dnr = chrome.declarativeNetRequest;
const local = chrome.storage.local;
const session = chrome.storage.session;
const BADGE_ALARM = 'session-badge';
const IDLE_SECONDS = 60;
const groups = Object.keys(MINUTES);
const allowId = group => 1000 + BUCKETS[group];
let pending = Promise.resolve();
let nearExpiry;

function queue(operation) {
  const result = pending.then(() => operation());
  pending = result.catch(() => {});
  return result;
}

chrome.runtime.onInstalled.addListener(() => queue(restoreTabs).catch(console.error));
chrome.runtime.onStartup.addListener(() => queue(restoreTabs).catch(console.error));
chrome.idle.setDetectionInterval(IDLE_SECONDS);
chrome.idle.onStateChanged.addListener(() => queue(refresh).catch(console.error));
chrome.windows.onFocusChanged.addListener(() => queue(refresh).catch(console.error));
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === BADGE_ALARM || alarm.name.startsWith('access-')) {
    queue(() => refresh(true)).catch(console.error);
  }
});
// Network rules cover requests. Tab events also catch restored or cached pages
// and navigations within a site that do not make a main-frame request.
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  // Chrome withholds the URL when leaving for a site without host access.
  if (!change.url && !change.status) return;
  if (tab.active || isWebUrl(tab.url)) queue(() => checkTab(tabId)).catch(console.error);
});
chrome.tabs.onActivated.addListener(({ tabId }) => queue(() => checkTab(tabId)).catch(console.error));
chrome.tabs.onReplaced.addListener(tabId => queue(() => checkTab(tabId)).catch(console.error));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.language) queue(() => refresh(true)).catch(console.error);
});
chrome.tabs.onRemoved.addListener(tabId => {
  queue(async () => {
    await session.remove(['gate-' + tabId, 'reading-document-' + tabId]);
    await refresh();
  }).catch(console.error);
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return false;
  queue(() => handle(message, sender)).then(respond, error => {
    respond({ error: error.message, errorInfo: error.i18n });
  });
  return true;
});

async function refresh(force = false) {
  const { sites = EMPTY_SITES, access = {}, limits = MINUTES, waitSeconds = DEFAULT_WAIT_SECONDS } =
    await local.get(['sites', 'access', 'limits', 'waitSeconds']);
  const configured = { ...EMPTY_SITES, ...sites };
  if (force || groups.some(group => access[group] && !access[group].closed)) {
    await syncAllowRules(configured, access, force);
  }
  return { sites: configured, access, limits: { ...MINUTES, ...limits }, waitSeconds };
}

async function replaceRedirects(sites) {
  const previous = await dnr.getDynamicRules();
  await dnr.updateDynamicRules({
    removeRuleIds: previous.map(rule => rule.id),
    addRules: redirectRules(sites, path => chrome.runtime.getURL(path)),
  });
}

async function foregroundHost() {
  const [window, state] = await Promise.all([
    chrome.windows.getLastFocused().catch(() => undefined),
    chrome.idle.queryState(IDLE_SECONDS),
  ]);
  if (!window?.focused || window.state === 'minimized' || state !== 'active') return;
  const [tab] = await chrome.tabs.query({ active: true, windowId: window.id });
  if (isWebUrl(tab?.url)) return new URL(tab.url).hostname.replace(/\.$/, '');
}

async function syncAllowRules(sites, access, force = false) {
  const now = Date.now();
  const [host, { timersInitialized }] = await Promise.all([foregroundHost(), session.get('timersInitialized')]);
  const expired = [];
  let changed = false;
  for (const group of groups) {
    const current = access[group];
    if (!current || current.closed) continue;
    const domain = host && sites[group].find(item => inDomain(host, item));
    const updated = syncSession(current, now, domain, timersInitialized);
    if (updated === current) continue;
    access[group] = updated;
    changed = true;
    if (updated.closed) expired.push(...sites[group]);
  }
  if (!changed && !force && timersInitialized) return;
  if (changed) await local.set({ access });
  // storage.session survives service worker restarts but not browser restarts.
  if (!timersInitialized) await session.set({ timersInitialized: true });

  const previous = await dnr.getSessionRules();
  const allowed = [];
  for (const group of groups) {
    const current = access[group];
    if (sessionState(current, now) === 'active' && sites[group].length) {
      allowed.push({
        id: allowId(group),
        priority: 2,
        action: { type: 'allow' },
        condition: { requestDomains: sites[group], resourceTypes: ['main_frame'] },
      });
    }
  }

  const managed = previous.filter(rule => groups.some(group => allowId(group) === rule.id));
  if (allowed.length !== managed.length || allowed.some(rule => {
    const prior = managed.find(other => other.id === rule.id);
    return prior?.condition.requestDomains.join() !== rule.condition.requestDomains.join();
  })) {
    await dnr.updateSessionRules({ removeRuleIds: managed.map(rule => rule.id), addRules: allowed });
  }
  await updateBadge(access, now);
  await returnToReading(expired);
}

async function updateBadge(access, now) {
  const open = groups.map(group => access[group]).filter(item => sessionState(item, now) === 'active');
  const running = open.find(item => item.runningSince != null);
  const remaining = remainingTime(running, now);
  clearTimeout(nearExpiry);
  if (open.length) {
    // Paused groups keep their allow rules only until the local day ends.
    const midnight = new Date(now).setHours(24, 0, 0, 0);
    const when = running ? Math.min(midnight, running.runningSince + CHECKPOINT_MS, now + remaining) : midnight;
    await chrome.alarms.create(BADGE_ALARM, { when });
    // Chrome can throttle alarms shorter than 30 s. Keep the alarm as backup.
    if (when - now < CHECKPOINT_MS) {
      nearExpiry = setTimeout(() => queue(() => refresh(true)).catch(console.error), Math.max(0, when - Date.now()));
      nearExpiry.unref?.();
    }
  } else {
    await chrome.alarms.clear(BADGE_ALARM);
  }

  if (!running) {
    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setTitle({ title: 'Chwila czytania' });
    return;
  }

  const minutes = Math.ceil(remaining / 60_000);
  await chrome.action.setBadgeBackgroundColor({ color: '#30523b' });
  await chrome.action.setBadgeText({ text: String(minutes) });
  const { language } = await local.get('language');
  await chrome.action.setTitle({ title: translator(language)('badgeTime', minutes) });
}

function isWebUrl(url) {
  return url?.startsWith('https://') || url?.startsWith('http://');
}

function blockedDomains(sites, access) {
  const now = Date.now();
  return Object.entries(sites).flatMap(([group, domains]) =>
    group === 'block' || sessionState(access[group], now) !== 'active' ? domains : []
  );
}

async function redirectTab(tab, domains) {
  if (!isWebUrl(tab?.url) || (tab.pendingUrl && tab.pendingUrl !== tab.url)) return;
  const url = new URL(tab.url);
  const domain = domains.find(candidate => inDomain(url.hostname, candidate));
  if (domain) {
    await chrome.tabs.update(tab.id, {
      url: chrome.runtime.getURL(readerPath(domain)) + '#' + url.href,
    });
  }
}

async function returnToReading(domains) {
  if (!domains.length) return;
  const tabs = await chrome.tabs.query({});
  await Promise.allSettled(tabs.map(tab => redirectTab(tab, domains)));
}

async function checkTab(tabId) {
  const { sites, access } = await refresh();
  const tab = await chrome.tabs.get(tabId).catch(() => undefined);
  if (!isWebUrl(tab?.url)) return;
  await redirectTab(tab, blockedDomains(sites, access));
}

async function restoreTabs() {
  const { sites, access } = await refresh(true);
  await returnToReading(blockedDomains(sites, access));
}

async function saveSiteConfiguration(config, sites, limits, waitSeconds = config.waitSeconds ?? DEFAULT_WAIT_SECONDS) {
  const { sites: previous = EMPTY_SITES, access = {} } = config;
  await replaceRedirects(sites);
  try {
    await local.set({ sites, limits, waitSeconds });
  } catch (error) {
    await replaceRedirects(previous);
    throw error;
  }
  await syncAllowRules(sites, access, true);
  await returnToReading(blockedDomains(sites, access));
}

async function storeReadingProgress(progress, openings, readingMs, portalOpens = 0) {
  await local.set({ readingProgress: addReadingProgress(progress, openings, readingMs, Date.now(), portalOpens) });
}

async function countReadingOpening(message, sender, tabId) {
  if (message.countOpening !== true || !sender.documentId) return;
  const key = 'reading-document-' + tabId;
  if ((await session.get(key))[key] === sender.documentId) return;
  const { readingProgress } = await local.get('readingProgress');
  await storeReadingProgress(readingProgress, 1, 0);
  await session.set({ [key]: sender.documentId });
}

async function recordPortalOpening() {
  const { readingProgress } = await local.get('readingProgress');
  await storeReadingProgress(readingProgress, 0, 0, 1);
}

async function updateQuotes(message) {
  const { quotes = [] } = await local.get('quotes');
  if (message.type === 'remove-quote') {
    await local.set({ quotes: quotes.filter(quote => quote.id !== message.id) });
    return {};
  }
  const { text, title, bookId, page, paragraph } = message.quote ?? {};
  if (typeof text !== 'string' || !text.trim() || text.length > 4_000 ||
      typeof title !== 'string' || !/^[a-f0-9]{64}$/.test(bookId) ||
      !Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(paragraph) || paragraph < 0) {
    throw appError('quoteError');
  }
  if (!quotes.some(quote => quote.bookId === bookId && quote.page === page &&
      quote.paragraph === paragraph && quote.text === text)) {
    await local.set({ quotes: [{ id: crypto.randomUUID(), text, title, bookId, page, paragraph }, ...quotes] });
  }
  return {};
}

async function handle(message, sender) {
  if (message.type === 'save-sites' && sender.url === chrome.runtime.getURL('options.html')) {
    const config = await local.get(['sites', 'access', 'limits', 'waitSeconds']);
    const { waitSeconds = DEFAULT_WAIT_SECONDS } = config;
    const limits = { ...MINUTES, ...config.limits };
    if (message.expectedSites !== undefined && (
      JSON.stringify(message.expectedSites) !== JSON.stringify(config.sites ?? null)
      || JSON.stringify(message.expectedLimits) !== JSON.stringify(limits)
      || (message.expectedWaitSeconds !== undefined && message.expectedWaitSeconds !== waitSeconds)
    )) {
      throw appError('settingsConflict');
    }
    const nextLimits = message.limits ? readLimits(message.limits) : limits;
    const nextWaitSeconds = message.waitSeconds === undefined ? waitSeconds : readWaitSeconds(message.waitSeconds);
    await saveSiteConfiguration(config, { ...EMPTY_SITES, ...message.sites }, nextLimits, nextWaitSeconds);
    return {};
  }

  if (message.type === 'add-current-site' && sender.url === chrome.runtime.getURL('popup.html')) {
    const { domain, group } = message;
    if (typeof domain !== 'string' || normalizeDomain(domain) !== domain || typeof group !== 'string' || !Object.hasOwn(EMPTY_SITES, group)) {
      throw appError('ruleInvalid');
    }

    const config = await local.get(['sites', 'access', 'limits', 'waitSeconds']);
    const { sites = EMPTY_SITES, access = {}, limits = MINUTES } = config;
    const fields = Object.fromEntries(Object.entries({ ...EMPTY_SITES, ...sites }).map(([key, domains]) => {
      const next = domains.filter(item => key === group || item !== domain);
      if (key === group && !next.includes(domain)) next.push(domain);
      return [key, next.join('\n')];
    }));
    const nextSites = readSites(fields);
    if (!(await chrome.permissions.contains({ origins: domainOrigins(domain) }))) {
      throw appError('permissionMissing');
    }

    await saveSiteConfiguration(config, nextSites, { ...MINUTES, ...limits });
    return { group, active: sessionState(access[group], Date.now()) === 'active' };
  }

  const tabId = sender.tab?.id;
  if (message.type === 'save-quote' || message.type === 'remove-quote') {
    const page = sender.url?.split(/[?#]/, 1)[0];
    if (tabId === undefined || page !== chrome.runtime.getURL('reader.html')) throw appError('readerTab');
    return updateQuotes(message);
  }
  if (tabId === undefined || !sender.url?.startsWith(chrome.runtime.getURL('reader.html?'))) {
    throw appError('readerTab');
  }
  const reader = new URL(sender.url);
  const domain = reader.searchParams.get('site');
  if (message.type === 'reading-time') {
    const { duration } = message;
    if (!Number.isInteger(duration) || duration <= 0 || duration > MAX_READING_SLICE_MS) return {};
    const { sites = EMPTY_SITES, readingProgress } = await local.get(['sites', 'readingProgress']);
    if (groupFor(sites, domain)) await storeReadingProgress(readingProgress, 0, duration);
    return {};
  }
  const { sites, access, limits, waitSeconds } = await refresh();
  const group = groupFor(sites, domain);
  if (group === undefined) return {};
  if (message.type === 'show') {
    await countReadingOpening(message, sender, tabId).catch(console.error);
  }
  if (group === 'block') return { group };

  const now = Date.now();
  const state = sessionState(access[group], now);
  const minutes = limits[group];
  const usedMinutes = access[group]?.minutes ?? MINUTES[group];
  if (state === 'used') return { group, used: true, minutes: usedMinutes };
  const target = portalUrl(reader.hash.slice(1), domain);
  if (state === 'active') {
    if (message.type === 'enter') {
      await recordPortalOpening().catch(console.error);
      return { url: target };
    }
    return { group, readyAt: now, unlocked: true, minutes: usedMinutes };
  }

  const gateKey = 'gate-' + tabId;
  if (message.type === 'show') {
    const readyAt = now + waitSeconds * 1000;
    await session.set({ [gateKey]: { domain, readyAt } });
    return { group, readyAt, minutes };
  }
  const gate = (await session.get(gateKey))[gateKey];
  if (message.type !== 'enter' || gate?.domain !== domain || now < gate.readyAt) {
    throw appError('gateNotReady');
  }

  access[group] = newSession(group, now, minutes, domain);
  await local.set({ access });
  await syncAllowRules(sites, access, true);
  await session.remove(gateKey);
  await recordPortalOpening().catch(console.error);
  return { url: target };
}
