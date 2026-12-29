/**
 * Global Cloud Leaderboard & Player Progress Sync (Unity Gaming Services REST Client)
 * Works 100% serverlessly from GitHub Pages & any browser via CORS-enabled Unity Cloud APIs,
 * sharing the exact same global leaderboards (waves_score, kills_score, math_score) with Unity builds!
 */

const UGS_PROJECT_ID = 'ad5ea7d5-1b17-4fdf-a839-05fb8e3f861a';
const UGS_ENV = 'production';

const AUTH_BASE = 'https://player-auth.services.api.unity.com/v1';
const NAMES_BASE = 'https://social.services.api.unity.com/v1';
const LB_BASE = `https://leaderboards.services.api.unity.com/v1/projects/${UGS_PROJECT_ID}/leaderboards`;
const CLOUDSAVE_BASE = `https://cloud-save.services.api.unity.com/v1/data/projects/${UGS_PROJECT_ID}/players`;

const BOARD_IDS = {
  waves: 'waves_score',
  kills: 'kills_score',
  math: 'math_score'
};

const SESSIONS_STORAGE_KEY = 'mathSiege_ugsSessions_v2';
const LOCAL_LB_STORAGE_KEY = 'mathSiege_localLeaderboard_v2';
const LOCAL_SAVES_STORAGE_KEY = 'mathSiege_savedRuns_v2';
const LAST_HERO_STORAGE_KEY = 'mathSiege_lastHeroName';

// Active in-memory token cache keyed by normalized hero profile key
const memoryAuthCache = new Map();

// Global roster cache: canonicalNameKey -> Set<playerId>
let globalRosterMap = new Map();
let globalRosterFetchedAt = 0;

function canonicalHeroKey(heroName) {
  return (heroName || '').trim().toLowerCase().replace(/[\s_]+/g, ' ');
}

function normalizeProfileKey(heroName) {
  const clean = (heroName || 'Hero').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean || 'hero';
}

function sanitizeUgsDisplayName(heroName) {
  // UGS Social Names API requires non-whitespace up to 50 chars
  const clean = (heroName || 'Hero').trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '');
  return (clean || 'Hero').slice(0, 24);
}

function stripUgsDiscriminator(rawName) {
  if (!rawName) return 'Hero';
  return rawName.replace(/#\d+$/, '').replace(/_/g, ' ');
}

function readStoredSessions() {
  try {
    const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeStoredSessions(map) {
  try {
    localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function getStoredHeroUserId(heroName) {
  if (!heroName || !heroName.trim()) return null;
  const sessions = readStoredSessions();
  const saved = sessions[normalizeProfileKey(heroName)];
  return (saved && saved.userId) ? saved.userId : null;
}

export function getLastHeroName() {
  try {
    return localStorage.getItem(LAST_HERO_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setLastHeroName(name) {
  try {
    if (name && name.trim()) {
      localStorage.setItem(LAST_HERO_STORAGE_KEY, name.trim());
    }
  } catch {
    // Ignore
  }
}

/**
 * Authenticates (or refreshes) an isolated UGS player identity for the given Hero Name.
 */
export async function ensureCloudSession(heroName = 'Hero') {
  const profileKey = normalizeProfileKey(heroName);
  const now = Date.now();

  const cached = memoryAuthCache.get(profileKey);
  if (cached && cached.expiresAt > now + 60_000) {
    return cached;
  }

  const sessions = readStoredSessions();
  const saved = sessions[profileKey];

  let authData = null;

  // 1. Attempt sessionToken refresh if we already have an identity for this Hero Name
  if (saved && saved.sessionToken) {
    try {
      const resp = await fetch(`${AUTH_BASE}/authentication/session-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ProjectId': UGS_PROJECT_ID,
          'UnityEnvironment': UGS_ENV
        },
        body: JSON.stringify({ sessionToken: saved.sessionToken })
      });
      if (resp.ok) {
        authData = await resp.json();
      }
    } catch {
      // Fall through to anonymous auth or offline fallback
    }
  }

  // 2. Otherwise create a new anonymous player identity for this Hero Name
  if (!authData) {
    const resp = await fetch(`${AUTH_BASE}/authentication/anonymous`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'ProjectId': UGS_PROJECT_ID,
        'UnityEnvironment': UGS_ENV
      },
      body: '{}'
    });
    if (!resp.ok) {
      throw new Error(`UGS Auth HTTP ${resp.status}`);
    }
    authData = await resp.json();
  }

  const sessionObj = {
    userId: authData.userId,
    idToken: authData.idToken,
    sessionToken: authData.sessionToken || (saved && saved.sessionToken),
    expiresAt: now + ((authData.expiresIn || 3600) * 1000),
    syncedName: saved ? saved.syncedName : null
  };

  // 3. Sync the player's readable display name to UGS Social Names API if needed
  const desiredUgsName = sanitizeUgsDisplayName(heroName);
  if (sessionObj.syncedName !== desiredUgsName) {
    try {
      const nameResp = await fetch(`${NAMES_BASE}/names/${encodeURIComponent(sessionObj.userId)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionObj.idToken}`
        },
        body: JSON.stringify({ name: desiredUgsName })
      });
      if (nameResp.ok) {
        sessionObj.syncedName = desiredUgsName;
      }
    } catch {
      // Non-fatal: score metadata also carries the exact display name
    }
  }

  memoryAuthCache.set(profileKey, sessionObj);
  sessions[profileKey] = {
    userId: sessionObj.userId,
    sessionToken: sessionObj.sessionToken,
    syncedName: sessionObj.syncedName
  };
  writeStoredSessions(sessions);

  return sessionObj;
}

// ─── Local Fallback Leaderboard Helpers ─────────────────────────────────────

function readLocalLeaderboards() {
  try {
    const raw = localStorage.getItem(LOCAL_LB_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Ignore
  }
  return { waves: [], kills: [], math: [] };
}

function saveLocalLeaderboardScore(playerName, waves, kills, math) {
  const boards = readLocalLeaderboards();
  const dateStr = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const cleanName = (playerName || 'Hero').trim() || 'Hero';

  const upsert = (list, score) => {
    const idx = list.findIndex(e => e.name.toLowerCase() === cleanName.toLowerCase());
    if (idx >= 0) {
      if (score >= list[idx].score) {
        list[idx].score = score;
        list[idx].date = dateStr;
      }
    } else {
      list.push({ name: cleanName, score, date: dateStr });
    }
    list.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    return list.slice(0, 15);
  };

  boards.waves = upsert(boards.waves || [], waves);
  boards.kills = upsert(boards.kills || [], kills);
  boards.math = upsert(boards.math || [], math);

  try {
    localStorage.setItem(LOCAL_LB_STORAGE_KEY, JSON.stringify(boards));
  } catch {
    // Ignore
  }
  return boards;
}

// ─── Global Cloud Leaderboard Fetch & Submit ────────────────────────────────

function parseEntryMetadata(rawMeta) {
  if (!rawMeta) return null;
  if (typeof rawMeta === 'object') return rawMeta;
  if (typeof rawMeta === 'string') {
    try { return JSON.parse(rawMeta); } catch { return null; }
  }
  return null;
}

// Detect Unity's default auto-generated 3-word random names (e.g. "ColdGrizzledRadish#56953")
const AUTO_NAME_REGEX = /^[A-Z][a-z]+[A-Z][a-z]+[A-Z][a-z]+#\d{4,6}$/;

async function ensureReadOnlyViewerSession() {
  // Dedicated read-only session so browsing leaderboards or typing candidate names
  // never creates stray player identities for unowned Hero Names.
  return ensureCloudSession('__viewer_readonly__');
}

function recordRosterEntries(entries) {
  for (const item of entries) {
    if (!item || !item.rawDisplayName) continue;
    if (item.rawDisplayName.startsWith('__')) continue;
    const key = canonicalHeroKey(item.rawDisplayName);
    if (!key) continue;
    if (!globalRosterMap.has(key)) {
      globalRosterMap.set(key, new Set());
    }
    if (item.playerId) {
      globalRosterMap.get(key).add(item.playerId);
    }
  }
}

async function postPlayerScoreToBoard(session, boardId, scoreVal, metadata) {
  const cleanScore = Math.max(0, Math.round(Number(scoreVal) || 0));
  const url = `${LB_BASE}/${boardId}/scores/players/${encodeURIComponent(session.userId)}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${session.idToken}`,
      'UnityEnvironment': UGS_ENV
    },
    body: JSON.stringify({ score: cleanScore, metadata })
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`UGS Leaderboard POST ${boardId} HTTP ${resp.status}: ${errText}`);
  }
  return resp.json();
}

async function fetchSingleBoard(idToken, category, limit = 100) {
  const boardId = BOARD_IDS[category];
  const url = `${LB_BASE}/${boardId}/scores?limit=${limit}&includeMetadata=true`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${idToken}`,
      'UnityEnvironment': UGS_ENV
    }
  });
  if (!resp.ok) throw new Error(`Leaderboard ${boardId} HTTP ${resp.status}`);
  const json = await resp.json();
  const results = Array.isArray(json.results) ? json.results : [];

  const byPlayerId = new Map();
  const parsed = results.map(item => {
    const meta = parseEntryMetadata(item.metadata);
    const rawMetaName = (meta && meta.heroName) ? String(meta.heroName).trim() : '';
    const isInternalProbe = rawMetaName.startsWith('__');
    const isAutoUnnamed = (!rawMetaName && AUTO_NAME_REGEX.test(item.playerName || '')) || isInternalProbe;
    const displayName = rawMetaName || stripUgsDiscriminator(item.playerName);
    const roundedScore = Math.round(Number(item.score) || 0);
    if (item.playerId) {
      byPlayerId.set(item.playerId, roundedScore);
    }
    return {
      playerId: item.playerId,
      name: displayName || 'Hero',
      rawDisplayName: isAutoUnnamed ? '' : (displayName || ''),
      score: roundedScore,
      date: (meta && meta.date) ? String(meta.date) : '',
      isNamedHero: !isAutoUnnamed
    };
  });

  // Register ALL named players (including score=0 reserved names) into the uniqueness roster
  recordRosterEntries(parsed);

  // Only show positive scores (> 0) and non-internal entries on the visible Hall of Fame top 10 scoreboard
  const nonZero = parsed.filter(e => e.score > 0 && !e.name.startsWith('__'));
  const namedOnly = nonZero.filter(e => e.isNamedHero);
  const combined = namedOnly.length >= 3
    ? namedOnly
    : [...namedOnly, ...nonZero.filter(e => !e.isNamedHero)];

  combined.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return { top: combined.slice(0, 10), byPlayerId };
}

function mergeOwnedLocalScores(cloudTop, localList, sessions) {
  const merged = [...cloudTop];
  for (const loc of (localList || [])) {
    if (!loc || !loc.name || !(loc.score > 0) || loc.name.startsWith('__')) continue;
    const stored = sessions[normalizeProfileKey(loc.name)];
    if (!stored || !stored.userId) continue;
    const existingIdx = merged.findIndex(
      e => (e.playerId && e.playerId === stored.userId) || canonicalHeroKey(e.name) === canonicalHeroKey(loc.name)
    );
    if (existingIdx >= 0) {
      if (loc.score > merged[existingIdx].score) {
        merged[existingIdx] = {
          ...merged[existingIdx],
          name: loc.name,
          score: loc.score,
          date: loc.date || merged[existingIdx].date
        };
      }
    } else {
      merged.push({
        playerId: stored.userId,
        name: loc.name,
        score: loc.score,
        date: loc.date || 'Global',
        isNamedHero: true
      });
    }
  }
  merged.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return merged.slice(0, 10);
}

let isBackfillingLocalScores = false;

async function backfillUnsyncedLocalScores(wavesBoard, killsBoard, mathBoard) {
  if (isBackfillingLocalScores) return false;
  const local = readLocalLeaderboards();
  const sessions = readStoredSessions();

  const heroMap = new Map();
  const collect = (arr, field) => {
    for (const item of (arr || [])) {
      if (!item || !item.name || item.name.startsWith('__')) continue;
      const pKey = normalizeProfileKey(item.name);
      const savedSess = sessions[pKey];
      if (!savedSess || !savedSess.userId) continue;
      if (!heroMap.has(pKey)) {
        heroMap.set(pKey, {
          name: item.name.trim(),
          userId: savedSess.userId,
          date: item.date || new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
          waves: 0,
          kills: 0,
          math: 0
        });
      }
      const rec = heroMap.get(pKey);
      rec[field] = Math.max(rec[field], Math.round(Number(item.score) || 0));
      if (item.date) rec.date = item.date;
    }
  };

  collect(local.waves, 'waves');
  collect(local.kills, 'kills');
  collect(local.math, 'math');

  if (heroMap.size === 0) return false;

  isBackfillingLocalScores = true;
  let uploadedAny = false;
  try {
    for (const rec of heroMap.values()) {
      const cloudW = wavesBoard.byPlayerId.get(rec.userId) ?? -1;
      const cloudK = killsBoard.byPlayerId.get(rec.userId) ?? -1;
      const cloudM = mathBoard.byPlayerId.get(rec.userId) ?? -1;

      const needsW = rec.waves > 0 && rec.waves > cloudW;
      const needsK = rec.kills > 0 && rec.kills > cloudK;
      const needsM = rec.math > 0 && rec.math > cloudM;

      if (!needsW && !needsK && !needsM) continue;

      const playerSession = await ensureCloudSession(rec.name);
      const metadata = { heroName: rec.name, date: rec.date };
      const tasks = [];
      if (needsW) tasks.push(postPlayerScoreToBoard(playerSession, BOARD_IDS.waves, rec.waves, metadata));
      if (needsK) tasks.push(postPlayerScoreToBoard(playerSession, BOARD_IDS.kills, rec.kills, metadata));
      if (needsM) tasks.push(postPlayerScoreToBoard(playerSession, BOARD_IDS.math, rec.math, metadata));
      await Promise.all(tasks);
      uploadedAny = true;
    }
  } catch (err) {
    console.warn('[CloudLeaderboard] Local score backfill warning:', err.message);
  } finally {
    isBackfillingLocalScores = false;
  }
  return uploadedAny;
}

export async function fetchGlobalLeaderboards({ skipBackfill = false } = {}) {
  try {
    const session = await ensureReadOnlyViewerSession();
    globalRosterMap = new Map();
    let [wavesRes, killsRes, mathRes] = await Promise.all([
      fetchSingleBoard(session.idToken, 'waves', 100),
      fetchSingleBoard(session.idToken, 'kills', 100),
      fetchSingleBoard(session.idToken, 'math', 100)
    ]);

    // Automatically upload any locally-saved scores from earlier runs (such as "The King")
    // that haven't synced to the cloud yet!
    if (!skipBackfill) {
      const didSync = await backfillUnsyncedLocalScores(wavesRes, killsRes, mathRes);
      if (didSync) {
        globalRosterMap = new Map();
        [wavesRes, killsRes, mathRes] = await Promise.all([
          fetchSingleBoard(session.idToken, 'waves', 100),
          fetchSingleBoard(session.idToken, 'kills', 100),
          fetchSingleBoard(session.idToken, 'math', 100)
        ]);
      }
    }

    globalRosterFetchedAt = Date.now();
    const local = readLocalLeaderboards();
    const sessions = readStoredSessions();
    return {
      online: true,
      waves: mergeOwnedLocalScores(wavesRes.top, local.waves, sessions),
      kills: mergeOwnedLocalScores(killsRes.top, local.kills, sessions),
      math: mergeOwnedLocalScores(mathRes.top, local.math, sessions)
    };
  } catch (err) {
    console.warn('[CloudLeaderboard] Offline fallback active:', err.message);
    const local = readLocalLeaderboards();
    return { online: false, waves: local.waves || [], kills: local.kills || [], math: local.math || [] };
  }
}

/**
 * Checks whether a Hero Name is globally unique (or already owned by THIS browser's player session).
 */
export async function checkHeroNameAvailability(heroName, { forceRefresh = false } = {}) {
  const clean = (heroName || '').trim();
  if (clean.length < 2) {
    return {
      available: false,
      ownedByMe: false,
      status: 'too_short',
      cleanName: clean,
      message: 'Enter a unique Hero Name (2–16 characters)'
    };
  }
  if (clean.toLowerCase() === '__viewer_readonly__') {
    return {
      available: false,
      ownedByMe: false,
      status: 'taken',
      cleanName: clean,
      message: 'Reserved system name — choose another Hero Name!'
    };
  }

  if (forceRefresh || (Date.now() - globalRosterFetchedAt > 8000)) {
    await fetchGlobalLeaderboards();
  }

  const key = canonicalHeroKey(clean);
  const myUserId = getStoredHeroUserId(clean);
  const owners = globalRosterMap.get(key);

  if (owners && owners.size > 0) {
    if (myUserId && owners.has(myUserId)) {
      return {
        available: true,
        ownedByMe: true,
        status: 'owned_by_me',
        cleanName: clean,
        message: `★ Welcome back, ${clean}!`
      };
    }
    return {
      available: false,
      ownedByMe: false,
      status: 'taken',
      cleanName: clean,
      message: `✗ "${clean}" is already taken — choose a different Hero Name!`
    };
  }

  // Offline local leaderboard fallback check
  const local = readLocalLeaderboards();
  const localTaken = [...(local.waves || []), ...(local.kills || []), ...(local.math || [])]
    .some(e => canonicalHeroKey(e.name) === key);
  if (localTaken && !myUserId && !getLocalSavedRun(clean)) {
    return {
      available: false,
      ownedByMe: false,
      status: 'taken',
      cleanName: clean,
      message: `✗ "${clean}" is already taken — choose a different Hero Name!`
    };
  }

  return {
    available: true,
    ownedByMe: false,
    status: 'available',
    cleanName: clean,
    message: `✓ "${clean}" is available!`
  };
}

/**
 * Verifies uniqueness right at game start and reserves the Hero Name globally under this player's userId.
 */
export async function claimHeroName(heroName) {
  const check = await checkHeroNameAvailability(heroName, { forceRefresh: true });
  if (!check.available) {
    return check;
  }

  const cleanName = check.cleanName;
  setLastHeroName(cleanName);

  try {
    const session = await ensureCloudSession(cleanName);
    const key = canonicalHeroKey(cleanName);
    if (!globalRosterMap.has(key)) globalRosterMap.set(key, new Set());
    globalRosterMap.get(key).add(session.userId);

    // Reserve the name immediately on UGS waves_score (score 0) if brand new so nobody else can take it mid-wave
    if (!check.ownedByMe) {
      const dateStr = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      await postPlayerScoreToBoard(session, BOARD_IDS.waves, 0, {
        heroName: cleanName,
        date: dateStr,
        claimed: true
      });
    }
    return { ...check, ownedByMe: true, userId: session.userId };
  } catch {
    // Offline fallback still allows starting locally if not locally taken
    return { ...check, ownedByMe: true };
  }
}

export async function submitGlobalScores(playerName, waves, kills, math) {
  const cleanName = (playerName || 'Hero').trim() || 'Hero';
  setLastHeroName(cleanName);
  saveLocalLeaderboardScore(cleanName, waves, kills, math);

  const dateStr = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const metadata = { heroName: cleanName, date: dateStr };

  try {
    const session = await ensureCloudSession(cleanName);
    await Promise.all([
      postPlayerScoreToBoard(session, BOARD_IDS.waves, waves, metadata),
      postPlayerScoreToBoard(session, BOARD_IDS.kills, kills, metadata),
      postPlayerScoreToBoard(session, BOARD_IDS.math, math, metadata)
    ]);

    return await fetchGlobalLeaderboards({ skipBackfill: true });
  } catch (err) {
    console.warn('[CloudLeaderboard] Score submit queued locally:', err.message);
    const local = readLocalLeaderboards();
    return { online: false, waves: local.waves, kills: local.kills, math: local.math };
  }
}

// ─── Player Run Progress Auto-Save & Resume (Local + Unity Cloud Save) ──────

function readAllLocalSaves() {
  try {
    const raw = localStorage.getItem(LOCAL_SAVES_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeAllLocalSaves(savesMap) {
  try {
    localStorage.setItem(LOCAL_SAVES_STORAGE_KEY, JSON.stringify(savesMap));
  } catch {
    // Ignore
  }
}

export function getLocalSavedRun(heroName) {
  const key = normalizeProfileKey(heroName);
  const all = readAllLocalSaves();
  return all[key] || null;
}

export async function savePlayerRunProgress(heroName, runSnapshot) {
  if (!runSnapshot || runSnapshot.wave < 1) return;
  const cleanName = (heroName || 'Hero').trim() || 'Hero';
  setLastHeroName(cleanName);

  const key = normalizeProfileKey(cleanName);
  const payload = {
    ...runSnapshot,
    playerName: cleanName,
    savedAt: Date.now()
  };

  const all = readAllLocalSaves();
  all[key] = payload;
  writeAllLocalSaves(all);

  // Async mirror to Unity Cloud Save
  try {
    const session = await ensureCloudSession(cleanName);
    await fetch(`${CLOUDSAVE_BASE}/${encodeURIComponent(session.userId)}/items`, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session.idToken}`,
        'UnityEnvironment': UGS_ENV
      },
      body: JSON.stringify({ key: 'active_run_save', value: payload })
    });
  } catch {
    // Local save already succeeded
  }
}

export async function syncCloudSavedRun(heroName) {
  const cleanName = (heroName || '').trim();
  if (!cleanName) return null;
  const localSave = getLocalSavedRun(cleanName);

  // Only query Cloud Save if this browser actually owns a stored session for this Hero Name
  if (!getStoredHeroUserId(cleanName)) {
    return localSave;
  }

  try {
    const session = await ensureCloudSession(cleanName);
    const resp = await fetch(
      `${CLOUDSAVE_BASE}/${encodeURIComponent(session.userId)}/items?keys=active_run_save`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${session.idToken}`,
          'UnityEnvironment': UGS_ENV
        }
      }
    );
    if (resp.ok) {
      const json = await resp.json();
      const item = Array.isArray(json.results) ? json.results.find(r => r.key === 'active_run_save') : null;
      const cloudSave = item && item.value ? item.value : null;
      if (cloudSave && cloudSave.wave >= 1) {
        if (!localSave || (cloudSave.savedAt || 0) > (localSave.savedAt || 0)) {
          const all = readAllLocalSaves();
          all[normalizeProfileKey(cleanName)] = cloudSave;
          writeAllLocalSaves(all);
          return cloudSave;
        }
      }
    }
  } catch {
    // Use local save
  }
  return localSave;
}

export async function clearPlayerRunProgress(heroName) {
  const cleanName = (heroName || 'Hero').trim() || 'Hero';
  const key = normalizeProfileKey(cleanName);
  const all = readAllLocalSaves();
  if (all[key]) {
    delete all[key];
    writeAllLocalSaves(all);
  }

  try {
    const session = await ensureCloudSession(cleanName);
    await fetch(
      `${CLOUDSAVE_BASE}/${encodeURIComponent(session.userId)}/items/active_run_save`,
      {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${session.idToken}`,
          'UnityEnvironment': UGS_ENV
        }
      }
    );
  } catch {
    // Ignore
  }
}
