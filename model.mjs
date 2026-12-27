import { appError } from './i18n.mjs';

export const DEFAULT_WAIT_SECONDS = 30;
export const MINUTES = { short: 10, long: 15, group3: 20, group4: 30 };
export const MAX_MINUTES = 1440;
export const BUCKETS = { block: 0, short: 1, long: 2, group3: 3, group4: 4 };
export const EMPTY_SITES = { block: [], short: [], long: [], group3: [], group4: [] };
export const EXAMPLE_SITES = {
  block: ['wyborcza.pl'],
  short: ['onet.pl'],
  long: ['gazeta.pl'],
};

export function readSites(fields) {
  const sites = structuredClone(EMPTY_SITES);
  const existing = [];
  for (const group of Object.keys(sites)) {
    for (const entry of (fields[group] ?? '').split(/[\s,]+/).filter(Boolean)) {
      let url;
      try {
        url = new URL(/^https?:\/\//i.test(entry) ? entry : 'https://' + entry);
      } catch {
        throw appError('domainInvalid');
      }
      const domain = normalizeDomain(url.hostname);
      if (existing.some(other => inDomain(domain, other) || inDomain(other, domain))) {
        throw appError('domainOverlap', domain);
      }
      existing.push(domain);
      sites[group].push(domain);
    }
  }
  if (existing.length > 100) throw appError('domainCount');
  return sites;
}

export function normalizeDomain(hostname) {
  const domain = hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i.test(domain)) {
    throw appError('domainInvalid');
  }
  return domain;
}

export function domainOrigins(domain) {
  return ['http://*.' + domain + '/*', 'https://*.' + domain + '/*'];
}

export function readLimits(values) {
  const limits = {};
  for (const group of Object.keys(MINUTES)) {
    const raw = String(values[group] ?? (group.startsWith('group') ? MINUTES[group] : '')).trim();
    const minutes = Number(raw);
    if (!/^\d+$/.test(raw) || minutes < 1 || minutes > MAX_MINUTES) {
      throw appError('limitsInvalid', MAX_MINUTES);
    }
    limits[group] = minutes;
  }
  return limits;
}

export function readWaitSeconds(value) {
  const raw = String(value ?? '').trim();
  const seconds = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Date.now() + seconds * 1000)) {
    throw appError('waitInvalid');
  }
  return seconds;
}

export function inDomain(host, domain) {
  return host === domain || host.endsWith('.' + domain);
}

export function groupFor(sites, domain) {
  return Object.keys(sites).find(group => sites[group].includes(domain));
}

export function readerPath(domain) {
  return 'reader.html?site=' + domain;
}

export function portalUrl(source, domain) {
  try {
    const url = new URL(source);
    if (['http:', 'https:'].includes(url.protocol) && inDomain(url.hostname, domain)) {
      return url.href;
    }
  } catch {}
  return 'https://' + domain + '/';
}

export function redirectRules(sites, extensionUrl) {
  return Object.values(sites).flat().map((domain, index) => ({
    id: index + 1,
    priority: 1,
    action: {
      type: 'redirect',
      redirect: { regexSubstitution: extensionUrl(readerPath(domain)) + '#\\1' },
    },
    condition: {
      regexFilter: '^(https?://.*)$',
      requestDomains: [domain],
      resourceTypes: ['main_frame'],
    },
  }));
}

export function dayKey(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
}

export const CHECKPOINT_MS = 30_000;

export function newSession(group, now, minutes = MINUTES[group], domain) {
  return {
    day: dayKey(new Date(now)),
    domain, minutes, startAt: now,
    remainingMs: minutes * 60_000,
    runningSince: null,
    closed: false,
  };
}

export function remainingTime(session, now) {
  if (!session || session.closed || session.day !== dayKey(new Date(now))) return 0;
  // v0.1.14 stored a wall-clock deadline. Preserve only the unspent part.
  if (session.remainingMs === undefined) return Math.max(0, session.endAt - now);
  if (session.runningSince == null) return session.remainingMs;
  const delta = Math.max(0, now - session.runningSince);
  // An alarm delayed by more than a full extra interval usually means sleep.
  return Math.max(0, session.remainingMs - (delta > 2 * CHECKPOINT_MS ? CHECKPOINT_MS : delta));
}

// An unlocked group can be paused. Only the foreground group has a runningSince.
export function syncSession(current, now, domain, sameBrowserSession) {
  if (!current || current.closed) return current;
  const session = sameBrowserSession ? current : { ...current, runningSince: null };
  const remainingMs = remainingTime(session, now);
  const running = Boolean(domain && remainingMs > 0);
  // Avoid writing to disk for every navigation in an unchanged foreground tab.
  if (sameBrowserSession && current.remainingMs !== undefined && remainingMs > 0) {
    if (!running && current.runningSince === null) return current;
    if (running && current.domain === domain && current.runningSince != null &&
        now >= current.runningSince && now - current.runningSince < CHECKPOINT_MS) return current;
  }
  const { endAt, ...fields } = session;
  return {
    ...fields, domain: domain ?? current.domain, remainingMs,
    runningSince: running ? now : null,
    closed: remainingMs === 0,
  };
}

export function sessionState(session, now) {
  if (!session || session.day !== dayKey(new Date(now))) return 'ready';
  return remainingTime(session, now) > 0 ? 'active' : 'used';
}
