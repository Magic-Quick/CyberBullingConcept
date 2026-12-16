import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  createInitialState,
  registerPlayer,
  kickPlayer,
  startPrologue,
  startRound,
  submitVote,
  startCountdown,
  evaluateVoteRound,
  hostDecideTieBreak,
  syncEmbeddedGame,
  evaluateEmbeddedGame,
  hostDecideEmbeddedGame,
  pickFairPlayer,
  poleGuessLetter,
  poleGuessWord,
  advanceAfterResult,
  setEndingPreview,
  resetSession,
  buildPublicSnapshot,
} from './shared/engine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DB_PATH = path.join(__dirname, 'data', 'session_db.json');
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

let whitelistConfig = loadWhitelist();
let state = createInitialState(whitelistConfig);
let countdownTimer = null;
const sseClients = new Set();
const onlineConnections = new Map(); // playerId -> Set<res>
const recentRegisteredGrace = new Map(); // playerId -> timestamp (grace while SSE reconnects)
const disconnectTimers = new Map(); // playerId -> Timeout

function getOnlineSet() {
  const now = Date.now();
  const set = new Set();
  for (const [pid, conns] of onlineConnections.entries()) {
    if (conns.size > 0) set.add(pid);
  }
  for (const [pid, until] of recentRegisteredGrace.entries()) {
    if (until > now) set.add(pid);
    else recentRegisteredGrace.delete(pid);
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
        broadcastState();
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
      snapshot: getSnapshot(),
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(dump, null, 2), 'utf8');
  } catch (err) {
    console.error('[DB] Write error:', err.message);
  }
}

function broadcastState() {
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
      if (state.phase === 'round_active') {
        evaluateVoteRound(state);
        broadcastState();
      } else if (state.phase === 'prologue' && state.embeddedGame && state.embeddedGame.kind === 'choices') {
        evaluateEmbeddedGame(state);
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

  if (pathname === '/api/state' && req.method === 'GET') {
    return sendJson(res, 200, getSnapshot());
  }

  if (pathname === '/api/events' && req.method === 'GET') {
    const playerId = urlObj.searchParams.get('playerId') || '';
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    sseClients.add(res);
    if (playerId) markPlayerConnected(playerId, res);
    res.write(`data: ${JSON.stringify(getSnapshot())}\n\n`);
    const keepalive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepalive);
        sseClients.delete(res);
        if (playerId) markPlayerDisconnected(playerId, res);
      }
    }, 20000);
    req.on('close', () => {
      clearInterval(keepalive);
      sseClients.delete(res);
      if (playerId) markPlayerDisconnected(playerId, res);
    });
    return;
  }

  if (pathname.startsWith('/api/') && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);

      if (pathname === '/api/register') {
        whitelistConfig = loadWhitelist();
        state.strictWhitelist = whitelistConfig.strictMode;
        const result = registerPlayer(state, body.name, body.token, whitelistConfig.names);
        if (!result.ok) return sendJson(res, 400, result);
        // Short grace window so newly registered player shows online immediately while SSE attaches
        recentRegisteredGrace.set(result.player.id, Date.now() + 4000);
        broadcastState();
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/vote') {
        const voterId = body.role === 'host' ? 'host' : body.playerId;
        const result = submitVote(state, voterId, body.optionId);
        if (!result.ok) return sendJson(res, 400, result);
        broadcastState();
        return sendJson(res, 200, { ok: true, snapshot: getSnapshot() });
      }

      if (pathname === '/api/host/action') {
        const action = body.action;
        let result = { ok: false, error: 'Неизвестная команда ведущего.' };
        if (action === 'start_prologue') {
          clearCountdownTimer();
          result = startPrologue(state, body.stage || 'opening');
        } else if (action === 'start_round') {
          clearCountdownTimer();
          result = startRound(state, Number(body.roundIndex ?? 0));
        } else if (action === 'start_countdown') {
          result = startCountdown(state, body.seconds);
          if (result.ok) scheduleCountdownEvaluation();
        } else if (action === 'evaluate_round') {
          clearCountdownTimer();
          result = evaluateVoteRound(state);
        } else if (action === 'host_decide') {
          clearCountdownTimer();
          result = hostDecideTieBreak(state, body.optionId);
        } else if (action === 'sync_embedded_game') {
          result = syncEmbeddedGame(state, body.payload);
          if (result.unchanged || result.ignored) {
            return sendJson(res, 200, { ...result, snapshot: getSnapshot() });
          }
        } else if (action === 'evaluate_embedded') {
          clearCountdownTimer();
          result = evaluateEmbeddedGame(state);
        } else if (action === 'host_decide_embedded') {
          clearCountdownTimer();
          result = hostDecideEmbeddedGame(state, body.optionId);
        } else if (action === 'pick_fair_player') {
          result = pickFairPlayer(state, () => crypto.randomInt(0, 1000000) / 1000000);
        } else if (action === 'pole_letter') {
          result = poleGuessLetter(state, body.letter);
        } else if (action === 'pole_word') {
          result = poleGuessWord(state, body.word, body.forceResult || null);
        } else if (action === 'next_step') {
          clearCountdownTimer();
          result = advanceAfterResult(state);
        } else if (action === 'preview_ending') {
          clearCountdownTimer();
          result = setEndingPreview(state, body.endingId);
        } else if (action === 'kick_player') {
          result = kickPlayer(state, body.playerId);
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

server.listen(PORT, '0.0.0.0', () => {
  persistDb();
  console.log('==============================================================');
  console.log(`  CYBERBULLING LIVE GAME SERVER :: http://127.0.0.1:${PORT}`);
  console.log(`  Сайт:      http://127.0.0.1:${PORT}/index.html`);
  console.log(`  Ведущий:   http://127.0.0.1:${PORT}/interactive_game/host.html`);
  console.log(`  Участник:  http://127.0.0.1:${PORT}/interactive_game/play.html`);
  console.log('==============================================================');
});
