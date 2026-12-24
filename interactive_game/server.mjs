import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  createInitialState,
  registerPlayer,
  TAKEN_OVER,
  kickPlayer,
  startPrologue,
  submitVote,
  startCountdown,
  syncEmbeddedGame,
  setSpeaker,
  evaluateEmbeddedGame,
  resolveEmbeddedWhenReady,
  hostDecideEmbeddedGame,
  pickFairPlayer,
  resetSession,
  setTeamCount,
  shuffleTeams,
  moveToTeam,
  saveTeamResult,
  forgetQuestion,
  showGroup,
  endGroups,
  buildPublicSnapshot,
} from './shared/engine.mjs';
import { createStore } from '../tools/art_brief/store.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const pagesOnly = process.env.PAGES_ONLY === '1';
const DB_PATH = process.env.GAME_DB || path.join(__dirname, 'data', pagesOnly ? 'pages_session_db.json' : 'session_db.json');
const artComments = createStore(process.env.ART_COMMENTS || path.join(PROJECT_ROOT, 'docs/guardians_edition/comments/art_brief.comments.json'));
const WHITELIST_PATH = path.join(__dirname, 'config', 'slack_whitelist.json');

const PORT = Number(process.env.PORT || 8890);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ico': 'image/x-icon',
};

function loadWhitelist() {
  try {
    const raw = fs.readFileSync(WHITELIST_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      strictMode: Boolean(parsed.strictMode),
      names: Array.isArray(parsed.names) ? parsed.names : [],
    };
  } catch {
    return { strictMode: false, names: [] };
  }
}

function loadPersistedState(wlConfig) {
  const fresh = createInitialState(wlConfig);
  try {
    if (!fs.existsSync(DB_PATH)) return fresh;
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    const saved = parsed?.state;
    if (!saved || typeof saved !== 'object' || !Array.isArray(saved.players)) return fresh;
    const validPlayers = saved.players.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.token === 'string');
    if (validPlayers.length === 0) return fresh;
    return {
      ...fresh,
      sessionId: typeof saved.sessionId === 'string' ? saved.sessionId : fresh.sessionId,
      players: validPlayers,
      nextPlayerNumber: Number.isInteger(saved.nextPlayerNumber)
        ? Math.max(saved.nextPlayerNumber, validPlayers.reduce((m, p) => Math.max(m, Number(p.number) || 0), 0) + 1)
        : validPlayers.length + 1,
      teamCount: saved.teamCount ?? fresh.teamCount,
      teamResults: saved.teamResults ?? fresh.teamResults,
    };
  } catch (err) {
    console.error('[DB] Restore error:', err.message);
    return fresh;
  }
}

let whitelistConfig = loadWhitelist();
let state = loadPersistedState(whitelistConfig);
let countdownTimer = null;
let broadcastTimer = null;
let lastBroadcastAt = 0;
let lastBroadcastPhaseSig = '';
const BROADCAST_THROTTLE_MS = 200;
const sseClients = new Set();
const onlineConnections = new Map(); // playerId -> Set<res>
const controllers = new Map(); // private connection id -> open SSE response
const disconnectTimers = new Map(); // playerId -> Timeout

function getOnlineSet() {
  const set = new Set();
  for (const [pid, conns] of onlineConnections.entries()) {
    if (conns.size > 0) set.add(pid);
  }
  return set;
}

function markPlayerConnected(playerId, res) {
  if (!playerId) return;
  if (disconnectTimers.has(playerId)) {
    clearTimeout(disconnectTimers.get(playerId));
    disconnectTimers.delete(playerId);
  }
  let set = onlineConnections.get(playerId);
  if (!set) {
    set = new Set();
    onlineConnections.set(playerId, set);
  }
  const wasOffline = set.size === 0;
  set.add(res);
  if (wasOffline && state.players.some((p) => p.id === playerId)) {
    broadcastState();
  }
}

function markPlayerDisconnected(playerId, res) {
  if (!playerId) return;
  const set = onlineConnections.get(playerId);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) {
    onlineConnections.delete(playerId);
    // Small 1.2s grace period so page refresh doesn't flicker offline
    const t = setTimeout(() => {
      disconnectTimers.delete(playerId);
      if (!onlineConnections.has(playerId) && state.players.some((p) => p.id === playerId)) {
        resolveEmbeddedWhenReady(state, getOnlineSet());
        broadcastState(true);
      }
    }, 1200);
    disconnectTimers.set(playerId, t);
  }
}

function getSnapshot() {
  return buildPublicSnapshot(state, getOnlineSet());
}

function persistDb() {
  try {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const dump = {
      savedAt: new Date().toISOString(),
      state: {
        sessionId: state.sessionId,
        players: state.players,
        nextPlayerNumber: state.nextPlayerNumber,
        teamCount: state.teamCount,
        teamResults: state.teamResults,
      },
      snapshot: getSnapshot(),
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(dump, null, 2), 'utf8');
  } catch (err) {
    console.error('[DB] Write error:', err.message);
  }
}

function flushBroadcastState() {
  lastBroadcastAt = Date.now();
  if (broadcastTimer) {
    clearTimeout(broadcastTimer);
    broadcastTimer = null;
  }
  persistDb();
  const payload = `data: ${JSON.stringify(getSnapshot())}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function broadcastState(force = false) {
  const phaseSig = JSON.stringify([
    state.sessionId,
    state.phase,
    state.players.length,
    state.embeddedGame?.key,
    state.embeddedGame?.attemptSig,
    state.embeddedGame?.resolvedOptionId,
    Boolean(state.embeddedGame?.tieBreak),
    state.countdown?.active,
    state.countdown?.endsAt,
    state.selectedPlayer?.id,
  ]);
  const urgent = force || phaseSig !== lastBroadcastPhaseSig;
  lastBroadcastPhaseSig = phaseSig;
  const elapsed = Date.now() - lastBroadcastAt;
  if (urgent || elapsed >= BROADCAST_THROTTLE_MS) {
    flushBroadcastState();
  } else if (!broadcastTimer) {
    broadcastTimer = setTimeout(() => {
      broadcastTimer = null;
      flushBroadcastState();
    }, BROADCAST_THROTTLE_MS - elapsed);
  }
}

function clearCountdownTimer() {
  if (countdownTimer) {
    clearTimeout(countdownTimer);
    countdownTimer = null;
  }
}

function scheduleCountdownEvaluation() {
  clearCountdownTimer();
  if (!state.countdown.active || !state.countdown.endsAt) return;
  const delay = Math.max(50, state.countdown.endsAt - Date.now());
  countdownTimer = setTimeout(() => {
    countdownTimer = null;
    if (state.countdown.active) {
      if (state.phase === 'prologue' && state.embeddedGame && state.embeddedGame.kind === 'choices') {
        evaluateEmbeddedGame(state, getOnlineSet());
        broadcastState();
      }
    }
  }, delay);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1024 * 256) {
        reject(new Error('Body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(JSON.stringify(data));
}

function serveStatic(req, res, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  if (decoded === '/') decoded = '/index.html';
  if (decoded === '/host') decoded = '/interactive_game/host.html';
  if (decoded === '/play') decoded = '/interactive_game/play.html';

  const absPath = path.resolve(PROJECT_ROOT, '.' + decoded);
  if (!absPath.startsWith(PROJECT_ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
    res.writeHead(404);
    return res.end('Not Found');
  }

  const stat = fs.statSync(absPath);
  const ext = path.extname(absPath).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';

  // Support Range requests for audio/video seeking
  const range = req.headers.range;
  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    if (match) {
      const start = parseInt(match[1], 10);
      const end = match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
      if (start >= stat.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        return res.end();
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': contentType,
      });
      return fs.createReadStream(absPath, { start, end }).pipe(res);
    }
  }

  const noCacheExts = new Set(['.html', '.js', '.mjs', '.css', '.json']);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': noCacheExts.has(ext) ? 'no-store, no-cache, must-revalidate' : 'public, max-age=3600',
  });
  fs.createReadStream(absPath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;
  if (pagesOnly && (!['/api/events','/api/health','/api/state','/api/register','/api/vote','/api/host/action'].includes(pathname)
      || req.headers.origin && req.headers.origin !== 'https://magic-quick.github.io')) {
    res.writeHead(403);
    return res.end();
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    });
    return res.end();
  }

  // API endpoints
  if (pathname === '/api/health' && req.method === 'GET') {
    const snap = getSnapshot();
    return sendJson(res, 200, {
      ok: true,
      mode: 'live-server',
      playersCount: snap.players.length,
      onlineCount: snap.onlineCount,
      phase: state.phase,
    });
  }

  if (pathname === '/api/art-comments' && req.method === 'GET') {
    try {
      return sendJson(res, 200, { ok: true, comments: artComments.list() });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message });
    }
  }

  if (pathname === '/api/state' && req.method === 'GET') {
    return sendJson(res, 200, getSnapshot());
  }

  if (pathname === '/api/events' && req.method === 'GET') {
    const connectionId = crypto.randomUUID();
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    sseClients.add(res);
    controllers.set(connectionId, res);
    res.write(`event: controller\ndata: ${connectionId}\n\n`);
    res.write(`data: ${JSON.stringify(getSnapshot())}\n\n`);
    const keepalive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepalive);
        sseClients.delete(res);
        res.destroy();
      }
    }, 20000);
    res.on('close', () => {
      controllers.delete(connectionId);
      clearInterval(keepalive);
      sseClients.delete(res);
      if (res.playerId) markPlayerDisconnected(res.playerId, res);
    });
    return;
  }

  if (pathname.startsWith('/api/') && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);

      if (pathname === '/api/art-comments') {
        return sendJson(res, 200, { ok: true, comment: artComments.add(body) });
      }

      if (pathname === '/api/register') {
        whitelistConfig = loadWhitelist();
        state.strictWhitelist = whitelistConfig.strictMode;
        const controller = controllers.get(body.connectionId);
        if (!controller || controller.destroyed) return sendJson(res, 409, {ok:false, error:'Связь с игрой прервана. Обновите страницу.'});
        const current = state.players.find(p => p.id === controller.playerId);
        const online = getOnlineSet();
        if (current) online.delete(current.id);
        const result = registerPlayer(state, current?.name ?? body.name, current?.token ?? body.token, whitelistConfig.names, online, body.takeover === true);
        if (!result.ok) return sendJson(res, result.code === 'NAME_IN_USE' ? 409 : 400, result);
        if (body.takeover === true) {
          const seat = onlineConnections.get(result.player.id);
          for (const old of [...(seat ?? [])]) if (old !== controller) {
            old.write(`event: seat\ndata: ${JSON.stringify(TAKEN_OVER)}\n\n`);
            old.playerId = null;
            seat.delete(old);
          }
        }
        if (!current) {
          controller.playerId = result.player.id;
          markPlayerConnected(result.player.id, controller);
        }
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/vote') {
        const voterId = body.role === 'host' ? 'host' : body.playerId;
        if (body.role !== 'host' && (!voterId || controllers.get(body.connectionId)?.playerId !== voterId))
          return sendJson(res, 403, {ok:false, error:'Пульт отключён. Войдите в игру заново.'});
        const result = submitVote(state, voterId, body.optionId);
        if (!result.ok) return sendJson(res, 400, result);
        resolveEmbeddedWhenReady(state, getOnlineSet());
        broadcastState();
        return sendJson(res, 200, { ok: true, snapshot: getSnapshot() });
      }

      if (pathname === '/api/host/action') {
        const action = body.action;
        let result = { ok: false, error: 'Неизвестная команда ведущего.' };
        if (action === 'start_prologue') {
          clearCountdownTimer();
          result = startPrologue(state, body.stage || 'opening');
        } else if (action === 'start_countdown') {
          result = startCountdown(state, body.seconds);
          if (result.ok) scheduleCountdownEvaluation();
        } else if (action === 'sync_embedded_game') {
          result = syncEmbeddedGame(state, body.payload);
          if (result.unchanged || result.ignored) {
            return sendJson(res, 200, { ...result, snapshot: getSnapshot() });
          }
        } else if (action === 'set_speaker') {
          result = setSpeaker(state, body.on);
        } else if (action === 'evaluate_embedded') {
          clearCountdownTimer();
          result = evaluateEmbeddedGame(state, getOnlineSet(), body.force === true);
        } else if (action === 'host_decide_embedded') {
          clearCountdownTimer();
          result = hostDecideEmbeddedGame(state, body.optionId);
        } else if (action === 'pick_fair_player') {
          result = pickFairPlayer(state, () => crypto.randomInt(0, 1000000) / 1000000);
        } else if (action === 'kick_player') {
          result = kickPlayer(state, body.playerId);
        } else if (action === 'set_team_count') {
          result = setTeamCount(state, body.count, getOnlineSet());
        } else if (action === 'shuffle_teams') {
          result = shuffleTeams(state, getOnlineSet());
        } else if (action === 'move_to_team') {
          result = moveToTeam(state, body.playerId, body.team);
        } else if (action === 'save_team_result') {
          result = saveTeamResult(state, body);
        } else if (action === 'forget_question') {
          result = forgetQuestion(state, body);
        } else if (action === 'show_group') {
          result = showGroup(state, body);
        } else if (action === 'end_groups') {
          result = endGroups(state);
        } else if (action === 'reset_session') {
          clearCountdownTimer();
          whitelistConfig = loadWhitelist();
          result = resetSession(state, body.keepPlayers !== false, whitelistConfig);
        }
        if (!result.ok) return sendJson(res, 400, result);
        broadcastState();
        return sendJson(res, 200, { ...result, snapshot: getSnapshot() });
      }

      return sendJson(res, 404, { ok: false, error: 'Unknown API endpoint' });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  serveStatic(req, res, pathname);
});

server.listen(PORT, pagesOnly ? '127.0.0.1' : '0.0.0.0', () => {
  persistDb();
  console.log('==============================================================');
  console.log(`  CYBERBULLING LIVE GAME SERVER :: http://127.0.0.1:${PORT}`);
  console.log(`  Сайт:      http://127.0.0.1:${PORT}/index.html`);
  console.log(`  Ведущий:   http://127.0.0.1:${PORT}/interactive_game/host.html`);
  console.log(`  Участник:  http://127.0.0.1:${PORT}/interactive_game/play.html`);
  console.log('==============================================================');
});
