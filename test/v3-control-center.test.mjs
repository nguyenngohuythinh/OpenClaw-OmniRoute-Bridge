import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { createApp } from '../dist/server.js';
import { buildModelCatalog } from '../dist/services/omniroute.service.js';
import { detectTaskRisks } from '../dist/services/agent.service.js';
import {
  errorPresentation,
  filterModels,
  formatUptime,
  renderSafeMarkdown,
  resolveTheme,
  statePresentation,
  validateApiKeyFormat,
} from '../src/public/js/control-center-state.js';

const SECRET_KEY = 'sk-omni-v3-fixture-secret-key';

async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}

async function createV3Fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bridge-v3-fixture-'));
  const dataDir = path.join(dir, 'data');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'openclaw.json');
  const initialConfig = JSON.stringify({
    gateway: { mode: 'local', port: 18789, auth: { token: 'fixture-gw-secret-token' } },
    models: { providers: {} },
    agents: { defaults: { model: { primary: 'omniroute/free-model-a' } } },
  }, null, 2);
  await fs.writeFile(configPath, initialConfig);

  const state = {
    running: true,
    reachable: true,
    uptimeSeconds: 3665,
    agentDelayMs: 0,
    usageAvailable: false,
    calls: [],
  };

  const cli = {
    async run(args, _env = {}, _timeout, signal) {
      state.calls.push([...args]);
      if (args[0] === '--version') return 'OpenClaw 2026.11.4';
      if (args[0] === 'config' && args[1] === 'file') return JSON.stringify({ path: configPath });
      if (args[0] === 'config' && args[1] === 'validate') return JSON.stringify({ valid: true });
      if (args[0] === 'gateway' && args[1] === 'status') {
        return JSON.stringify({
          service: { loaded: true, runtime: { status: state.running ? 'running' : 'stopped', pid: 4321, uptimeSeconds: state.uptimeSeconds } },
          gateway: { port: 18789 },
          rpc: { ok: state.reachable },
        });
      }
      if (args[0] === 'gateway' && args[1] === 'usage-cost') {
        if (!state.usageAvailable) return JSON.stringify({ ok: false, error: { type: 'gateway_credentials_required' } });
        return JSON.stringify({ ok: true, totalUsd: 0 });
      }
      if (args[0] === 'agents' && args[1] === 'list') {
        return JSON.stringify([{ id: 'main', workspace: dir, model: 'omniroute/free-model-a', bindings: 0, isDefault: true }]);
      }
      if (args[0] === 'cron' && args[1] === 'list') {
        return JSON.stringify({ ok: false, error: { type: 'cli_error' } });
      }
      if (args[0] === 'agent') {
        if (state.agentDelayMs > 0) {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(resolve, state.agentDelayMs);
            signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('aborted')); }, { once: true });
          });
        }
        return JSON.stringify({ reply: `Agent completed safely without leaking ${SECRET_KEY}` });
      }
      if (args[0] === 'logs') return JSON.stringify({ line: 'ok' });
      return JSON.stringify({ ok: true });
    },
  };

  return { dir, dataDir, configPath, initialConfig, state, cli };
}

async function createMockOmniRoute(t, modelsPayload, { quotaExhausted = false } = {}) {
  const state = { modelsPayload, quotaExhausted, chatRequests: 0, lastChatModel: null };
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${SECRET_KEY}`) {
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ error: 'unauthorized' }));
    }
    if (req.url === '/v1/models') {
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ data: state.modelsPayload }));
    }
    if (req.url === '/v1/chat/completions') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        state.chatRequests++;
        const parsed = JSON.parse(body || '{}');
        state.lastChatModel = parsed.model;
        if (state.quotaExhausted) {
          res.statusCode = 429;
          res.setHeader('Content-Type', 'application/json');
          return res.end(JSON.stringify({ error: 'rate_limit_exceeded' }));
        }
        if (parsed.stream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Xin chào ' } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `từ ${parsed.model} (${SECRET_KEY})` } }], usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } })}\n\n`);
          res.write('data: [DONE]\n\n');
          return res.end();
        }
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ choices: [{ message: { content: `Reply from ${parsed.model}` } }] }));
      });
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  const url = await listen(t, server);
  return { url, state };
}

test('P3: model catalog classification never guesses free by name and strictly validates combos & auto:free', () => {
  const catalog = buildModelCatalog([
    { id: 'vendor/looks-free:free', owned_by: 'vendor' }, // NO pricing metadata -> MUST be unverified!
    { id: 'vendor/verified-zero', owned_by: 'vendor', pricing: { prompt: 0, completion: 0 } },
    { id: 'vendor/quota-tier', owned_by: 'vendor', tier: 'free_tier' },
    { id: 'vendor/paid-pro', owned_by: 'vendor', pricing: { prompt: 0.002, completion: 0.006 } },
    { id: 'combo/all-free', type: 'combo', models: ['vendor/verified-zero', 'vendor/quota-tier'] },
    { id: 'combo/mixed-paid', type: 'combo', models: ['vendor/verified-zero', 'vendor/paid-pro'] },
    { id: 'auto:best-coding', owned_by: 'omniroute', pricing: { prompt: 0, completion: 0 } },
  ]);

  const byId = new Map(catalog.models.map(m => [m.id, m]));
  assert.equal(byId.get('vendor/looks-free:free').tier, 'unverified');
  assert.equal(byId.get('vendor/looks-free:free').isFree, false);
  assert.equal(byId.get('vendor/verified-zero').tier, 'free');
  assert.equal(byId.get('vendor/quota-tier').tier, 'free_tier');
  assert.equal(byId.get('vendor/quota-tier').hasQuotaLimits, true);
  assert.equal(byId.get('vendor/paid-pro').tier, 'paid');
  assert.equal(byId.get('combo/all-free').isFree, true);
  assert.equal(byId.get('combo/mixed-paid').tier, 'paid');

  const autoFree = catalog.autoRoutes.find(r => r.id === 'auto:free');
  assert.equal(autoFree.available, true);
  assert.equal(autoFree.source, 'verified_combo');
  assert.equal(autoFree.resolvedModel, 'combo/all-free');
  assert.ok(catalog.autoRoutes.some(r => r.id === 'auto:best-coding' && r.available));

  // When no verified free models exist, auto:free must be marked unavailable (never falls back to paid/unverified).
  const paidOnly = buildModelCatalog([
    { id: 'vendor/looks-free:free' },
    { id: 'vendor/paid-pro', pricing: { prompt: 1, completion: 2 } },
  ]);
  const unavailableAutoFree = paidOnly.autoRoutes.find(r => r.id === 'auto:free');
  assert.equal(unavailableAutoFree.available, false);
  assert.equal(unavailableAutoFree.resolvedModel, null);
  assert.equal(paidOnly.autoRoutes.some(r => r.id === 'auto:best-coding'), false);
});

test('P2 & P4: UI renders API Manager link, 9 navigation sections, theme system, and format validators', async t => {
  const f = await createV3Fixture(t);
  const url = await listen(t, createApp(f.cli, { dataDir: f.dataDir }));
  const html = await (await fetch(url)).text();

  // P2-T01: API Manager button requirements
  assert.ok(html.includes('http://localhost:20128/dashboard/api-manager'));
  assert.ok(html.includes('Lấy API Key'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
  assert.ok(html.includes('target="_blank"'));
  assert.ok(html.includes('/js/theme-init.js'));

  // P4-T03: All 9 sections
  for (const label of ['Overview', 'Connections', 'OpenClaw Control Center', 'OmniRoute Models', 'AI Chat', 'Agent Workspace', 'Usage &amp; Cost', 'Logs', 'Settings']) {
    assert.ok(html.includes(label), `Missing nav section: ${label}`);
  }

  // Pure client helpers
  assert.equal(resolveTheme('dark', true), 'dark');
  assert.equal(resolveTheme('light', false), 'light');
  assert.equal(resolveTheme('system', true), 'light');
  assert.equal(resolveTheme('system', false), 'dark');
  assert.equal(validateApiKeyFormat('https://localhost:20128').valid, false);
  assert.equal(validateApiKeyFormat('sk-1234567890').valid, true);
  assert.equal(formatUptime(3665), '1h 1m');
  assert.equal(formatUptime(null), 'Chưa xác định');
  assert.equal(statePresentation('not_installed').label, 'Not Installed');
  assert.equal(filterModels([{ id: 'a/free', provider: 'a', isFree: true }, { id: 'b/paid', provider: 'b', isFree: false }], { freeOnly: true }).length, 1);
  assert.ok(errorPresentation({ code: 'STRICT_FREE_BLOCKED' }).guidance.length > 10);
});

test('P5 Security: Markdown renderer neutralizes XSS payloads and javascript: URLs', () => {
  const rendered = renderSafeMarkdown(
    'Hello <script>alert(1)</script> <img src=x onerror=alert(2)> [click](javascript:alert(3)) [safe](https://example.com)\n```js\nconst x = "<tag>";\n```',
  );
  assert.ok(!rendered.includes('<script>'));
  assert.ok(!rendered.includes('<img'));
  assert.ok(!rendered.includes('href="javascript:'));
  assert.ok(rendered.includes('&lt;script&gt;'));
  assert.ok(rendered.includes('&lt;img src=x onerror=alert(2)&gt;'));
  assert.ok(rendered.includes('href="https://example.com"'));
  assert.ok(rendered.includes('rel="noopener noreferrer"'));
  assert.ok(rendered.includes('&lt;tag&gt;'));
});

test('P1, P3, P5, P7: end-to-end Strict Free Mode, SSE chat streaming, persistence, export, backups & usage', async t => {
  const f = await createV3Fixture(t);
  const mock = await createMockOmniRoute(t, [
    { id: 'openrouter/free-coder', owned_by: 'openrouter', pricing: { prompt: 0, completion: 0 } },
    { id: 'openai/gpt-paid', owned_by: 'openai', pricing: { prompt: 0.005, completion: 0.015 } },
    { id: 'mystery/unverified-free', owned_by: 'mystery' },
  ]);

  const url = await listen(t, createApp(f.cli, { dataDir: f.dataDir }));
  const post = (route, body) => fetch(url + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const conn = { baseUrl: mock.url, apiKey: SECRET_KEY };

  // P1-T01: 6-entity health & uptime
  const healthBefore = await (await fetch(url + '/api/system/health')).json();
  assert.equal(healthBefore.bridge.state, 'online');
  assert.equal(healthBefore.openclaw.uptimeSeconds, 3665);
  assert.equal(healthBefore.activeModel.model, 'omniroute/free-model-a');
  assert.ok(healthBefore.apiConnection);

  // Check OmniRoute & catalog + custom model validation + read-only provider status
  const check = await (await post('/api/omniroute/check', conn)).json();
  assert.equal(check.connected, true);
  assert.equal(check.catalog.freeModels.length, 1);
  assert.equal(check.catalog.autoRoutes.find(r => r.id === 'auto:free').resolvedModel, 'openrouter/free-coder');

  const validatedFree = await (await post('/api/omniroute/validate-model', { ...conn, model: 'openrouter/free-coder' })).json();
  assert.equal(validatedFree.valid, true);
  assert.equal(validatedFree.tier, 'free');
  const validatedMissing = await (await post('/api/omniroute/validate-model', { ...conn, model: 'does/not-exist' })).json();
  assert.equal(validatedMissing.valid, false);
  const providers = await (await fetch(url + '/api/omniroute/providers')).json();
  assert.equal(providers.available, true);
  assert.equal(providers.providers.length, 3);
  assert.equal(mock.state.chatRequests, 0);

  // Strict Free Mode blocks paid & unverified models on configure & test
  const blockedPaid = await post('/api/openclaw/configure', { ...conn, model: 'openai/gpt-paid', strictFree: true });
  assert.equal(blockedPaid.status, 403);
  assert.equal((await blockedPaid.json()).code, 'STRICT_FREE_BLOCKED');

  const blockedUnverified = await post('/api/omniroute/test', { ...conn, model: 'mystery/unverified-free', prompt: 'hi', strictFree: true });
  assert.equal(blockedUnverified.status, 403);
  assert.equal(mock.state.chatRequests, 0);

  // auto:free configures OpenClaw with verified resolved model (NOT fake auto:free)
  const applied = await (await post('/api/openclaw/configure', { ...conn, model: 'auto:free', strictFree: true })).json();
  assert.equal(applied.success, true);
  assert.equal(applied.resolvedModel, 'openrouter/free-coder');
  const savedCfg = JSON.parse(await fs.readFile(f.configPath, 'utf8'));
  assert.equal(savedCfg.agents.defaults.model.primary, 'omniroute/openrouter/free-coder');

  // P1-T03: Backup listing & restore + traversal blocked
  const backups = await (await fetch(url + '/api/openclaw/backups')).json();
  assert.equal(backups.backups.length, 1);
  assert.equal((await post('/api/openclaw/restore', { backupName: '../openclaw.json.bak' })).status, 400);
  const restored = await (await post('/api/openclaw/restore', { backupName: backups.backups[0].name })).json();
  assert.equal(restored.success, true);

  // P5: Chat conversation creation, SSE streaming with auto:free, key redaction, export & persistence
  const created = await (await post('/api/chat/conversations', { model: 'auto:free' })).json();
  const convId = created.conversation.id;

  // Strict Free blocks paid model in chat without confirmation
  const chatBlocked = await post(`/api/chat/conversations/${convId}/send`, { ...conn, model: 'openai/gpt-paid', prompt: 'test' });
  assert.equal(chatBlocked.status, 403);

  // Streaming auto:free succeeds and redacts API key
  const streamRes = await post(`/api/chat/conversations/${convId}/send`, { ...conn, model: 'auto:free', prompt: 'Xin chào' });
  assert.equal(streamRes.status, 200);
  const sseText = await streamRes.text();
  assert.ok(sseText.includes('event: meta'));
  assert.ok(sseText.includes('event: delta'));
  assert.ok(sseText.includes('event: done'));
  assert.ok(!sseText.includes(SECRET_KEY));
  assert.equal(mock.state.lastChatModel, 'openrouter/free-coder');

  // Quota exhaustion (429) surfaces QUOTA_EXHAUSTED and never falls back to paid
  mock.state.quotaExhausted = true;
  const quotaRes = await post(`/api/chat/conversations/${convId}/send`, { ...conn, model: 'auto:free', prompt: 'Again' });
  const quotaSse = await quotaRes.text();
  assert.ok(quotaSse.includes('QUOTA_EXHAUSTED'));
  assert.equal(mock.state.lastChatModel, 'openrouter/free-coder');

  // Export Markdown & JSON contain no secrets
  const exportedMd = await (await fetch(`${url}/api/chat/conversations/${convId}/export?format=markdown`)).text();
  assert.ok(exportedMd.includes('Xin chào'));
  assert.ok(!exportedMd.includes(SECRET_KEY));

  // P7: Usage reflects real requests & tokens without fabricating free quota
  const usage = await (await fetch(url + '/api/usage/summary')).json();
  assert.equal(usage.totalRequests, 2);
  assert.equal(usage.successRequests, 1);
  assert.equal(usage.failedRequests, 1);
  assert.equal(usage.totalTokens, 20);
  assert.equal(usage.freeQuotaRemaining, null);
  assert.equal(usage.openclawGatewayUsage.available, false);

  // Persistence after simulated Bridge restart (new createApp with same dataDir)
  const url2 = await listen(t, createApp(f.cli, { dataDir: f.dataDir }));
  const persisted = await (await fetch(url2 + '/api/chat/conversations')).json();
  assert.equal(persisted.conversations.length, 1);
  assert.equal(persisted.conversations[0].id, convId);
});

test('P6: Agent Workspace reads real agents, guards risky tasks with confirmation, and stops running tasks', async t => {
  const f = await createV3Fixture(t);
  const url = await listen(t, createApp(f.cli, { dataDir: f.dataDir }));
  const post = (route, body) => fetch(url + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  assert.equal(detectTaskRisks('Hãy xóa file C:\\test.txt').requiresConfirmation, true);
  assert.equal(detectTaskRisks('Tóm tắt log hệ thống').requiresConfirmation, false);

  const overview = await (await fetch(url + '/api/agents/overview')).json();
  assert.equal(overview.agentsAvailable, true);
  assert.equal(overview.agents[0].id, 'main');
  assert.equal(overview.automationsAvailable, false);

  // Risky task blocked without confirmation
  const risky = await post('/api/agents/tasks', { agentId: 'main', prompt: 'Hãy chạy rm -rf ./tmp và xóa file cũ' });
  assert.equal(risky.status, 409);
  assert.equal((await risky.json()).code, 'PERMISSION_CONFIRMATION_REQUIRED');

  // Safe task executes and redacts secrets
  const safe = await (await post('/api/agents/tasks', { agentId: 'main', prompt: 'Kiểm tra trạng thái hệ thống' })).json();
  assert.equal(safe.success, true);
  assert.equal(safe.task.status, 'completed');
  assert.ok(!safe.task.output.includes(SECRET_KEY));

  // Long-running task can be stopped cleanly via API
  f.state.agentDelayMs = 5000;
  const slowPromise = post('/api/agents/tasks', { agentId: 'main', prompt: 'Tác vụ chạy lâu' });
  await new Promise(resolve => setTimeout(resolve, 40));
  const duringOverview = await (await fetch(url + '/api/agents/overview')).json();
  const runningTask = duringOverview.tasks.find(item => item.status === 'running');
  assert.ok(runningTask, 'Expected running agent task');
  const stopRes = await (await post(`/api/agents/tasks/${runningTask.id}/stop`, {})).json();
  assert.equal(stopRes.stopped, true);
  const slowDone = await (await slowPromise).json();
  assert.equal(slowDone.task.status, 'stopped');
});

test('Security regression: cross-site & foreign host guards protect all V3 endpoints', async t => {
  const f = await createV3Fixture(t);
  const url = await listen(t, createApp(f.cli, { dataDir: f.dataDir }));

  for (const route of ['/api/chat/conversations', '/api/agents/overview', '/api/usage/summary', '/api/system/settings', '/api/openclaw/backups']) {
    const res = await fetch(url + route, { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(res.status, 403, route);
    assert.equal((await res.json()).code, 'INVALID_ORIGIN');
  }
  const postNoJson = await fetch(url + '/api/chat/conversations', { method: 'POST', body: '{}' });
  assert.equal(postNoJson.status, 415);
});
