/**
 * Centralized World Catalog loader, live-override store, and smart
 * non-repeating sentence & routine-loop resolver shared by both the main
 * 3D Habitat Engine and the interactive 3D Design Studio.
 */

export const STUDIO_OVERRIDE_KEY = 'hobby_tracker_world_catalog_override_v1';

let _baseCatalog = null;
let _activeCatalog = null;
let _loadPromise = null;
const _recentSentences = [];
const MAX_RECENT = 6;

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function deepMerge(base, override) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) {
    return override !== undefined ? deepClone(override) : deepClone(base);
  }
  const out = deepClone(base || {});
  for (const [k, v] of Object.entries(override)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else {
      out[k] = deepClone(v);
    }
  }
  return out;
}

/** Loads world_catalog.json (resolved relative to this module!) + merges any live Studio override. */
export async function loadWorldCatalog(forceReload = false) {
  if (_activeCatalog && !forceReload) return _activeCatalog;
  if (_loadPromise && !forceReload) return _loadPromise;

  const url = new URL('./world_catalog.json?v=6', import.meta.url);
  _loadPromise = fetch(url.href, { cache: 'no-cache' })
    .then((r) => {
      if (!r.ok) throw new Error(`Failed to load world_catalog.json (${r.status})`);
      return r.json();
    })
    .then((json) => {
      _baseCatalog = json;
      _activeCatalog = applySavedOverride(json);
      return _activeCatalog;
    })
    .finally(() => {
      _loadPromise = null;
    });

  return _loadPromise;
}

function applySavedOverride(base) {
  try {
    const raw = window.localStorage?.getItem(STUDIO_OVERRIDE_KEY);
    if (!raw) return deepClone(base);
    const parsed = JSON.parse(raw);
    return deepMerge(base, parsed);
  } catch {
    return deepClone(base);
  }
}

export function getActiveCatalog() {
  return _activeCatalog;
}

export function getBaseCatalog() {
  return _baseCatalog;
}

export function setActiveCatalogInMemory(catalog) {
  _activeCatalog = deepClone(catalog);
}

export function saveCatalogOverride(catalog) {
  _activeCatalog = deepClone(catalog);
  try {
    window.localStorage?.setItem(STUDIO_OVERRIDE_KEY, JSON.stringify(_activeCatalog));
    return true;
  } catch {
    return false;
  }
}

export function clearCatalogOverride() {
  try {
    window.localStorage?.removeItem(STUDIO_OVERRIDE_KEY);
  } catch {}
  if (_baseCatalog) {
    _activeCatalog = deepClone(_baseCatalog);
  }
  return _activeCatalog;
}

export function hasSavedOverride() {
  try {
    return Boolean(window.localStorage?.getItem(STUDIO_OVERRIDE_KEY));
  } catch {
    return false;
  }
}

/** Parses '#rrggbb' or numeric hex into a Three.js integer color. */
export function parseHexColor(val, fallback = 0xc58d5c) {
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/^#/, '').replace(/^0x/i, '');
    const n = parseInt(cleaned, 16);
    if (!Number.isNaN(n)) return n;
  }
  return fallback;
}

/** Converts numeric or string color into '#rrggbb' for HTML color pickers. */
export function toCssHex(val, fallback = '#c58d5c') {
  if (typeof val === 'string' && val.startsWith('#') && val.length === 7) return val;
  if (typeof val === 'number') {
    return '#' + val.toString(16).padStart(6, '0');
  }
  return fallback;
}

export const DEFAULT_POOL_META = {
  event_streak: { label: 'Streak Milestone', level: 'event', badge: '🔥 Streak' },
  event_activity_logged: { label: 'Activity Logged', level: 'event', badge: '✨ Logged' },
  event_reminder: { label: 'Gentle Daily Reminder', level: 'event', badge: '🔔 Reminder' },
  event_recap_ready: { label: 'Weekly Recap Ready', level: 'event', badge: '📖 Recap' },
  event_welcome_back: { label: 'Welcome Back', level: 'event', badge: '☀️ Welcome' },
  event_milestone: { label: 'Unlock & Milestone', level: 'event', badge: '🎉 Milestone' },
  random_cute: { label: 'Cute Random Thoughts', level: 'random', badge: '💭 Cozy' },
  greeting: { label: 'Casual Hello', level: 'random', badge: '👋 Hello' },
  tap: { label: 'Tap / Head Pat', level: 'random', badge: '💛 Pet' },
};

/** Returns normalized metadata ({ label, level: 'event'|'random', badge, description }) for any dialogue pool. */
export function getPoolMeta(catalog, poolKey) {
  const fromCat = catalog?.dialoguePoolMeta?.[poolKey];
  const fallback = DEFAULT_POOL_META[poolKey];
  const inferredLevel = poolKey.startsWith('event_') ? 'event' : 'random';
  return {
    label: fromCat?.label || fallback?.label || poolKey,
    level: fromCat?.level || fallback?.level || inferredLevel,
    badge: fromCat?.badge || fallback?.badge || (inferredLevel === 'event' ? '⚡ Event' : '💭 Cozy'),
    description: fromCat?.description || '',
  };
}

/** Lists all sentence pool IDs in the catalog belonging to 'event' or 'random'. */
export function getPoolsByLevel(catalog, level) {
  const keys = new Set([
    ...Object.keys(catalog?.dialoguePoolMeta || {}),
    ...Object.keys(catalog?.sentencePools || {}),
  ]);
  return [...keys].filter((k) => getPoolMeta(catalog, k).level === level);
}

function interpolateTokens(template, vars = {}) {
  if (!template) return '';
  return String(template).replace(/\{(\w+)\}/g, (_, key) => {
    const val = vars[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') return String(val);
    if (key === 'streak') return '3';
    if (key === 'hobby') return 'your hobby';
    if (key === 'name') return 'friend';
    return '';
  });
}

/**
 * Resolves a rich dialogue payload ({ text, level, poolKey, badge, durationMs, source })
 * combining per-character lines (~70% priority) and common all-character pools,
 * with non-repeating history and optional `{streak}` / `{hobby}` / `{name}` interpolation.
 * Pass `sourceFilter: 'character' | 'common' | 'auto'` to force a specific source (e.g. in Studio!).
 */
export function pickDialogue(catalog, characterId, poolName, vars = {}, sourceFilter = 'auto') {
  if (!catalog) return null;
  const meta = getPoolMeta(catalog, poolName);
  const charDef = catalog.characters?.[characterId];
  const charLines = Array.isArray(charDef?.sentences?.[poolName])
    ? charDef.sentences[poolName].filter(Boolean)
    : [];
  const commonLines = Array.isArray(catalog.sentencePools?.[poolName])
    ? catalog.sentencePools[poolName].filter(Boolean)
    : [];

  let candidates = [];
  let source = 'common';
  if (sourceFilter === 'character') {
    candidates = charLines;
    source = 'character';
  } else if (sourceFilter === 'common') {
    candidates = commonLines;
    source = 'common';
  } else if (charLines.length > 0 && commonLines.length > 0) {
    if (Math.random() < 0.70) {
      candidates = charLines;
      source = 'character';
    } else {
      candidates = commonLines;
      source = 'common';
    }
  } else if (charLines.length > 0) {
    candidates = charLines;
    source = 'character';
  } else if (commonLines.length > 0) {
    candidates = commonLines;
    source = 'common';
  } else {
    return null;
  }

  const fresh = candidates.filter((line) => !_recentSentences.includes(line));
  const pool = fresh.length > 0 ? fresh : candidates;
  const raw = pool[Math.floor(Math.random() * pool.length)];

  _recentSentences.push(raw);
  while (_recentSentences.length > MAX_RECENT) _recentSentences.shift();

  const text = interpolateTokens(raw, { name: charDef?.name || 'Buddy', ...vars });
  return {
    text,
    level: meta.level,
    poolKey: poolName,
    badge: meta.badge,
    source,
    durationMs: meta.level === 'event' ? 5400 : 4100,
    characterName: charDef?.name || 'Buddy',
  };
}

/** Backwards-compatible wrapper returning just the sentence string. */
export function pickSentence(catalog, characterId, poolName, vars = {}) {
  return pickDialogue(catalog, characterId, poolName, vars)?.text || null;
}

/**
 * Returns the ordered routine loop steps for a character from the centralized catalog.
 */
export function getCharacterLoop(catalog, characterId) {
  if (!catalog) return null;
  const charDef = catalog.characters?.[characterId];
  const loopKey = charDef?.loopPattern || 'cozy_tea_ritual';
  return catalog.loopPatterns?.[loopKey] || Object.values(catalog.loopPatterns || {})[0] || null;
}
