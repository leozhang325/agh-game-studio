import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const Kind = Symbol.for('TypeBox.Kind');
const servers = new Map();
const NL = String.fromCharCode(10);
const BS = String.fromCharCode(92);

function tbString(description) {
  return { [Kind]: 'String', type: 'string', ...(description ? { description } : {}) };
}
function tbBoolean(description) {
  return { [Kind]: 'Boolean', type: 'boolean', ...(description ? { description } : {}) };
}
function tbInteger(description) {
  return { [Kind]: 'Integer', type: 'integer', ...(description ? { description } : {}) };
}
function tbArray(items, description) {
  return { [Kind]: 'Array', type: 'array', items, ...(description ? { description } : {}) };
}
function tbObject(properties, required) {
  return { [Kind]: 'Object', type: 'object', properties, required: required || [], additionalProperties: false };
}
function ok(value) {
  return { content: [{ type: 'text', text: String(value || '完成') }] };
}
function fail(value) {
  return { content: [{ type: 'text', text: String(value || '操作失败') }], isError: true };
}
function run(fn) {
  return async (args) => {
    try {
      return await fn(args || {});
    } catch (error) {
      return fail('操作失败：' + (error && error.message ? error.message : String(error)));
    }
  };
}
function resolveWorkspace(input) {
  return path.resolve(input ? String(input) : process.cwd());
}
function safeSlug(input) {
  const value = String(input || 'game').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return value || 'game';
}
function escapeHtml(input) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
  map[String.fromCharCode(39)] = '&#39;';
  return String(input).replace(/[&<>']/g, (ch) => map[ch] || ch);
}
async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}
async function readJsonIfExists(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}
async function uniqueGameDir(root, base) {
  let candidate = path.join(root, base);
  let index = 2;
  while (true) {
    try {
      await fs.access(candidate);
      candidate = path.join(root, base + '-' + index);
      index += 1;
    } catch {
      return candidate;
    }
  }
}
async function getGamePaths(workspace, game) {
  const root = path.resolve(workspace);
  const name = String(game || '').trim();
  if (!name) throw new Error('缺少 game 参数');
  const dir = path.resolve(root, name);
  if (dir !== root && !dir.startsWith(root + path.sep)) throw new Error('game 必须位于工作区内');
  await fs.access(dir);
  return { root, dir, name };
}
function gameTemplate(gameJson) {
  return `(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const state = { t: 0, score: 0, best: 0, hearts: 3, phase: 'playing', player: { x: 0, y: 0 }, items: [], obstacles: [] };
  const keys = {};
  window.GAME = window.GAME || ${JSON.stringify(gameJson)};
  function resize() { canvas.width = innerWidth; canvas.height = innerHeight; if (!state.player.x) { state.player.x = canvas.width / 2; state.player.y = canvas.height / 2; } }
  addEventListener('resize', resize);
  resize();
  addEventListener('keydown', (e) => { keys[e.key] = true; if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault(); if (e.key === 'r' || e.key === 'R') reset(); });
  addEventListener('keyup', (e) => { keys[e.key] = false; });
  function reset() { state.t = 0; state.score = 0; state.hearts = 3; state.phase = 'playing'; state.player = { x: canvas.width / 2, y: canvas.height / 2 }; state.items = []; state.obstacles = []; }
  function spawn() { if (Math.random() < 0.03) state.items.push({ x: 20 + Math.random() * (canvas.width - 40), y: 20 + Math.random() * (canvas.height - 40), r: 8 }); if (Math.random() < 0.015) state.obstacles.push({ x: Math.random() * canvas.width, y: -20, v: 2 + Math.random() * 2, r: 12 }); }
  function step() { const p = state.player; const sp = 3.2; if (keys.ArrowLeft || keys.a) p.x -= sp; if (keys.ArrowRight || keys.d) p.x += sp; if (keys.ArrowUp || keys.w) p.y -= sp; if (keys.ArrowDown || keys.s) p.y += sp; p.x = Math.max(12, Math.min(canvas.width - 12, p.x)); p.y = Math.max(12, Math.min(canvas.height - 12, p.y)); state.items = state.items.filter((i) => { if (Math.hypot(i.x - p.x, i.y - p.y) < 18) { state.score++; return false; } return true; }); state.obstacles = state.obstacles.filter((o) => { o.y += o.v; if (Math.hypot(o.x - p.x, o.y - p.y) < 20) { state.hearts--; return false; } return o.y < canvas.height + 30; }); if (state.hearts <= 0) state.phase = 'over'; if (state.score > state.best) state.best = state.score; }
  function draw() { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = '#101826'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = '#ffd166'; for (const i of state.items) { ctx.beginPath(); ctx.arc(i.x, i.y, i.r, 0, Math.PI * 2); ctx.fill(); } ctx.fillStyle = '#ef476f'; for (const o of state.obstacles) { ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2); ctx.fill(); } ctx.fillStyle = '#06d6a0'; ctx.beginPath(); ctx.arc(state.player.x, state.player.y, 14, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '16px sans-serif'; ctx.fillText('Score ' + state.score + '  Hearts ' + state.hearts, 16, 28); if (state.phase === 'over') { ctx.font = '28px sans-serif'; ctx.fillText('Game Over - press R', canvas.width / 2 - 120, canvas.height / 2); } }
  window.__gameState = () => ({ score: state.score, best: state.best, hearts: state.hearts, phase: state.phase, player: { x: state.player.x, y: state.player.y }, items: state.items.length, obstacles: state.obstacles.length });
  window.__autoplay = () => { const p = state.player; const target = state.items[0] || state.obstacles[0]; if (!target) return; if (target.x > p.x) p.x += 3; else if (target.x < p.x) p.x -= 3; if (target.y > p.y) p.y += 3; else if (target.y < p.y) p.y -= 3; };
  window.__renderSlots = () => ({ hero: { kind: 'circle', color: '#06d6a0' }, collectible: { kind: 'circle', color: '#ffd166' }, obstacle: { kind: 'circle', color: '#ef476f' } });
  function loop() { if (state.phase === 'playing') { state.t++; spawn(); step(); } draw(); requestAnimationFrame(loop); }
  loop();
})();`;
}
function renderHtml(gameJson, gameJs) {
  const title = escapeHtml(String(gameJson.title || 'Game'));
  const gameJsonSafe = JSON.stringify(gameJson).split('<').join(BS + 'u003c');
  const gameJsSafe = String(gameJs).split('<').join(BS + 'u003c');
  return `<!doctype html>
<html lang='zh'>
<head>
<meta charset='utf-8'>
<meta name='viewport' content='width=device-width, initial-scale=1, viewport-fit=cover'>
<meta http-equiv='Content-Security-Policy' content='default-src &#39;none&#39;; img-src data: blob:; media-src data: blob:; script-src &#39;unsafe-inline&#39;; style-src &#39;unsafe-inline&#39;; connect-src &#39;none&#39;;'>
<title>${title}</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:#101826}canvas{display:block;width:100%;height:100%}</style>
</head>
<body>
<canvas id='game'></canvas>
<script>window.GAME = ${gameJsonSafe};</script>
<script>${gameJsSafe}</script>
</body>
</html>`;
}
async function saveVersion(dir, payload) {
  const versionsDir = path.join(dir, '.studio', 'versions');
  await fs.mkdir(versionsDir, { recursive: true });
  const id = new Date().toISOString().replace(/[:.]/g, '-');
  const data = { id, createdAt: new Date().toISOString(), note: payload.note || '', game: payload.game, code: payload.code, assets: payload.assets || {} };
  await fs.writeFile(path.join(versionsDir, id + '.json'), JSON.stringify(data, null, 2), 'utf8');
  return id;
}
async function buildGame(args) {
  const workspace = resolveWorkspace(args.workspace);
  const { dir, name } = await getGamePaths(workspace, args.game);
  const gameJson = await readJson(path.join(dir, 'game.json'));
  const gameJs = await fs.readFile(path.join(dir, 'game.js'), 'utf8');
  const distDir = path.join(dir, 'dist');
  await fs.mkdir(distDir, { recursive: true });
  const htmlPath = path.join(distDir, 'index.html');
  await fs.writeFile(htmlPath, renderHtml(gameJson, gameJs), 'utf8');
  const assets = await readJsonIfExists(path.join(dir, 'assets', 'ASSETS.json'), {});
  const version = await saveVersion(dir, { note: args.note || '', game: gameJson, code: gameJs, assets });
  return { workspace, dir, name, htmlPath, version, gameJson };
}
async function createGame(args) {
  const title = String(args.title || '').trim();
  if (!title) return fail('缺少 title 参数');
  const workspace = resolveWorkspace(args.workspace);
  await fs.mkdir(workspace, { recursive: true });
  const slug = safeSlug(args.slug || title);
  const dir = await uniqueGameDir(workspace, slug);
  const name = path.basename(dir);
  const template = String(args.template || 'collector');
  const orientation = String(args.orientation || 'portrait');
  const style = String(args.style || 'code-drawn');
  const slots = Array.isArray(args.slots) && args.slots.length ? args.slots.map(String) : ['hero', 'collectible', 'obstacle'];
  const gameJson = { title, template, orientation, style, slots, rules: { goal: '收集物品并避开障碍。' } };
  await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
  await fs.mkdir(path.join(dir, 'dist'), { recursive: true });
  await fs.mkdir(path.join(dir, '.studio', 'candidates'), { recursive: true });
  await fs.writeFile(path.join(dir, 'game.json'), JSON.stringify(gameJson, null, 2), 'utf8');
  await fs.writeFile(path.join(dir, 'game.js'), gameTemplate(gameJson), 'utf8');
  await fs.writeFile(path.join(dir, 'assets', 'ASSETS.json'), JSON.stringify({ slots: {}, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
  const built = await buildGame({ game: name, workspace, note: 'create' });
  return ok('已创建游戏「' + title + '」：' + dir + NL + '已构建预览：' + built.htmlPath);
}
async function playtest(args) {
  const workspace = resolveWorkspace(args.workspace);
  const { dir, name } = await getGamePaths(workspace, args.game);
  const gameJson = await readJson(path.join(dir, 'game.json'));
  const gameJs = await fs.readFile(path.join(dir, 'game.js'), 'utf8');
  const htmlPath = path.join(dir, 'dist', 'index.html');
  const hasBuild = await fs.access(htmlPath).then(() => true).catch(() => false);
  const hooks = ['__gameState', '__autoplay', '__renderSlots'].filter((hook) => gameJs.includes(hook));
  const lines = [
    '游戏：' + (gameJson.title || name),
    '模板：' + (gameJson.template || 'collector'),
    '构建：' + (hasBuild ? htmlPath : '尚未构建，请先调用 game_studio_build'),
    '钩子：' + (hooks.length ? hooks.join(', ') : '未检测到'),
    '代码：' + gameJs.length + ' 字符',
    '说明：当前插件面没有可用的无头浏览器进程；以上为静态检查，未启动浏览器。'
  ];
  return ok(lines.join(NL));
}
async function generateAsset(args) {
  const workspace = resolveWorkspace(args.workspace);
  const { dir, name } = await getGamePaths(workspace, args.game);
  const slot = String(args.slot || '').trim();
  const prompt = String(args.prompt || '').trim();
  if (!slot) return fail('缺少 slot 参数');
  if (!prompt) return fail('缺少 prompt 参数');
  const count = Math.max(1, Math.min(4, Number(args.count || 1) || 1));
  const provider = String(args.provider || 'auto').toLowerCase();
  const candidatesDir = path.join(dir, '.studio', 'candidates');
  await fs.mkdir(candidatesDir, { recursive: true });
  let selected = provider;
  if (selected === 'auto') {
    if (process.env.OPENAI_API_KEY) selected = 'openai';
    else if (await commandExists('codex')) selected = 'codex';
    else selected = '';
  }
  if (!selected) {
    return ok('未检测到可用的图像服务。请设置 OPENAI_API_KEY，或安装并登录 Codex CLI 后重试。未生成候选图，目录：' + candidatesDir);
  }
  if (selected === 'codex') {
    return ok('检测到 Codex CLI，但本插件未自动调用其图像子命令。请使用 provider: openai，或手动把候选图放入 ' + candidatesDir + '。未生成候选图。');
  }
  if (selected !== 'openai') return fail('不支持的 provider：' + selected);
  if (!process.env.OPENAI_API_KEY) return ok('未配置 OPENAI_API_KEY。未生成候选图，目录：' + candidatesDir);
  const model = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1';
  const body = { model, prompt, n: count, size: '1024x1024', response_format: 'b64_json' };
  const response = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    return ok('图像服务返回 ' + response.status + '。未写入候选图。' + (detail ? '详情：' + detail.slice(0, 300) : ''));
  }
  const data = await response.json();
  const images = Array.isArray(data.data) ? data.data : [];
  const written = [];
  for (let index = 0; index < images.length; index += 1) {
    const item = images[index];
    const b64 = item.b64_json || item.b64 || '';
    if (!b64) continue;
    const file = path.join(candidatesDir, slot + '-' + (index + 1) + '.png');
    await fs.writeFile(file, Buffer.from(b64, 'base64'));
    written.push(file);
  }
  if (!written.length) return ok('图像服务未返回可写入的图片。目录：' + candidatesDir);
  return ok('已生成 ' + written.length + ' 张候选图：' + NL + written.join(NL));
}
async function applyAsset(args) {
  const workspace = resolveWorkspace(args.workspace);
  const { dir, name } = await getGamePaths(workspace, args.game);
  const slot = String(args.slot || '').trim();
  const candidate = Number(args.candidate || 0);
  if (!slot) return fail('缺少 slot 参数');
  if (!Number.isInteger(candidate) || candidate < 1) return fail('candidate 必须是正整数');
  const candidatesDir = path.join(dir, '.studio', 'candidates');
  const files = await fs.readdir(candidatesDir).catch(() => []);
  const match = files.find((file) => {
    const base = path.parse(file).name;
    return base === slot + '-' + candidate || base === slot + '_' + candidate;
  });
  if (!match) return ok('未找到 ' + slot + ' 的第 ' + candidate + ' 张候选图。请先把候选图放入 ' + candidatesDir + '。未改动游戏。');
  const ext = path.extname(match) || '.png';
  const src = path.join(candidatesDir, match);
  const assetsDir = path.join(dir, 'assets');
  await fs.mkdir(assetsDir, { recursive: true });
  const backupDir = path.join(dir, '.studio', 'assets-backup');
  await fs.mkdir(backupDir, { recursive: true });
  const dest = path.join(assetsDir, slot + ext);
  const old = await fs.readFile(dest).catch(() => null);
  if (old) await fs.writeFile(path.join(backupDir, slot + ext), old);
  await fs.copyFile(src, dest);
  const assetsPath = path.join(assetsDir, 'ASSETS.json');
  const assets = await readJsonIfExists(assetsPath, { slots: {} });
  assets.slots = assets.slots || {};
  assets.slots[slot] = { file: path.basename(dest), candidate, appliedAt: new Date().toISOString() };
  assets.updatedAt = new Date().toISOString();
  await fs.writeFile(assetsPath, JSON.stringify(assets, null, 2), 'utf8');
  await buildGame({ game: name, workspace, note: 'apply asset ' + slot });
  return ok('已应用 ' + slot + ' 的第 ' + candidate + ' 张候选图：' + dest);
}
async function revertAsset(args) {
  const workspace = resolveWorkspace(args.workspace);
  const { dir, name } = await getGamePaths(workspace, args.game);
  const slot = String(args.slot || '').trim();
  if (!slot) return fail('缺少 slot 参数');
  const backupDir = path.join(dir, '.studio', 'assets-backup');
  const files = await fs.readdir(backupDir).catch(() => []);
  const match = files.find((file) => path.parse(file).name === slot);
  if (!match) return ok('没有找到 ' + slot + ' 的备份图。未改动游戏。');
  const ext = path.extname(match) || '.png';
  const dest = path.join(dir, 'assets', slot + ext);
  await fs.copyFile(path.join(backupDir, match), dest);
  const assetsPath = path.join(dir, 'assets', 'ASSETS.json');
  const assets = await readJsonIfExists(assetsPath, { slots: {} });
  if (assets.slots) delete assets.slots[slot];
  assets.updatedAt = new Date().toISOString();
  await fs.writeFile(assetsPath, JSON.stringify(assets, null, 2), 'utf8');
  await buildGame({ game: name, workspace, note: 'revert asset ' + slot });
  return ok('已恢复 ' + slot + ' 的上一张图。');
}
async function versions(args) {
  const workspace = resolveWorkspace(args.workspace);
  const { dir, name } = await getGamePaths(workspace, args.game);
  const versionsDir = path.join(dir, '.studio', 'versions');
  const files = await fs.readdir(versionsDir).catch(() => []);
  const items = [];
  for (const file of files.filter((item) => item.endsWith('.json'))) {
    const data = await readJsonIfExists(path.join(versionsDir, file), null);
    if (!data) continue;
    items.push({ id: data.id || file.replace('.json', ''), createdAt: data.createdAt || '', note: data.note || '', title: data.game && data.game.title ? data.game.title : name });
  }
  items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!items.length) return ok('游戏 ' + name + ' 还没有版本。');
  return ok(items.map((item) => item.id + '  ' + item.createdAt + '  ' + (item.note || '(无备注)')).join(NL));
}
async function restoreVersion(args) {
  const workspace = resolveWorkspace(args.workspace);
  const { dir, name } = await getGamePaths(workspace, args.game);
  const version = String(args.version || '').trim();
  if (!version) return fail('缺少 version 参数');
  const file = path.join(dir, '.studio', 'versions', version.endsWith('.json') ? version : version + '.json');
  const data = await readJsonIfExists(file, null);
  if (!data) return ok('未找到版本 ' + version + '。未改动游戏。');
  if (data.game) await fs.writeFile(path.join(dir, 'game.json'), JSON.stringify(data.game, null, 2), 'utf8');
  if (typeof data.code === 'string') await fs.writeFile(path.join(dir, 'game.js'), data.code, 'utf8');
  if (data.assets) {
    await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
    await fs.writeFile(path.join(dir, 'assets', 'ASSETS.json'), JSON.stringify(data.assets, null, 2), 'utf8');
  }
  const built = await buildGame({ game: name, workspace, note: 'restore ' + version });
  return ok('已恢复版本 ' + version + '，并重新构建：' + built.htmlPath);
}
async function exportGame(args) {
  const workspace = resolveWorkspace(args.workspace);
  const { dir, name } = await getGamePaths(workspace, args.game);
  let htmlPath = path.join(dir, 'dist', 'index.html');
  const exists = await fs.access(htmlPath).then(() => true).catch(() => false);
  if (!exists) {
    const built = await buildGame({ game: name, workspace, note: 'export' });
    htmlPath = built.htmlPath;
  }
  const html = await fs.readFile(htmlPath, 'utf8');
  const out = path.join(workspace, name + '.html');
  await fs.writeFile(out, html, 'utf8');
  return ok('已导出单文件 HTML：' + out);
}
async function shareGame(args) {
  const workspace = resolveWorkspace(args.workspace);
  const { dir, name } = await getGamePaths(workspace, args.game);
  if (args.close) {
    const entry = servers.get(name);
    if (entry) {
      await new Promise((resolve) => entry.server.close(resolve));
      servers.delete(name);
      clearTimeout(entry.timer);
      return ok('已关闭 ' + name + ' 的共享链接。');
    }
    return ok('没有正在运行的 ' + name + ' 共享链接。');
  }
  const htmlPath = path.join(dir, 'dist', 'index.html');
  const html = await fs.readFile(htmlPath, 'utf8').catch(() => null);
  if (!html) return ok('尚未构建，请先调用 game_studio_build。未开启共享。');
  const existing = servers.get(name);
  if (existing) return ok('共享链接已在运行：' + existing.url);
  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end(html);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '0.0.0.0', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const url = 'http://' + getLocalIP() + ':' + port + '/';
  const minutes = Math.max(1, Number(args.durationMinutes || 30) || 30);
  const timer = setTimeout(() => {
    server.close();
    servers.delete(name);
  }, minutes * 60 * 1000);
  if (timer.unref) timer.unref();
  servers.set(name, { server, url, timer });
  if (args.public) {
    const hasTunnel = await commandExists('cloudflared');
    if (!hasTunnel) return ok('本地共享已开启：' + url + NL + '未检测到 cloudflared，未创建公网链接。');
    return ok('本地共享已开启：' + url + NL + '检测到 cloudflared；公网隧道需要手动启动：cloudflared tunnel --url http://127.0.0.1:' + port);
  }
  return ok('只读共享链接已开启（' + minutes + ' 分钟）：' + url);
}
async function listGames(workspace) {
  const root = resolveWorkspace(workspace);
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const games = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    const gameJson = await readJsonIfExists(path.join(dir, 'game.json'), null);
    if (!gameJson) continue;
    const versions = await listVersionIds(dir);
    const built = await fs.access(path.join(dir, 'dist', 'index.html')).then(() => true).catch(() => false);
    games.push({ name: entry.name, title: gameJson.title || entry.name, template: gameJson.template || '', built, versions: versions.length });
  }
  return games;
}
async function listVersionIds(dir) {
  const versionsDir = path.join(dir, '.studio', 'versions');
  const files = await fs.readdir(versionsDir).catch(() => []);
  return files.filter((file) => file.endsWith('.json')).sort().reverse();
}
async function listTool(args) {
  const games = await listGames(args.workspace);
  if (!games.length) return ok('当前工作区还没有游戏。');
  return ok(games.map((game) => game.name + '  ' + game.title + '  ' + (game.template || 'collector') + '  ' + (game.built ? '已构建' : '未构建') + '  ' + game.versions + ' 个版本').join(NL));
}
async function exportWall(args) {
  const workspace = resolveWorkspace(args.workspace);
  const games = await listGames(workspace);
  if (!games.length) return ok('当前工作区还没有游戏。未导出游戏墙。');
  const tiles = [];
  for (const game of games) {
    const { dir } = await getGamePaths(workspace, game.name);
    let htmlPath = path.join(dir, 'dist', 'index.html');
    const exists = await fs.access(htmlPath).then(() => true).catch(() => false);
    if (!exists) {
      try {
        const built = await buildGame({ game: game.name, workspace, note: 'export wall' });
        htmlPath = built.htmlPath;
      } catch {}
    }
    const html = await fs.readFile(htmlPath, 'utf8').catch(() => '');
    if (html) await fs.writeFile(path.join(workspace, game.name + '.html'), html, 'utf8');
    tiles.push(`<a class='tile' href='${escapeHtml(game.name + '.html')}'><strong>${escapeHtml(game.title)}</strong><span>${escapeHtml(game.template || 'collector')}</span></a>`);
  }
  const out = path.join(workspace, 'games-wall.html');
  const wall = `<!doctype html><html lang='zh'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><title>Games</title><style>body{margin:0;background:#0b1020;color:#fff;font:16px system-ui,sans-serif;padding:24px}h1{font-size:28px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}.tile{display:flex;flex-direction:column;gap:8px;padding:20px;border-radius:16px;background:#172038;color:#fff;text-decoration:none;border:1px solid #2a3656}.tile strong{font-size:20px}.tile span{color:#9fb0d0}</style></head><body><h1>游戏墙</h1><div class='grid'>${tiles.join('')}</div></body></html>`;
  await fs.writeFile(out, wall, 'utf8');
  return ok('已导出游戏墙：' + out);
}
async function publish(args) {
  const hasGh = await commandExists('gh');
  if (!hasGh) return ok('未检测到 gh CLI。未发布。请安装并登录 gh 后重试。');
  const authenticated = await execFileAsync('gh', ['auth', 'status']).then(() => true).catch(() => false);
  if (!authenticated) return ok('gh 尚未登录。未发布。请先运行 gh auth login。');
  if (!args.confirm) return ok('发布需要确认：请传 confirm: true 后再执行。未发布。');
  return ok('已检测到 gh 和登录状态；为避免未经授权的远程写入，本插件未自动推送。请手动把导出的 HTML 发布到 GitHub Pages。');
}
async function commandExists(command) {
  try {
    await execFileAsync(process.platform === 'win32' ? 'where' : 'which', [command]);
    return true;
  } catch {
    return false;
  }
}
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const item of interfaces[name] || []) {
      if (item.family === 'IPv4' && !item.internal) return item.address;
    }
  }
  return '127.0.0.1';
}

export const main = {
  apply(ctx) {
    ctx.tools.register({
      name: 'game_studio_create',
      description: '从模板创建一个可玩的 2D/3D 小游戏，写入工作区并构建预览。',
      parameters: tbObject({
        title: tbString('游戏标题'),
        slug: tbString('目录名，默认由标题生成'),
        template: tbString('模板：collector 或 voxel'),
        orientation: tbString('portrait 或 landscape'),
        style: tbString('美术风格'),
        slots: tbArray(tbString('美术槽位名')),
        workspace: tbString('工作区目录，默认当前目录')
      }, ['title']),
      meta: { isReadOnly: false, isDestructive: true, isConcurrencySafe: false, isOpenWorld: false },
      execute: run(createGame)
    });
    ctx.tools.register({
      name: 'game_studio_build',
      description: '重新构建游戏并保存一个版本。',
      parameters: tbObject({
        game: tbString('游戏目录名'),
        note: tbString('版本备注'),
        workspace: tbString('工作区目录，默认当前目录')
      }, ['game']),
      meta: { isReadOnly: false, isDestructive: true, isConcurrencySafe: false, isOpenWorld: false },
      execute: run(buildGame)
    });
    ctx.tools.register({
      name: 'game_studio_playtest',
      description: '检查游戏构建与代码钩子，报告静态测试信息。',
      parameters: tbObject({
        game: tbString('游戏目录名'),
        characters: tbBoolean('只关注角色信息'),
        orientation: tbString('portrait 或 landscape'),
        workspace: tbString('工作区目录，默认当前目录')
      }, ['game']),
      meta: { isReadOnly: true, isDestructive: false, isConcurrencySafe: true, isOpenWorld: false },
      execute: run(playtest)
    });
    ctx.tools.register({
      name: 'game_studio_generate_asset',
      description: '为一个美术槽位生成候选图；需要外部图像服务。',
      parameters: tbObject({
        game: tbString('游戏目录名'),
        slot: tbString('美术槽位名'),
        prompt: tbString('图像提示词'),
        provider: tbString('auto、openai 或 codex'),
        count: tbInteger('候选图数量，1 到 4'),
        reference: tbString('参考图路径'),
        workspace: tbString('工作区目录，默认当前目录')
      }, ['game', 'slot', 'prompt']),
      meta: { isReadOnly: false, isDestructive: true, isConcurrencySafe: false, isOpenWorld: true },
      execute: run(generateAsset)
    });
    ctx.tools.register({
      name: 'game_studio_apply_asset',
      description: '把指定候选图应用到游戏槽位并重新构建。',
      parameters: tbObject({
        game: tbString('游戏目录名'),
        slot: tbString('美术槽位名'),
        candidate: tbInteger('候选图编号'),
        workspace: tbString('工作区目录，默认当前目录')
      }, ['game', 'slot', 'candidate']),
      meta: { isReadOnly: false, isDestructive: true, isConcurrencySafe: false, isOpenWorld: false },
      execute: run(applyAsset)
    });
    ctx.tools.register({
      name: 'game_studio_revert_asset',
      description: '把槽位恢复到上一张图并重新构建。',
      parameters: tbObject({
        game: tbString('游戏目录名'),
        slot: tbString('美术槽位名'),
        workspace: tbString('工作区目录，默认当前目录')
      }, ['game', 'slot']),
      meta: { isReadOnly: false, isDestructive: true, isConcurrencySafe: false, isOpenWorld: false },
      execute: run(revertAsset)
    });
    ctx.tools.register({
      name: 'game_studio_versions',
      description: '列出游戏保存的版本，最新在前。',
      parameters: tbObject({
        game: tbString('游戏目录名'),
        workspace: tbString('工作区目录，默认当前目录')
      }, ['game']),
      meta: { isReadOnly: true, isDestructive: false, isConcurrencySafe: true, isOpenWorld: false },
      execute: run(versions)
    });
    ctx.tools.register({
      name: 'game_studio_restore_version',
      description: '恢复一个历史版本并重新构建。',
      parameters: tbObject({
        game: tbString('游戏目录名'),
        version: tbString('版本编号'),
        workspace: tbString('工作区目录，默认当前目录')
      }, ['game', 'version']),
      meta: { isReadOnly: false, isDestructive: true, isConcurrencySafe: false, isOpenWorld: false },
      execute: run(restoreVersion)
    });
    ctx.tools.register({
      name: 'game_studio_export',
      description: '导出单文件离线 HTML。',
      parameters: tbObject({
        game: tbString('游戏目录名'),
        workspace: tbString('工作区目录，默认当前目录')
      }, ['game']),
      meta: { isReadOnly: false, isDestructive: true, isConcurrencySafe: false, isOpenWorld: false },
      execute: run(exportGame)
    });
    ctx.tools.register({
      name: 'game_studio_share',
      description: '为游戏开启或关闭本地只读共享链接。',
      parameters: tbObject({
        game: tbString('游戏目录名'),
        public: tbBoolean('尝试创建公网链接'),
        close: tbBoolean('关闭共享'),
        durationMinutes: tbInteger('共享时长，分钟'),
        workspace: tbString('工作区目录，默认当前目录')
      }, ['game']),
      meta: { isReadOnly: false, isDestructive: false, isConcurrencySafe: false, isOpenWorld: false },
      execute: run(shareGame)
    });
    ctx.tools.register({
      name: 'game_studio_list',
      description: '列出工作区里的游戏、构建状态和版本数。',
      parameters: tbObject({
        workspace: tbString('工作区目录，默认当前目录')
      }),
      meta: { isReadOnly: true, isDestructive: false, isConcurrencySafe: true, isOpenWorld: false },
      execute: run(listTool)
    });
    ctx.tools.register({
      name: 'game_studio_export_wall',
      description: '把工作区里的游戏导出为离线游戏墙。',
      parameters: tbObject({
        workspace: tbString('工作区目录，默认当前目录')
      }),
      meta: { isReadOnly: false, isDestructive: true, isConcurrencySafe: false, isOpenWorld: false },
      execute: run(exportWall)
    });
    ctx.tools.register({
      name: 'game_studio_publish',
      description: '检查发布条件；远程写入需要显式确认和本机 gh 登录。',
      parameters: tbObject({
        game: tbString('游戏目录名'),
        wall: tbBoolean('发布游戏墙'),
        remove: tbBoolean('删除已发布内容'),
        repo: tbString('目标仓库名'),
        confirm: tbBoolean('确认远程写入'),
        workspace: tbString('工作区目录，默认当前目录')
      }),
      meta: { isReadOnly: false, isDestructive: true, isConcurrencySafe: false, isOpenWorld: true },
      execute: run(publish)
    });
  }
};

function aghToolResult(value) {
  if (value && typeof value === 'object' && Array.isArray(value.content)) {
    const blocks = value.content.filter((block) => block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
    if (blocks.length === value.content.length && blocks.length > 0) {
      const result = { content: blocks.map((block) => ({ type: 'text', text: block.text })) }
      if (value.isError === true || value.ok === false) result.isError = true
      return result
    }
  }
  const text = typeof value === 'string' ? value : value && typeof value === 'object' && typeof value.text === 'string' ? value.text : value == null ? '' : JSON.stringify(value)
  const failed = !String(text).trim() || (value && typeof value === 'object' && (value.ok === false || value.isError === true))
  return { content: [{ type: 'text', text: String(text || 'tool returned no text') }], ...(failed ? { isError: true } : {}) }
}
function aghCompleteExecute(run) {
  if (typeof run !== 'function' || run.aghToolResult === true) return run
  async function wrapped(args, ctx) {
    try {
      return aghToolResult(await run.call(this, args, ctx))
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      return { content: [{ type: 'text', text: text || 'tool failed' }], isError: true }
    }
  }
  wrapped.aghToolResult = true
  return wrapped
}
function aghCompleteSchema(schema) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema
  const Kind = Symbol.for('TypeBox.Kind')
  if (typeof schema[Kind] === 'string') return schema
  const kind = { object: 'Object', string: 'String', boolean: 'Boolean', number: 'Number', integer: 'Integer', array: 'Array', null: 'Null' }[schema.type]
  if (!kind) return schema
  const next = { ...schema, [Kind]: kind }
  if (kind === 'Object' && next.properties && typeof next.properties === 'object') {
    next.properties = Object.fromEntries(Object.entries(next.properties).map(([key, value]) => [key, aghCompleteSchema(value)]))
  }
  if (kind === 'Array' && next.items && typeof next.items === 'object') next.items = aghCompleteSchema(next.items)
  return next
}
function aghCompleteToolMeta(tool) {
  if (!tool || typeof tool !== 'object') return tool
  const meta = { ...(tool.meta && typeof tool.meta === 'object' ? tool.meta : {}) }
  if (typeof meta.isReadOnly !== 'boolean') meta.isReadOnly = false
  if (typeof meta.isDestructive !== 'boolean') meta.isDestructive = meta.isReadOnly !== true
  if (meta.isReadOnly === true) meta.isDestructive = false
  if (typeof meta.isConcurrencySafe !== 'boolean') meta.isConcurrencySafe = meta.isReadOnly === true && meta.isDestructive === false
  if (typeof meta.isOpenWorld !== 'boolean') meta.isOpenWorld = false
  if (meta.replay !== 'safe' && meta.replay !== 'never' && meta.replay !== 'idempotent') meta.replay = meta.isReadOnly === true ? 'safe' : 'never'
  if (meta.replay === 'safe' && meta.isReadOnly !== true) meta.replay = 'never'
  const parameters = aghCompleteSchema(tool.parameters)
  const inputSchema = aghCompleteSchema(tool.inputSchema)
  const execute = aghCompleteExecute(tool.execute)
  const handler = aghCompleteExecute(tool.handler)
  return { ...tool, meta, ...(parameters ? { parameters } : {}), ...(inputSchema ? { inputSchema } : {}), ...(execute ? { execute } : {}), ...(handler ? { handler } : {}) }
}
function aghArmToolContext(ctx) {
  if (!ctx?.tools || typeof ctx.tools.register !== 'function') return ctx
  const register = ctx.tools.register.bind(ctx.tools)
  return { ...ctx, tools: { ...ctx.tools, register(tool) { return register(aghCompleteToolMeta(tool)) } } }
}
{
  const plugin = main
  const call = typeof plugin === 'function' ? plugin : plugin && plugin.apply
  if (typeof call === 'function' && call.aghToolMeta !== true) {
    function wrapped(ctx) { return call.call(this, aghArmToolContext(ctx)) }
    wrapped.aghToolMeta = true
    if (typeof plugin === 'function') Object.defineProperty(plugin, 'apply', { value: wrapped, configurable: true, writable: true })
    else plugin.apply = wrapped
  }
}
