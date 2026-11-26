import {
  createPoller,
  errorPresentation,
  filterModels,
  formatNumber,
  formatUptime,
  renderSafeMarkdown,
  resolveTheme,
  runtimeLabel,
  statePresentation,
  validateApiKeyFormat,
} from './control-center-state.js';

const el = id => document.getElementById(id);
const time = value => new Date(value).toLocaleTimeString('vi-VN');
const THEME_KEY = 'bridge_theme_preference';

const VIEW_META = {
  overview: { title: 'Overview', sub: 'Trạng thái tổng thể của Bridge, OpenClaw, Gateway, OmniRoute và Active Model' },
  connections: { title: 'Connections', sub: 'Kết nối OmniRoute API, lấy API Key và cấu hình nhanh OpenClaw' },
  'control-center': { title: 'OpenClaw Control Center', sub: 'Điều khiển vòng đời Gateway, kiểm tra PID/Port/Uptime và khôi phục backup' },
  models: { title: 'OmniRoute Models', sub: 'Khám phá model, lọc Free Tier và kích hoạt auto:free Strict Free Mode' },
  chat: { title: 'AI Chat', sub: 'Trò chuyện trực tiếp qua OmniRoute với SSE streaming và lịch sử cục bộ' },
  agents: { title: 'Agent Workspace', sub: 'Quản lý OpenClaw agents, tác vụ và xác nhận quyền hành động nhạy cảm' },
  usage: { title: 'Usage & Cost', sub: 'Theo dõi request, token thực tế, chi phí ước tính và bảo vệ ngân sách' },
  logs: { title: 'Logs', sub: 'Live Runtime Logs có che giấu thông tin nhạy cảm (Redaction)' },
  settings: { title: 'Settings', sub: 'Tùy chỉnh giao diện Dark/Light/System, Strict Free Mode và dữ liệu cục bộ' },
};

// ==================== STATE (RAM ONLY FOR SECRETS) ====================
const state = {
  activeView: 'overview',
  settings: { strictFreeMode: true, autoRefreshHealth: true, confirmSensitiveActions: true, defaultBaseUrl: '' },
  catalog: null,
  selectedModel: 'auto:free',
  customValidatedModel: null,
  conversations: [],
  activeConversationId: null,
  activeConversation: null,
  chatStreaming: false,
  chatAbortController: null,
  agentsOverview: null,
};

// ==================== TOAST & MODAL ====================
function showToast(message, tone = 'info') {
  const box = el('toast-container');
  const item = document.createElement('div');
  item.className = `toast ${tone}`;
  item.textContent = message;
  box.appendChild(item);
  setTimeout(() => { item.remove(); }, 4200);
}

function openModal({ title, htmlBody, confirmText = 'Xác nhận', danger = false, inputValue = null }) {
  return new Promise(resolve => {
    const backdrop = el('modal-backdrop');
    el('modal-title').textContent = title;
    const bodyEl = el('modal-body');
    bodyEl.replaceChildren();
    if (typeof htmlBody === 'string') {
      const p = document.createElement('p');
      p.textContent = htmlBody;
      bodyEl.appendChild(p);
    } else if (htmlBody instanceof Node) {
      bodyEl.appendChild(htmlBody);
    }
    const inputWrap = el('modal-input-wrap');
    const inputEl = el('modal-input');
    if (inputValue !== null) {
      inputWrap.hidden = false;
      inputEl.value = inputValue;
    } else {
      inputWrap.hidden = true;
      inputEl.value = '';
    }
    const confirmBtn = el('modal-confirm');
    const cancelBtn = el('modal-cancel');
    confirmBtn.textContent = confirmText;
    confirmBtn.className = `button ${danger ? 'danger' : ''}`;
    backdrop.hidden = false;
    (inputValue !== null ? inputEl : confirmBtn).focus();

    function close(result) {
      backdrop.hidden = true;
      confirmBtn.removeEventListener('click', onConfirm);
      cancelBtn.removeEventListener('click', onCancel);
      backdrop.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKey);
      resolve(result);
    }
    function onConfirm() { close(inputValue !== null ? inputEl.value : true); }
    function onCancel() { close(inputValue !== null ? null : false); }
    function onBackdrop(e) { if (e.target === backdrop) onCancel(); }
    function onKey(e) { if (e.key === 'Escape') onCancel(); if (e.key === 'Enter' && inputValue !== null) onConfirm(); }

    confirmBtn.addEventListener('click', onConfirm);
    cancelBtn.addEventListener('click', onCancel);
    backdrop.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKey);
  });
}

// ==================== API HELPER ====================
async function api(path, options, timeout = 45000) {
  const hasOptsObj = typeof options === 'object' && options !== null && ('method' in options || 'body' in options);
  const method = hasOptsObj ? (options.method || (options.body === undefined ? 'GET' : 'POST')) : (options === undefined ? 'GET' : 'POST');
  const body = hasOptsObj ? options.body : options;
  const fetchOptions = {
    method,
    signal: AbortSignal.timeout(timeout),
  };
  if (body !== undefined) {
    fetchOptions.headers = { 'Content-Type': 'application/json' };
    fetchOptions.body = JSON.stringify(body);
  }
  try {
    const response = await fetch(path, fetchOptions);
    let data;
    try { data = await response.json(); } catch {
      throw Object.assign(new Error('Bridge trả về dữ liệu không hợp lệ. Hãy kiểm tra ứng dụng và thử lại.'), { code: 'INVALID_RESPONSE' });
    }
    if (!response.ok) {
      throw Object.assign(new Error(data.message || data.error || 'Không thể hoàn tất yêu cầu.'), { code: data.code || `HTTP_${response.status}` });
    }
    return data;
  } catch (error) {
    if (!error.code) error.code = error.name === 'TimeoutError' || error.name === 'AbortError' ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR';
    throw error;
  }
}

function reportNotice(element, error, detailPrefix, tone = 'warn') {
  const presentation = errorPresentation(error);
  element.hidden = false;
  element.className = `notice ${tone}`;
  element.replaceChildren();
  const strong = document.createElement('strong');
  strong.textContent = presentation.message;
  element.appendChild(strong);
  if (presentation.guidance) {
    const span = document.createElement('span');
    span.className = 'notice-guidance';
    span.textContent = `Hướng dẫn: ${presentation.guidance}`;
    element.appendChild(span);
  }
  if (detailPrefix) {
    el(`${detailPrefix}-details`).hidden = false;
    el(`${detailPrefix}-code`).textContent = presentation.code;
  }
}

function reportSimple(output, error, detailPrefix) {
  const presentation = errorPresentation(error);
  output.textContent = presentation.guidance ? `${presentation.message} ${presentation.guidance}` : presentation.message;
  if (detailPrefix) {
    el(`${detailPrefix}-details`).hidden = false;
    el(`${detailPrefix}-code`).textContent = presentation.code;
  }
}

const currentConnection = () => ({ baseUrl: el('baseUrl').value, apiKey: el('apiKey').value });

async function withBusy(button, output, task) {
  if (button.disabled) return;
  button.disabled = true;
  if (output) output.textContent = 'Đang xử lý…';
  try { await task(); } catch (error) { if (output) reportSimple(output, error); showToast(errorPresentation(error).message, 'bad'); }
  finally { button.disabled = false; }
}

// ==================== THEME SYSTEM (P4-T01) ====================
const lightMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

function applyTheme(preference, persist = true) {
  const pref = preference === 'light' || preference === 'system' ? preference : 'dark';
  const resolved = resolveTheme(pref, Boolean(lightMedia?.matches));
  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.setAttribute('data-theme-pref', pref);
  if (persist) {
    try { window.localStorage.setItem(THEME_KEY, pref); } catch { /* ignore storage errors */ }
  }
  document.querySelectorAll('[data-theme-set]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.themeSet === pref);
    btn.setAttribute('aria-pressed', String(btn.dataset.themeSet === pref));
  });
}

function initTheme() {
  let saved = 'dark';
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    if (raw === 'dark' || raw === 'light' || raw === 'system') saved = raw;
  } catch { saved = 'dark'; }
  applyTheme(saved, false);
  document.querySelectorAll('[data-theme-set]').forEach(btn => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeSet, true));
  });
  lightMedia?.addEventListener?.('change', () => {
    if (document.documentElement.getAttribute('data-theme-pref') === 'system') {
      applyTheme('system', false);
    }
  });
}

// ==================== NAVIGATION (P4-T03) ====================
function closeMobileSidebar() {
  el('sidebar').classList.remove('open');
  el('sidebar-backdrop').hidden = true;
  el('menu-toggle').setAttribute('aria-expanded', 'false');
}

function switchView(viewId) {
  if (!VIEW_META[viewId]) viewId = 'overview';
  state.activeView = viewId;
  document.querySelectorAll('.view-section').forEach(sec => sec.classList.toggle('active', sec.id === `view-${viewId}`));
  document.querySelectorAll('.sidebar .nav-item').forEach(btn => btn.classList.toggle('active', btn.dataset.nav === viewId));
  el('topbar-title').textContent = VIEW_META[viewId].title;
  el('topbar-sub').textContent = VIEW_META[viewId].sub;
  closeMobileSidebar();

  if (viewId === 'chat') void loadConversations();
  if (viewId === 'agents') void loadAgentsOverview();
  if (viewId === 'usage') void loadUsageSummary();
  if (viewId === 'control-center') void loadBackups();
  if (viewId === 'models' && !state.catalog && currentConnection().apiKey.trim()) void loadModelsCatalog(false);
}

function initNavigation() {
  document.querySelectorAll('[data-nav]').forEach(trigger => {
    trigger.addEventListener('click', e => {
      e.preventDefault();
      switchView(trigger.dataset.nav);
    });
  });
  el('menu-toggle').addEventListener('click', () => {
    const open = !el('sidebar').classList.contains('open');
    el('sidebar').classList.toggle('open', open);
    el('sidebar-backdrop').hidden = !open;
    el('menu-toggle').setAttribute('aria-expanded', String(open));
  });
  el('sidebar-backdrop').addEventListener('click', closeMobileSidebar);
}

// ==================== SYSTEM HEALTH & RUNTIME (P1) ====================
function setBadge(id, componentState) {
  const badge = el(id);
  if (!badge) return;
  const info = statePresentation(componentState);
  badge.textContent = info.label;
  badge.className = `badge badge-${info.tone}`;
}

const runtimeButtons = [...document.querySelectorAll('[data-runtime]')];
let activeAction = null;
let remoteOperation = null;
let epoch = 0;

function updateRuntimeButtons() {
  const remoteBusy = remoteOperation && Date.now() < Date.parse(remoteOperation.startedAt) + remoteOperation.timeoutMs + 5000;
  if (remoteOperation && !remoteBusy && !activeAction) {
    remoteOperation = null;
    el('runtime-status').textContent = 'Chưa nhận được trạng thái mới. Hãy làm mới để kiểm tra thao tác.';
    el('runtime-status').className = 'action-status';
  }
  runtimeButtons.forEach(button => { button.disabled = Boolean(activeAction || remoteBusy); });
  el('runtime').setAttribute('aria-busy', String(Boolean(activeAction || remoteBusy)));
}

function renderRuntime(status) {
  if (!status) return;
  remoteOperation = status.operation;
  const running = runtimeLabel(status);
  setBadge('badge-openclaw', status.state);
  setBadge('badge-gateway', status.gatewayState);

  el('openclaw-state').textContent = status.installed ? (status.state === 'error' ? 'Config Error' : 'Installed') : status.commandExists ? 'CLI lỗi' : 'Not Installed';
  el('openclaw-version').textContent = status.version ? `Version ${status.version}` : 'Chưa xác định phiên bản';
  el('gateway-state').textContent = status.reachable ? 'Online (Reachable)' : status.running === false ? 'Offline (Stopped)' : status.running ? 'Error (Unreachable)' : 'Unknown';
  el('gateway-state').className = status.reachable ? 'good' : status.running === false ? 'warn' : 'bad';
  el('gateway-port').textContent = `Port ${status.gatewayPort ?? '—'} · PID ${status.pid ?? '—'}`;

  el('runtime-badge').textContent = running;
  el('runtime-badge').className = `pill ${status.running ? 'good' : ''}`;
  el('overview-runtime-badge').textContent = running;
  el('overview-runtime-badge').className = `pill ${status.running ? 'good' : ''}`;

  const uptimeText = formatUptime(status.uptimeSeconds);
  el('overview-pid').textContent = status.pid ?? '—';
  el('overview-port').textContent = status.gatewayPort ?? '—';
  el('overview-uptime').textContent = uptimeText;

  for (const [id, value] of Object.entries({
    'detail-pid': status.pid ?? '—',
    'detail-port': status.gatewayPort ?? '—',
    'detail-version': status.version ?? '—',
    'detail-uptime': uptimeText,
    'detail-model': status.currentModel ?? 'Chưa cấu hình',
    'config-path': status.configPath ?? 'Chưa xác định',
  })) {
    el(id).textContent = value;
  }

  if (remoteOperation && !activeAction) {
    el('runtime-status').textContent = `Đang xử lý ${remoteOperation.action} từ một yêu cầu khác. Trạng thái sẽ tự cập nhật.`;
    el('runtime-status').className = 'action-status loading';
  } else if (!remoteOperation && !activeAction && el('runtime-status').classList.contains('loading')) {
    el('runtime-status').textContent = 'Không còn thao tác runtime đang xử lý.';
    el('runtime-status').className = 'action-status';
  }
  updateRuntimeButtons();
}

function renderFullHealth(data) {
  setBadge('badge-bridge', data.bridge?.state || 'online');
  el('bridge-state').textContent = 'Online';
  el('bridge-state').className = 'good';
  el('bridge-version').textContent = `v${data.bridge.version} · Uptime ${formatUptime(data.bridge.uptimeSeconds)}`;

  renderRuntime(data.openclaw);

  const omni = data.omniroute || {};
  setBadge('badge-omniroute', omni.state || (omni.reachable ? 'online' : 'offline'));
  el('omniroute-state').textContent = omni.reachable ? (omni.modelsAvailable ? 'Online' : 'Online (Auth)') : 'Offline';
  el('omniroute-state').className = omni.reachable ? 'good' : 'bad';
  el('omniroute-url').textContent = omni.baseUrl || el('baseUrl').value;

  const apiConn = data.apiConnection || {};
  setBadge('badge-api', apiConn.state || 'unknown');
  const apiTextMap = {
    connected: `Connected (${apiConn.modelCount ?? 0} models)`,
    missing_key: 'Chưa nhập API Key',
    invalid_key: 'API Key bị từ chối',
    offline: 'OmniRoute Offline',
    untested: 'Chưa kiểm tra',
  };
  el('api-state').textContent = apiTextMap[apiConn.status] || 'Unknown';
  el('api-meta').textContent = apiConn.status === 'connected'
    ? 'Danh mục /v1/models sẵn sàng'
    : 'Mở mục Connections để lấy & nhập API Key';

  setBadge('conn-badge', apiConn.state || 'unknown');

  const activeModel = data.activeModel || {};
  setBadge('badge-model', activeModel.model ? 'online' : 'unknown');
  el('active-model-state').textContent = activeModel.model || 'Chưa cấu hình';
  el('active-model-meta').textContent = activeModel.provider ? `Provider: ${activeModel.provider}` : 'Chưa gán model cho OpenClaw';

  const ocCode = data.openclaw?.code;
  if (ocCode === 'OPENCLAW_READY') {
    el('health-message').className = 'notice good';
    el('health-message').textContent = 'OpenClaw Gateway đã sẵn sàng nhận yêu cầu.';
    el('health-details').hidden = true;
  } else {
    reportNotice(el('health-message'), data.openclaw, 'health', 'warn');
  }
  el('last-updated').textContent = `Cập nhật ${time(data.openclaw?.checkedAt || Date.now())}`;
}

const healthPoller = createPoller(async () => {
  const currentEpoch = epoch;
  el('refresh').disabled = true;
  try {
    const data = await api('/api/system/health');
    if (currentEpoch !== epoch) return;
    renderFullHealth(data);
  } catch (error) {
    if (currentEpoch !== epoch) return;
    setBadge('badge-bridge', 'offline');
    el('bridge-state').textContent = 'Offline';
    el('bridge-state').className = 'bad';
    reportNotice(el('health-message'), error, 'health', 'bad');
    el('last-updated').textContent = 'Chưa cập nhật · dữ liệu có thể đã cũ';
    updateRuntimeButtons();
  } finally {
    el('refresh').disabled = false;
  }
}, { isHidden: () => document.hidden });

const refreshHealth = () => healthPoller.refreshAfterCurrent();

function initRuntimeControls() {
  el('refresh').addEventListener('click', () => { void refreshHealth(); });
  el('runtime-refresh-btn').addEventListener('click', () => { void refreshHealth(); });

  for (const button of runtimeButtons) {
    button.addEventListener('click', async () => {
      if (activeAction || button.disabled) return;
      activeAction = button.dataset.runtime;
      epoch++;
      updateRuntimeButtons();
      const action = activeAction;
      const started = Date.now();
      el('runtime-details').hidden = true;
      el('runtime-status').className = 'action-status loading';
      const progress = () => {
        el('runtime-status').textContent = `Đang ${action} OpenClaw… ${Math.floor((Date.now() - started) / 1000)} giây · tối đa 90 giây.`;
      };
      progress();
      const timer = setInterval(progress, 1000);
      try {
        const data = await api(`/api/openclaw/${action}`, { method: 'POST', body: {} }, 100000);
        remoteOperation = null;
        renderRuntime({ ...data.status, operation: null });
        el('runtime-status').textContent = data.changed === false
          ? data.confirmed
            ? 'Trạng thái đã đúng, không cần thay đổi.'
            : 'OpenClaw đang chạy nhưng Gateway chưa kết nối được.'
          : data.confirmed
          ? `Đã ${action} OpenClaw và xác nhận trạng thái Gateway.`
          : 'Đã gửi lệnh nhưng Gateway chưa sẵn sàng. Trạng thái sẽ tiếp tục tự cập nhật.';
        if (!data.confirmed) {
          el('runtime-details').hidden = false;
          el('runtime-code').textContent = data.status.code;
        }
        showToast(`OpenClaw ${action}: ${data.confirmed ? 'Đã xác nhận' : 'Đang chờ xác nhận'}`, data.confirmed ? 'good' : 'warn');
      } catch (error) {
        reportSimple(el('runtime-status'), error, 'runtime');
        showToast(errorPresentation(error).message, 'bad');
      } finally {
        clearInterval(timer);
        el('runtime-status').className = 'action-status';
        activeAction = null;
        remoteOperation = null;
        epoch++;
        updateRuntimeButtons();
        await refreshHealth();
      }
    });
  }
}

async function loadBackups() {
  const container = el('backups-container');
  try {
    const data = await api('/api/openclaw/backups');
    if (!data.backups || data.backups.length === 0) {
      container.innerHTML = '<div class="empty-state">Chưa có bản sao lưu (.bak) nào trong thư mục cấu hình OpenClaw.</div>';
      return;
    }
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    const table = document.createElement('table');
    table.innerHTML = '<thead><tr><th>Tên file sao lưu</th><th>Kích thước</th><th>Thời gian</th><th>Thao tác</th></tr></thead><tbody></tbody>';
    const tbody = table.querySelector('tbody');
    for (const item of data.backups) {
      const tr = document.createElement('tr');
      const tdName = document.createElement('td');
      const code = document.createElement('code');
      code.textContent = item.name;
      tdName.appendChild(code);
      const tdSize = document.createElement('td');
      tdSize.textContent = `${item.sizeBytes} bytes`;
      const tdTime = document.createElement('td');
      tdTime.textContent = new Date(item.modifiedAt).toLocaleString('vi-VN');
      const tdAct = document.createElement('td');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'button secondary small';
      btn.textContent = 'Khôi phục';
      btn.addEventListener('click', async () => {
        const ok = await openModal({
          title: 'Xác nhận khôi phục bản sao lưu',
          htmlBody: `Khôi phục cấu hình OpenClaw từ bản sao lưu "${item.name}"? Bridge sẽ sao lưu bản hiện tại trước và xác thực cấu hình trước khi thay thế.`,
          confirmText: 'Khôi phục ngay',
          danger: true,
        });
        if (!ok) return;
        try {
          const res = await api('/api/openclaw/restore', { method: 'POST', body: { backupName: item.name } }, 120000);
          showToast(res.message, 'good');
          await refreshHealth();
          await loadBackups();
        } catch (error) {
          showToast(errorPresentation(error).message, 'bad');
        }
      });
      tdAct.appendChild(btn);
      tr.append(tdName, tdSize, tdTime, tdAct);
      tbody.appendChild(tr);
    }
    wrap.appendChild(table);
    container.replaceChildren(wrap);
  } catch (error) {
    container.innerHTML = `<div class="empty-state">${errorPresentation(error).message}</div>`;
  }
}

// ==================== API KEY UX (P2-T01, P2-T02) ====================
function updateApiKeyValidationUI() {
  const result = validateApiKeyFormat(el('apiKey').value);
  const out = el('api-key-validation');
  out.textContent = result.message;
  out.className = `small-text ${result.level === 'error' ? 'bad' : result.level === 'warn' ? 'warn' : result.level === 'good' ? 'good' : 'muted'}`;
  return result;
}

function initApiKeyUX() {
  const input = el('apiKey');
  const toggleBtn = el('toggle-api-key');
  const pasteBtn = el('paste-api-key');

  toggleBtn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggleBtn.textContent = show ? '🙈 Ẩn' : '👁 Hiện';
  });

  pasteBtn.addEventListener('click', async () => {
    if (!navigator.clipboard?.readText) {
      showToast('Trình duyệt không hỗ trợ đọc clipboard tự động. Hãy nhấn Ctrl+V trong ô API Key.', 'warn');
      input.focus();
      return;
    }
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        showToast('Clipboard đang trống.', 'warn');
        return;
      }
      input.value = clip;
      updateApiKeyValidationUI();
      showToast('Đã dán API Key từ clipboard (chỉ giữ trong RAM phiên này).', 'good');
    } catch {
      showToast('Trình duyệt từ chối quyền đọc clipboard. Hãy nhấn Ctrl+V để dán thủ công.', 'warn');
      input.focus();
    }
  });

  input.addEventListener('input', () => {
    updateApiKeyValidationUI();
    el('connection-status').hidden = true;
    el('connection-details').hidden = true;
  });

  el('baseUrl').addEventListener('input', () => {
    el('connection-status').hidden = true;
    el('connection-details').hidden = true;
  });

  el('omni-form').addEventListener('submit', async event => {
    event.preventDefault();
    const checkBtn = el('check');
    const validation = updateApiKeyValidationUI();
    if (!validation.valid && validation.level === 'error') {
      showToast(validation.message, 'bad');
      return;
    }
    checkBtn.disabled = true;
    el('connection-details').hidden = true;
    el('connection-status').hidden = false;
    el('connection-status').className = 'notice';
    el('connection-status').textContent = 'Đang kết nối tới OmniRoute và tải danh sách model…';
    try {
      const data = await api('/api/omniroute/check', { method: 'POST', body: { ...currentConnection(), fresh: true } });
      if (data.catalog) {
        applyCatalog(data.catalog);
      }
      el('model-section').hidden = false;
      el('goto-models-after-check').hidden = false;
      const freeCount = data.catalog?.freeModels?.length ?? 0;
      el('connection-status').className = 'notice good';
      el('connection-status').textContent = `Đã kết nối OmniRoute: ${data.models.length} model khả dụng (${freeCount} model miễn phí đã xác minh metadata).`;
      showToast(`Đã tải ${data.models.length} model từ OmniRoute.`, 'good');
      await refreshHealth();
    } catch (error) {
      reportNotice(el('connection-status'), error, 'connection', 'bad');
      showToast(errorPresentation(error).message, 'bad');
    } finally {
      checkBtn.disabled = false;
    }
  });

  el('configure').addEventListener('click', () => applyModelToOpenClaw(el('model-select').value, el('restart-after').checked, el('configure'), el('config-status')));
  el('test').addEventListener('click', () => testModelWithGuard(el('model-select').value, el('chat-prompt').value, el('test'), el('chat-result')));
}

// ==================== MODELS & STRICT FREE ROUTING (P3) ====================
function tierBadgeInfo(tier) {
  switch (tier) {
    case 'free': return { text: 'Free (Verified)', cls: 'badge-free' };
    case 'free_tier': return { text: 'Free Tier (Quota)', cls: 'badge-free-tier' };
    case 'paid': return { text: 'Paid', cls: 'badge-paid' };
    default: return { text: 'Unverified Price', cls: 'badge-unverified' };
  }
}

function findModelInfo(modelId) {
  if (!state.catalog) return null;
  const route = state.catalog.autoRoutes.find(r => r.id === modelId);
  if (route) return { id: route.id, tier: route.tier, isFree: route.strictFreeSafe, note: route.mappingNote, available: route.available, resolvedModel: route.resolvedModel };
  const model = state.catalog.models.find(m => m.id === modelId);
  if (model) return { id: model.id, tier: model.tier, isFree: model.isFree, note: model.reason, available: true, resolvedModel: model.id };
  return { id: modelId, tier: 'unverified', isFree: false, note: 'Model thủ công chưa có metadata giá xác minh.', available: true, resolvedModel: modelId };
}

function updateSelectedModelUI() {
  const bar = el('selected-model-bar');
  const applyBtn = el('apply-selected-model-btn');
  const testBtn = el('test-selected-model-btn');
  if (!state.selectedModel) {
    bar.hidden = true;
    applyBtn.disabled = true;
    testBtn.disabled = true;
    return;
  }
  const info = findModelInfo(state.selectedModel);
  bar.hidden = false;
  el('selected-model-label').textContent = state.selectedModel;
  const tierInfo = tierBadgeInfo(info?.tier || 'unverified');
  const badge = el('selected-model-tier-badge');
  badge.textContent = tierInfo.text;
  badge.className = `badge ${tierInfo.cls}`;
  el('selected-model-note').textContent = info?.note || '';
  applyBtn.disabled = !state.catalog;
  testBtn.disabled = !state.catalog;

  // Sync quick select & chat select
  const quickSelect = el('model-select');
  if ([...quickSelect.options].some(opt => opt.value === state.selectedModel)) {
    quickSelect.value = state.selectedModel;
  }
  el('quick-model-mapping').textContent = info?.note || '';

  // Highlight active model card
  document.querySelectorAll('.model-card').forEach(card => {
    card.classList.toggle('selected', card.dataset.modelId === state.selectedModel);
  });
}

function syncModelDropdowns(catalog) {
  const prevQuick = el('model-select').value || state.selectedModel;
  const prevChat = el('chat-model-select').value || state.selectedModel;

  const buildOptions = targetSelect => {
    targetSelect.replaceChildren();
    const autoGroup = document.createElement('optgroup');
    autoGroup.label = 'Automatic Routing';
    for (const r of catalog.autoRoutes) {
      const opt = document.createElement('option');
      opt.value = r.id;
      opt.textContent = r.available && r.resolvedModel && r.resolvedModel !== r.id ? `${r.id} → ${r.resolvedModel}` : r.label;
      autoGroup.appendChild(opt);
    }
    targetSelect.appendChild(autoGroup);

    if (catalog.freeModels.length > 0) {
      const freeGroup = document.createElement('optgroup');
      freeGroup.label = `Free Models (${catalog.freeModels.length})`;
      for (const m of catalog.freeModels) {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = `${m.id} [${m.tier === 'free_tier' ? 'Free Tier' : 'Free'}]`;
        freeGroup.appendChild(opt);
      }
      targetSelect.appendChild(freeGroup);
    }

    const allGroup = document.createElement('optgroup');
    allGroup.label = `All Models (${catalog.models.length})`;
    for (const m of catalog.models) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.id} (${tierBadgeInfo(m.tier).text})`;
      allGroup.appendChild(opt);
    }
    targetSelect.appendChild(allGroup);
  };

  buildOptions(el('model-select'));
  buildOptions(el('chat-model-select'));

  const validIds = new Set([...catalog.autoRoutes.map(r => r.id), ...catalog.models.map(m => m.id)]);
  if (validIds.has(prevQuick)) el('model-select').value = prevQuick;
  if (validIds.has(prevChat)) el('chat-model-select').value = prevChat;
}

function renderModelCard(item, { isAuto = false } = {}) {
  const card = document.createElement('div');
  card.className = `model-card ${item.id === state.selectedModel ? 'selected' : ''} ${isAuto && !item.available ? 'disabled' : ''}`;
  card.dataset.modelId = item.id;
  card.tabIndex = 0;
  card.setAttribute('role', 'button');

  const head = document.createElement('div');
  head.className = 'model-card-header';
  const idEl = document.createElement('span');
  idEl.className = 'model-id';
  idEl.textContent = item.id;

  const badge = document.createElement('span');
  const tierInfo = isAuto && !item.available ? { text: 'Unavailable', cls: 'badge-error' } : tierBadgeInfo(item.tier);
  badge.className = `badge ${tierInfo.cls}`;
  badge.textContent = tierInfo.text;
  head.append(idEl, badge);

  const meta = document.createElement('div');
  meta.className = 'model-meta';
  if (isAuto) {
    meta.textContent = item.mappingNote;
  } else {
    const parts = [`Provider: ${item.provider}`];
    if (item.contextLength) parts.push(`Context: ${formatNumber(item.contextLength)}`);
    if (item.isCombo) parts.push('Combo');
    meta.textContent = parts.join(' · ');
  }

  const desc = document.createElement('div');
  desc.className = 'muted small-text';
  desc.textContent = isAuto ? item.description : item.reason;

  card.append(head, meta, desc);

  const selectAction = () => {
    state.selectedModel = item.id;
    updateSelectedModelUI();
  };
  card.addEventListener('click', selectAction);
  card.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectAction(); }
  });
  return card;
}

function renderModelsGrid() {
  const catalog = state.catalog;
  if (!catalog) return;

  const autoGrid = el('auto-routes-grid');
  autoGrid.replaceChildren(...catalog.autoRoutes.map(r => renderModelCard(r, { isAuto: true })));

  const query = el('model-search').value;
  const provider = el('model-provider-filter').value;
  const freeOnly = el('model-free-only').checked;

  const filteredFree = filterModels(catalog.freeModels, { query, provider, freeOnly: true });
  el('free-models-count').textContent = `${filteredFree.length} models`;
  const freeGrid = el('free-models-grid');
  if (filteredFree.length === 0) {
    freeGrid.innerHTML = '<div class="empty-state">Không có model miễn phí đã xác minh nào khớp bộ lọc. (Bridge không tự đoán miễn phí theo tên model.)</div>';
  } else {
    freeGrid.replaceChildren(...filteredFree.map(m => renderModelCard(m)));
  }

  const filteredAll = filterModels(catalog.models, { query, provider, freeOnly });
  el('all-models-count').textContent = `${filteredAll.length} / ${catalog.models.length} models`;
  el('models-count').textContent = `${filteredAll.length} hiển thị`;
  const allGrid = el('all-models-grid');
  if (filteredAll.length === 0) {
    allGrid.innerHTML = '<div class="empty-state">Không tìm thấy model phù hợp.</div>';
  } else {
    allGrid.replaceChildren(...filteredAll.map(m => renderModelCard(m)));
  }

  renderProviderStatus(catalog.providers);
  updateSelectedModelUI();
}

function renderProviderStatus(providers) {
  const container = el('provider-status-container');
  if (!providers || providers.length === 0) {
    container.innerHTML = '<div class="empty-state">Chưa có dữ liệu provider.</div>';
    return;
  }
  const wrap = document.createElement('div');
  wrap.className = 'table-wrap';
  const table = document.createElement('table');
  table.innerHTML = '<thead><tr><th>Provider</th><th>Trạng thái</th><th>Tổng Models</th><th>Free</th><th>Free Tier</th><th>Paid</th><th>Unverified</th></tr></thead><tbody></tbody>';
  const tbody = table.querySelector('tbody');
  for (const p of providers) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><strong></strong></td><td><span class="badge badge-online">Online</span></td><td>${p.modelCount}</td><td class="good">${p.freeCount}</td><td>${p.freeTierCount}</td><td class="bad">${p.paidCount}</td><td class="warn">${p.unverifiedCount}</td>`;
    tr.querySelector('strong').textContent = p.name;
    tbody.appendChild(tr);
  }
  wrap.appendChild(table);
  container.replaceChildren(wrap);
}

function applyCatalog(catalog) {
  const previousSelection = state.selectedModel;
  state.catalog = catalog;

  // Populate provider filter preserving selection if valid
  const provFilter = el('model-provider-filter');
  const prevProv = provFilter.value;
  provFilter.replaceChildren();
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = `Tất cả Provider (${catalog.providers.length})`;
  provFilter.appendChild(allOpt);
  for (const p of catalog.providers) {
    const opt = document.createElement('option');
    opt.value = p.name;
    opt.textContent = `${p.name} (${p.modelCount})`;
    provFilter.appendChild(opt);
  }
  if ([...provFilter.options].some(o => o.value === prevProv)) provFilter.value = prevProv;

  // Preserve previous selection if still valid
  const validIds = new Set([...catalog.autoRoutes.map(r => r.id), ...catalog.models.map(m => m.id)]);
  if (previousSelection && validIds.has(previousSelection)) {
    state.selectedModel = previousSelection;
  } else {
    state.selectedModel = 'auto:free';
  }

  el('nav-free-badge').textContent = catalog.freeModels.length > 0 ? `${catalog.freeModels.length} Free` : 'Strict';
  syncModelDropdowns(catalog);
  renderModelsGrid();
}

async function loadModelsCatalog(fresh = true) {
  const btn = el('refresh-models-btn');
  btn.disabled = true;
  try {
    const conn = currentConnection();
    const payload = conn.apiKey.trim() ? { ...conn, fresh } : { fresh };
    const data = await api('/api/omniroute/models', { method: 'POST', body: payload });
    applyCatalog(data);
    el('model-section').hidden = false;
    showToast(`Đã làm mới ${data.models.length} model từ OmniRoute.`, 'good');
  } catch (error) {
    showToast(errorPresentation(error).message, 'bad');
  } finally {
    btn.disabled = false;
  }
}

async function confirmPaidIfNeeded(modelId, actionLabel) {
  const info = findModelInfo(modelId);
  if (!state.settings.strictFreeMode) return true;
  if (info?.isFree) return true;
  if (modelId === 'auto:free' && !info?.available) {
    showToast(info?.note || errorPresentation({ code: 'AUTO_FREE_UNAVAILABLE' }).message, 'warn');
    return false;
  }
  const tierLabel = info?.tier === 'paid' ? 'model trả phí (Paid)' : 'model chưa xác minh giá (Unverified)';
  return await openModal({
    title: 'Cảnh báo chi phí — Strict Free Mode',
    htmlBody: `Bạn đang yêu cầu ${actionLabel} với "${modelId}", đây là ${tierLabel}. Strict Free Mode mặc định chặn các model chưa xác minh miễn phí. Bạn có chắc chắn muốn tiếp tục không?`,
    confirmText: 'Tôi hiểu, tiếp tục',
    danger: true,
  });
}

async function applyModelToOpenClaw(modelId, restart, button, output) {
  if (!currentConnection().apiKey.trim()) {
    showToast('Hãy nhập OmniRoute API Key ở mục Connections trước khi áp dụng.', 'warn');
    switchView('connections');
    return;
  }
  const confirmed = await confirmPaidIfNeeded(modelId, 'cấu hình OpenClaw');
  if (!confirmed) return;
  const info = findModelInfo(modelId);
  const allowPaidConfirmed = !info?.isFree;
  await withBusy(button, output, async () => {
    const data = await api('/api/openclaw/configure', {
      method: 'POST',
      body: {
        ...currentConnection(),
        model: modelId,
        restart,
        strictFree: state.settings.strictFreeMode,
        allowPaidConfirmed,
      },
    }, 240000);
    const mapping = data.mappingNote ? ` (${data.mappingNote})` : '';
    const msg = `${data.message}${mapping} ${data.restartRequired ? 'Cần restart Gateway để áp dụng.' : ''}`;
    if (output) output.textContent = msg;
    showToast(msg, 'good');
    await refreshHealth();
  });
}

async function testModelWithGuard(modelId, prompt, button, output) {
  if (!currentConnection().apiKey.trim()) {
    showToast('Hãy nhập OmniRoute API Key ở mục Connections trước khi kiểm tra model.', 'warn');
    switchView('connections');
    return;
  }
  const confirmed = await confirmPaidIfNeeded(modelId, 'gửi phép thử model');
  if (!confirmed) return;
  const info = findModelInfo(modelId);
  const allowPaidConfirmed = !info?.isFree;
  await withBusy(button, output, async () => {
    const data = await api('/api/omniroute/test', {
      method: 'POST',
      body: {
        ...currentConnection(),
        model: modelId,
        prompt: prompt || 'Xin chào, trả lời OK.',
        strictFree: state.settings.strictFreeMode,
        allowPaidConfirmed,
      },
    });
    if (output) output.textContent = `[Model: ${data.resolvedModel}]\n${data.result}`;
    showToast(`Phép thử model ${data.resolvedModel} thành công.`, 'good');
  });
}

function initModelsView() {
  el('refresh-models-btn').addEventListener('click', () => { void loadModelsCatalog(true); });
  el('model-search').addEventListener('input', renderModelsGrid);
  el('model-provider-filter').addEventListener('change', renderModelsGrid);
  el('model-free-only').addEventListener('change', renderModelsGrid);
  el('model-select').addEventListener('change', () => {
    state.selectedModel = el('model-select').value;
    updateSelectedModelUI();
  });

  el('apply-selected-model-btn').addEventListener('click', () => {
    void applyModelToOpenClaw(state.selectedModel, false, el('apply-selected-model-btn'), null);
  });
  el('test-selected-model-btn').addEventListener('click', () => {
    void testModelWithGuard(state.selectedModel, 'Xin chào, trả lời ngắn gọn OK.', el('test-selected-model-btn'), null);
  });

  el('validate-custom-model-btn').addEventListener('click', async () => {
    const modelId = el('custom-model-input').value.trim();
    if (!modelId) {
      el('custom-model-status').textContent = 'Hãy nhập model ID cần kiểm tra.';
      return;
    }
    el('validate-custom-model-btn').disabled = true;
    el('select-custom-model-btn').disabled = true;
    try {
      const conn = currentConnection();
      const data = await api('/api/omniroute/validate-model', {
        method: 'POST',
        body: { ...(conn.apiKey.trim() ? conn : {}), model: modelId },
      });
      state.customValidatedModel = data.valid ? modelId : null;
      el('select-custom-model-btn').disabled = !data.valid;
      el('custom-model-status').textContent = `${data.valid ? '✓ Hợp lệ' : '✗ Không tìm thấy'} [${tierBadgeInfo(data.tier).text}] — ${data.message}`;
      el('custom-model-status').className = `small-text ${data.valid ? 'good' : 'bad'}`;
    } catch (error) {
      el('custom-model-status').textContent = errorPresentation(error).message;
      el('custom-model-status').className = 'small-text bad';
    } finally {
      el('validate-custom-model-btn').disabled = false;
    }
  });

  el('select-custom-model-btn').addEventListener('click', () => {
    if (!state.customValidatedModel) return;
    state.selectedModel = state.customValidatedModel;
    updateSelectedModelUI();
    showToast(`Đã chọn model thủ công: ${state.selectedModel}`, 'good');
  });
}

// ==================== AI CHAT WORKSPACE (P5) ====================
async function loadConversations() {
  try {
    const data = await api('/api/chat/conversations');
    state.conversations = data.conversations || [];
    renderConversationList();
    if (state.activeConversationId && state.conversations.some(c => c.id === state.activeConversationId)) {
      await openConversation(state.activeConversationId);
    } else if (state.conversations.length > 0) {
      await openConversation(state.conversations[0].id);
    } else {
      state.activeConversationId = null;
      state.activeConversation = null;
      renderActiveConversation();
    }
  } catch (error) {
    showToast(errorPresentation(error).message, 'bad');
  }
}

function renderConversationList() {
  const list = el('chat-list');
  if (state.conversations.length === 0) {
    list.innerHTML = '<div class="empty-state small-text">Chưa có hội thoại. Bấm "+ Mới" để tạo.</div>';
    return;
  }
  list.replaceChildren();
  for (const conv of state.conversations) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chat-item ${conv.id === state.activeConversationId ? 'active' : ''}`;
    const left = document.createElement('div');
    left.style.minWidth = '0';
    const title = document.createElement('div');
    title.className = 'chat-item-title';
    title.textContent = conv.title;
    const sub = document.createElement('div');
    sub.className = 'chat-item-sub';
    sub.textContent = `${conv.messageCount} tin nhắn · ${conv.model}`;
    left.append(title, sub);
    btn.appendChild(left);
    btn.addEventListener('click', () => { void openConversation(conv.id); });
    list.appendChild(btn);
  }
}

async function openConversation(id) {
  try {
    const data = await api(`/api/chat/conversations/${encodeURIComponent(id)}`);
    state.activeConversationId = id;
    state.activeConversation = data.conversation;
    renderConversationList();
    renderActiveConversation();
  } catch (error) {
    showToast(errorPresentation(error).message, 'bad');
  }
}

function createChatMessageElement(msg) {
  const wrap = document.createElement('article');
  wrap.className = `chat-msg ${msg.role}`;

  const head = document.createElement('div');
  head.className = 'chat-msg-head';
  const roleSpan = document.createElement('span');
  roleSpan.textContent = msg.role === 'user' ? 'Bạn' : `AI${msg.model ? ` · ${msg.model}` : ''}`;

  const tools = document.createElement('div');
  tools.className = 'actions';
  if (msg.role === 'assistant') {
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'button ghost small';
    copyBtn.textContent = '📋 Sao chép';
    copyBtn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(msg.content); showToast('Đã sao chép phản hồi.', 'good'); }
      catch { showToast('Không thể sao chép vào clipboard.', 'warn'); }
    });
    tools.appendChild(copyBtn);
  }
  head.append(roleSpan, tools);

  const body = document.createElement('div');
  body.className = 'chat-msg-body';
  body.innerHTML = renderSafeMarkdown(msg.content);
  bindMarkdownCopyButtons(body);

  wrap.append(head, body);
  return wrap;
}

function bindMarkdownCopyButtons(container) {
  container.querySelectorAll('.md-copy-code').forEach(btn => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.md-code-block')?.querySelector('code')?.textContent || '';
      try { await navigator.clipboard.writeText(code); showToast('Đã sao chép đoạn mã.', 'good'); }
      catch { showToast('Không thể sao chép đoạn mã.', 'warn'); }
    });
  });
}

function renderActiveConversation() {
  const conv = state.activeConversation;
  const container = el('chat-messages');
  el('rename-chat-btn').disabled = !conv;
  el('delete-chat-btn').disabled = !conv;
  el('export-chat-toggle').disabled = !conv;
  el('chat-regenerate-btn').disabled = !conv || !conv.messages?.some(m => m.role === 'user') || state.chatStreaming;

  if (!conv) {
    el('chat-active-title').textContent = 'Chưa chọn hội thoại';
    container.innerHTML = '<div class="empty-state"><h3>AI Chat Workspace</h3><p class="small-text">Tạo hội thoại mới hoặc nhập prompt bên dưới để bắt đầu trò chuyện qua OmniRoute.</p></div>';
    return;
  }

  el('chat-active-title').textContent = conv.title;
  if ([...el('chat-model-select').options].some(o => o.value === conv.model)) {
    el('chat-model-select').value = conv.model;
  }

  if (!conv.messages || conv.messages.length === 0) {
    container.innerHTML = '<div class="empty-state">Hội thoại trống. Hãy nhập prompt bên dưới để bắt đầu!</div>';
    return;
  }

  container.replaceChildren(...conv.messages.map(createChatMessageElement));
  container.scrollTop = container.scrollHeight;
}

async function sendChatMessage({ regenerate = false } = {}) {
  if (state.chatStreaming) return;
  const promptInput = el('chat-input');
  const prompt = regenerate ? '' : promptInput.value.trim();
  if (!regenerate && !prompt) return;

  const selectedModel = el('chat-model-select').value || 'auto:free';
  const confirmed = await confirmPaidIfNeeded(selectedModel, 'gửi tin nhắn AI Chat');
  if (!confirmed) return;

  if (!state.activeConversationId) {
    const created = await api('/api/chat/conversations', { method: 'POST', body: { model: selectedModel } });
    state.activeConversationId = created.conversation.id;
    state.activeConversation = created.conversation;
  }

  const convId = state.activeConversationId;
  const info = findModelInfo(selectedModel);
  const allowPaidConfirmed = !info?.isFree;
  const conn = currentConnection();

  if (!regenerate) {
    promptInput.value = '';
    if (!state.activeConversation.messages) state.activeConversation.messages = [];
    state.activeConversation.messages.push({ role: 'user', content: prompt, model: selectedModel, createdAt: new Date().toISOString() });
    renderActiveConversation();
  }

  const container = el('chat-messages');
  const assistantEl = createChatMessageElement({ role: 'assistant', content: 'Đang suy nghĩ…', model: selectedModel });
  container.appendChild(assistantEl);
  container.scrollTop = container.scrollHeight;
  const bodyEl = assistantEl.querySelector('.chat-msg-body');

  state.chatStreaming = true;
  state.chatAbortController = new AbortController();
  el('chat-send-btn').disabled = true;
  el('chat-stop-btn').hidden = false;
  el('chat-regenerate-btn').disabled = true;
  el('chat-stream-status').textContent = `Đang gửi yêu cầu tới ${selectedModel}…`;

  let streamedText = '';
  try {
    const response = await fetch(`/api/chat/conversations/${encodeURIComponent(convId)}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(conn.apiKey.trim() ? conn : {}),
        model: selectedModel,
        prompt,
        regenerate,
        strictFree: state.settings.strictFreeMode,
        allowPaidConfirmed,
      }),
      signal: state.chatAbortController.signal,
    });

    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      throw Object.assign(new Error(errJson.message || 'Không thể gửi tin nhắn.'), { code: errJson.code || `HTTP_${response.status}` });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let currentEvent = 'message';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx = buffer.indexOf('\n');
      while (idx !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        idx = buffer.indexOf('\n');

        if (!line) { currentEvent = 'message'; continue; }
        if (line.startsWith('event:')) { currentEvent = line.slice(6).trim(); continue; }
        if (line.startsWith('data:')) {
          const payload = JSON.parse(line.slice(5).trim());
          if (currentEvent === 'meta') {
            el('chat-stream-status').textContent = `Đang stream từ ${payload.resolvedModel}${payload.mappingNote ? ` · ${payload.mappingNote}` : ''}`;
          } else if (currentEvent === 'delta') {
            streamedText += payload.content || '';
            bodyEl.innerHTML = renderSafeMarkdown(streamedText);
            container.scrollTop = container.scrollHeight;
          } else if (currentEvent === 'error') {
            throw Object.assign(new Error(payload.message || 'Lỗi streaming.'), { code: payload.code || 'OMNIROUTE_REQUEST_FAILED' });
          } else if (currentEvent === 'done') {
            bindMarkdownCopyButtons(bodyEl);
          }
        }
      }
    }
    el('chat-stream-status').textContent = '';
    await loadConversations();
  } catch (error) {
    if (error.name === 'AbortError') {
      el('chat-stream-status').textContent = 'Đã dừng tạo phản hồi.';
      showToast('Đã dừng tạo phản hồi.', 'warn');
    } else {
      const pres = errorPresentation(error);
      bodyEl.innerHTML = renderSafeMarkdown(`**Lỗi:** ${pres.message}${pres.guidance ? `\n\n> ${pres.guidance}` : ''}`);
      el('chat-stream-status').textContent = pres.message;
      showToast(pres.message, 'bad');
    }
  } finally {
    state.chatStreaming = false;
    state.chatAbortController = null;
    el('chat-send-btn').disabled = false;
    el('chat-stop-btn').hidden = true;
    el('chat-regenerate-btn').disabled = !state.activeConversation?.messages?.some(m => m.role === 'user');
  }
}

function initChatWorkspace() {
  el('new-chat-btn').addEventListener('click', async () => {
    try {
      const created = await api('/api/chat/conversations', { method: 'POST', body: { model: el('chat-model-select').value || 'auto:free' } });
      state.activeConversationId = created.conversation.id;
      await loadConversations();
      el('chat-input').focus();
    } catch (error) {
      showToast(errorPresentation(error).message, 'bad');
    }
  });

  el('rename-chat-btn').addEventListener('click', async () => {
    if (!state.activeConversation) return;
    const nextTitle = await openModal({
      title: 'Đổi tên hội thoại',
      htmlBody: 'Nhập tên mới cho hội thoại hiện tại:',
      confirmText: 'Lưu tên',
      inputValue: state.activeConversation.title,
    });
    if (!nextTitle || !nextTitle.trim()) return;
    try {
      await api(`/api/chat/conversations/${encodeURIComponent(state.activeConversation.id)}`, { method: 'PATCH', body: { title: nextTitle.trim() } });
      await loadConversations();
      showToast('Đã đổi tên hội thoại.', 'good');
    } catch (error) {
      showToast(errorPresentation(error).message, 'bad');
    }
  });

  el('delete-chat-btn').addEventListener('click', async () => {
    if (!state.activeConversation) return;
    const ok = await openModal({
      title: 'Xóa hội thoại',
      htmlBody: `Bạn có chắc muốn xóa hội thoại "${state.activeConversation.title}"?`,
      confirmText: 'Xóa',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/chat/conversations/${encodeURIComponent(state.activeConversation.id)}`, { method: 'DELETE' });
      state.activeConversationId = null;
      await loadConversations();
      showToast('Đã xóa hội thoại.', 'good');
    } catch (error) {
      showToast(errorPresentation(error).message, 'bad');
    }
  });

  el('clear-chats-btn').addEventListener('click', () => void clearAllChats());

  el('export-chat-toggle').addEventListener('click', () => {
    el('export-chat-menu').hidden = !el('export-chat-menu').hidden;
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.dropdown')) el('export-chat-menu').hidden = true;
  });
  document.querySelectorAll('[data-export-format]').forEach(btn => {
    btn.addEventListener('click', () => {
      el('export-chat-menu').hidden = true;
      if (!state.activeConversationId) return;
      const fmt = btn.dataset.exportFormat;
      window.location.assign(`/api/chat/conversations/${encodeURIComponent(state.activeConversationId)}/export?format=${fmt}`);
    });
  });

  el('chat-send-btn').addEventListener('click', () => { void sendChatMessage(); });
  el('chat-regenerate-btn').addEventListener('click', () => { void sendChatMessage({ regenerate: true }); });
  el('chat-stop-btn').addEventListener('click', async () => {
    state.chatAbortController?.abort();
    if (state.activeConversationId) {
      await api(`/api/chat/conversations/${encodeURIComponent(state.activeConversationId)}/stop`, { method: 'POST', body: {} }).catch(() => {});
    }
  });
  el('chat-input').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendChatMessage();
    }
  });
}

async function clearAllChats() {
  const ok = await openModal({
    title: 'Xóa toàn bộ lịch sử AI Chat',
    htmlBody: 'Hành động này sẽ xóa tất cả các hội thoại đã lưu cục bộ và không thể hoàn tác.',
    confirmText: 'Xóa tất cả',
    danger: true,
  });
  if (!ok) return;
  try {
    await api('/api/chat/conversations', { method: 'DELETE' });
    state.activeConversationId = null;
    await loadConversations();
    showToast('Đã xóa toàn bộ lịch sử hội thoại.', 'good');
  } catch (error) {
    showToast(errorPresentation(error).message, 'bad');
  }
}

// ==================== AGENT WORKSPACE (P6) ====================
async function loadAgentsOverview() {
  try {
    const data = await api('/api/agents/overview');
    state.agentsOverview = data;
    el('agent-stat-total').textContent = String(data.summary.totalAgents);
    el('agent-stat-running').textContent = String(data.summary.runningTasks);
    el('agent-stat-completed').textContent = String(data.summary.completedTasks);
    el('agent-stat-failed').textContent = String(data.summary.failedTasks + data.summary.stoppedTasks);

    el('agents-status-note').textContent = data.agentsAvailable
      ? `Tìm thấy ${data.agents.length} agent từ OpenClaw CLI.`
      : (data.agentsError || 'Không đọc được danh sách agent.');

    const agentsContainer = el('agents-list-container');
    const agentSelect = el('agent-select');
    if (data.agents.length === 0) {
      agentsContainer.innerHTML = '<div class="empty-state">Chưa có agent nào được cấu hình trong OpenClaw.</div>';
    } else {
      agentSelect.replaceChildren();
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      const table = document.createElement('table');
      table.innerHTML = '<thead><tr><th>Agent ID</th><th>Model</th><th>Workspace</th><th>Trạng thái</th></tr></thead><tbody></tbody>';
      const tbody = table.querySelector('tbody');
      for (const a of data.agents) {
        const opt = document.createElement('option');
        opt.value = a.id;
        opt.textContent = a.isDefault ? `${a.id} (Mặc định)` : a.id;
        agentSelect.appendChild(opt);

        const tr = document.createElement('tr');
        tr.innerHTML = '<td><code></code></td><td><code class="m"></code></td><td class="w small-text muted"></td><td><span class="badge badge-online">Available</span></td>';
        tr.querySelector('code').textContent = a.id + (a.isDefault ? ' ★' : '');
        tr.querySelector('.m').textContent = a.model || '—';
        tr.querySelector('.w').textContent = a.workspace || '—';
        tbody.appendChild(tr);
      }
      wrap.appendChild(table);
      agentsContainer.replaceChildren(wrap);
    }

    el('automations-status-note').textContent = data.automationsAvailable
      ? `${data.automations.length} automation/cron đang cấu hình.`
      : (data.automationsError || 'Automations chưa khả dụng.');
    const autoContainer = el('automations-list-container');
    if (!data.automationsAvailable || data.automations.length === 0) {
      autoContainer.innerHTML = `<div class="empty-state small-text">${data.automationsAvailable ? 'Chưa có automation nào.' : 'Not Available — Cần OpenClaw Gateway đang chạy và cấu hình xác thực.'}</div>`;
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      const table = document.createElement('table');
      table.innerHTML = '<thead><tr><th>Tên</th><th>Lịch</th><th>Trạng thái</th></tr></thead><tbody></tbody>';
      const tbody = table.querySelector('tbody');
      for (const c of data.automations) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td class="n"></td><td class="s mono"></td><td class="st"></td>';
        tr.querySelector('.n').textContent = c.name;
        tr.querySelector('.s').textContent = c.schedule || '—';
        tr.querySelector('.st').textContent = c.lastStatus || (c.enabled ? 'Enabled' : 'Disabled');
        tbody.appendChild(tr);
      }
      wrap.appendChild(table);
      autoContainer.replaceChildren(wrap);
    }

    renderAgentTasks(data.tasks || []);
  } catch (error) {
    showToast(errorPresentation(error).message, 'bad');
  }
}

function renderAgentTasks(tasks) {
  const container = el('agent-tasks-container');
  if (tasks.length === 0) {
    container.innerHTML = '<div class="empty-state">Chưa có tác vụ Agent nào trong lịch sử.</div>';
    return;
  }
  container.replaceChildren();
  for (const task of tasks) {
    const card = document.createElement('div');
    card.className = 'panel';
    card.style.marginBottom = '12px';
    card.style.padding = '14px 16px';

    const head = document.createElement('div');
    head.className = 'section-heading';
    head.style.marginBottom = '8px';

    const titleWrap = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `Agent: ${task.agentId} · ${new Date(task.createdAt).toLocaleString('vi-VN')}`;
    const promptP = document.createElement('div');
    promptP.className = 'small-text muted';
    promptP.textContent = `Prompt: ${task.prompt}`;
    titleWrap.append(title, promptP);

    const right = document.createElement('div');
    right.className = 'actions';
    const badge = document.createElement('span');
    badge.className = `badge ${task.status === 'completed' ? 'badge-online' : task.status === 'running' ? 'badge-primary' : 'badge-error'}`;
    badge.textContent = task.status.toUpperCase();
    right.appendChild(badge);
    if (task.status === 'running') {
      const stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.className = 'button danger small';
      stopBtn.textContent = '□ Dừng';
      stopBtn.addEventListener('click', async () => {
        await api(`/api/agents/tasks/${encodeURIComponent(task.id)}/stop`, { method: 'POST', body: {} });
        showToast('Đã gửi lệnh dừng tác vụ.', 'warn');
        await loadAgentsOverview();
      });
      right.appendChild(stopBtn);
    }
    head.append(titleWrap, right);
    card.appendChild(head);

    if (task.output || task.errorMessage) {
      const pre = document.createElement('pre');
      pre.className = 'terminal';
      pre.style.minHeight = '60px';
      pre.style.maxHeight = '220px';
      pre.textContent = task.output || `Lỗi (${task.errorCode}): ${task.errorMessage}`;
      card.appendChild(pre);
    }

    if (task.logs?.length) {
      const details = document.createElement('details');
      details.className = 'technical';
      const summary = document.createElement('summary');
      summary.textContent = `Task Logs (${task.logs.length} dòng)`;
      const code = document.createElement('code');
      code.textContent = task.logs.join('\n');
      details.append(summary, code);
      card.appendChild(details);
    }
    container.appendChild(card);
  }
}

function initAgentWorkspace() {
  el('refresh-agents-btn').addEventListener('click', () => { void loadAgentsOverview(); });
  el('clear-agent-tasks-btn').addEventListener('click', () => void clearAgentTasks());

  el('agent-task-form').addEventListener('submit', async e => {
    e.preventDefault();
    const agentId = el('agent-select').value || 'main';
    const model = el('agent-model-override').value.trim();
    const prompt = el('agent-task-prompt').value.trim();
    const local = el('agent-task-local').checked;
    if (!prompt) return;

    const modelInfo = model ? findModelInfo(model) : null;
    const isPaidModel = Boolean(modelInfo && modelInfo.tier === 'paid');

    let confirmed = false;
    try {
      const risk = await api('/api/agents/check-risk', { method: 'POST', body: { prompt, isPaidModel } });
      if (risk.requiresConfirmation && state.settings.confirmSensitiveActions) {
        const box = document.createElement('div');
        const p = document.createElement('p');
        p.textContent = 'Tác vụ này chứa dấu hiệu hành động có tác động lớn. Bridge không tự động cấp quyền hệ thống:';
        const ul = document.createElement('ul');
        ul.className = 'modal-list';
        for (const flag of risk.riskFlags) {
          const li = document.createElement('li');
          li.textContent = flag;
          ul.appendChild(li);
        }
        box.append(p, ul);
        const ok = await openModal({
          title: 'Xác nhận quyền thực thi tác vụ Agent',
          htmlBody: box,
          confirmText: 'Tôi xác nhận chạy tác vụ',
          danger: true,
        });
        if (!ok) return;
        confirmed = true;
      }
    } catch (error) {
      showToast(errorPresentation(error).message, 'bad');
      return;
    }

    const btn = el('run-agent-task-btn');
    const notice = el('agent-task-notice');
    btn.disabled = true;
    notice.hidden = false;
    notice.className = 'notice';
    notice.textContent = `Đang chạy tác vụ trên agent "${agentId}"… (giới hạn tối đa 120 giây)`;
    try {
      const res = await api('/api/agents/tasks', {
        method: 'POST',
        body: { agentId, prompt, ...(model ? { model } : {}), local, confirmed, isPaidModel },
      }, 130000);
      if (res.success) {
        notice.className = 'notice good';
        notice.textContent = `Tác vụ hoàn thành trên agent "${agentId}".`;
        showToast('Tác vụ OpenClaw Agent đã hoàn thành.', 'good');
        el('agent-task-prompt').value = '';
      } else {
        notice.className = 'notice warn';
        notice.textContent = `Tác vụ không hoàn thành (${res.task?.errorCode || 'FAILED'}): ${res.task?.errorMessage || ''}`;
      }
      await loadAgentsOverview();
    } catch (error) {
      reportNotice(notice, error, null, 'bad');
      showToast(errorPresentation(error).message, 'bad');
    } finally {
      btn.disabled = false;
    }
  });
}

async function clearAgentTasks() {
  const ok = await openModal({
    title: 'Xóa lịch sử tác vụ Agent',
    htmlBody: 'Xóa toàn bộ lịch sử chạy tác vụ lưu cục bộ trên Bridge?',
    confirmText: 'Xóa',
    danger: true,
  });
  if (!ok) return;
  try {
    await api('/api/agents/tasks', { method: 'DELETE' });
    await loadAgentsOverview();
    showToast('Đã xóa lịch sử tác vụ Agent.', 'good');
  } catch (error) {
    showToast(errorPresentation(error).message, 'bad');
  }
}

// ==================== USAGE & COST (P7) ====================
async function loadUsageSummary() {
  try {
    const data = await api('/api/usage/summary');
    el('usage-total-req').textContent = formatNumber(data.totalRequests);
    el('usage-req-breakdown').textContent = `${data.successRequests} thành công · ${data.failedRequests} thất bại`;
    el('usage-total-tokens').textContent = formatNumber(data.totalTokens);
    el('usage-io-tokens').textContent = `Input: ${formatNumber(data.inputTokens)} · Output: ${formatNumber(data.outputTokens)}`;
    el('usage-est-cost').textContent = typeof data.estimatedCostUsd === 'number' ? `$${data.estimatedCostUsd.toFixed(6)}` : 'Not Available';
    el('usage-free-quota').textContent = typeof data.freeQuotaRemaining === 'number' ? formatNumber(data.freeQuotaRemaining) : 'Not Available';
    el('usage-free-quota-note').textContent = data.freeQuotaNote || 'Phụ thuộc API provider';

    const tableBox = el('usage-model-table');
    if (!data.byModel || data.byModel.length === 0) {
      tableBox.innerHTML = '<div class="empty-state">Chưa có request nào được ghi nhận qua Bridge.</div>';
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      const table = document.createElement('table');
      table.innerHTML = '<thead><tr><th>Provider</th><th>Model</th><th>Tier</th><th>Requests</th><th>OK / Lỗi</th><th>Total Tokens</th><th>Est. Cost</th></tr></thead><tbody></tbody>';
      const tbody = table.querySelector('tbody');
      for (const row of data.byModel) {
        const tierInfo = tierBadgeInfo(row.tier);
        const tr = document.createElement('tr');
        tr.innerHTML = `<td class="p"></td><td class="m mono"></td><td><span class="badge ${tierInfo.cls}">${tierInfo.text}</span></td><td>${row.requests}</td><td>${row.success} / ${row.failed}</td><td>${formatNumber(row.totalTokens)}</td><td>${typeof row.estimatedCostUsd === 'number' ? `$${row.estimatedCostUsd.toFixed(6)}` : 'Not Available'}</td>`;
        tr.querySelector('.p').textContent = row.provider;
        tr.querySelector('.m').textContent = row.model;
        tbody.appendChild(tr);
      }
      wrap.appendChild(table);
      tableBox.replaceChildren(wrap);
    }

    const ocBox = el('openclaw-usage-box');
    if (data.openclawGatewayUsage?.available) {
      const pre = document.createElement('pre');
      pre.className = 'terminal';
      pre.style.minHeight = '80px';
      pre.textContent = JSON.stringify(data.openclawGatewayUsage.data, null, 2);
      ocBox.replaceChildren(pre);
    } else {
      ocBox.textContent = `Not Available — ${data.openclawGatewayUsage?.reason || 'Không có dữ liệu từ OpenClaw Gateway.'}`;
    }
  } catch (error) {
    showToast(errorPresentation(error).message, 'bad');
  }
}

async function clearUsageRecords() {
  const ok = await openModal({
    title: 'Xóa thống kê Usage cục bộ',
    htmlBody: 'Xóa toàn bộ bản ghi thống kê request/token đã lưu cục bộ?',
    confirmText: 'Xóa',
    danger: true,
  });
  if (!ok) return;
  try {
    await api('/api/usage/records', { method: 'DELETE' });
    await loadUsageSummary();
    showToast('Đã xóa thống kê Usage cục bộ.', 'good');
  } catch (error) {
    showToast(errorPresentation(error).message, 'bad');
  }
}

// ==================== LIVE LOGS (P1-T04) ====================
const logPoller = createPoller(async () => {
  const lines = Number(el('log-lines').value);
  if (!Number.isInteger(lines) || lines < 1 || lines > 500) {
    el('log-status').textContent = 'Chọn số dòng từ 1 đến 500.';
    return;
  }
  el('logs').disabled = true;
  el('log-output').setAttribute('aria-busy', 'true');
  el('log-status').textContent = 'Đang đọc logs…';
  el('log-details').hidden = true;
  try {
    const data = await api(`/api/openclaw/logs?lines=${lines}`, undefined, 35000);
    const scroll = el('log-output').scrollTop;
    el('log-output').textContent = data.lines.join('\n') || 'Chưa có log.';
    el('log-output').scrollTop = el('log-autoscroll').checked ? el('log-output').scrollHeight : scroll;
    el('log-source').textContent = data.source === 'openclaw' ? 'OpenClaw' : 'Bridge';
    el('log-updated').textContent = `Cập nhật ${time(data.updatedAt || Date.now())}`;
    el('log-status').textContent = `${data.lines.length} dòng · giới hạn ${lines} dòng.`;
    if (data.code) {
      reportSimple(el('log-status'), { code: data.code, message: data.message }, 'log');
      el('log-status').textContent += ' Nguồn hiện tại: Bridge.';
    }
  } catch (error) {
    reportSimple(el('log-status'), error, 'log');
  } finally {
    el('logs').disabled = false;
    el('log-output').setAttribute('aria-busy', 'false');
  }
}, { isHidden: () => document.hidden });

function initLogs() {
  el('logs').addEventListener('click', () => { void logPoller.refresh(); });
  el('log-auto-refresh').addEventListener('change', () => {
    if (el('log-auto-refresh').checked) void logPoller.start();
    else logPoller.stop();
  });
  el('log-autoscroll').addEventListener('change', () => {
    if (el('log-autoscroll').checked) el('log-output').scrollTop = el('log-output').scrollHeight;
  });
  el('log-lines').addEventListener('change', () => {
    if (el('log-auto-refresh').checked) void logPoller.refresh();
  });
}

// ==================== SETTINGS (P4, P7) ====================
function renderSettingsState() {
  const s = state.settings;
  el('setting-strict-free').checked = s.strictFreeMode;
  el('setting-confirm-actions').checked = s.confirmSensitiveActions;
  el('setting-auto-health').checked = s.autoRefreshHealth;
  if (s.defaultBaseUrl) el('setting-default-base-url').value = s.defaultBaseUrl;

  const pill = el('strict-free-pill');
  pill.textContent = s.strictFreeMode ? '🛡 Strict Free: ON' : '⚠ Strict Free: OFF';
  pill.className = `badge ${s.strictFreeMode ? 'badge-free' : 'badge-paid'}`;

  const bannerText = s.strictFreeMode
    ? 'Strict Free Mode đang bật: Ưu tiên auto:free và model đã xác minh miễn phí. Không tự động fallback sang model trả phí.'
    : 'CẢNH BÁO: Strict Free Mode đang TẮT. Bạn có thể gọi model trả phí nếu chọn chúng.';
  for (const id of ['models-strict-banner', 'usage-cost-banner']) {
    const node = el(id);
    if (node) {
      node.className = `notice ${s.strictFreeMode ? 'good' : 'warn'}`;
      node.textContent = bannerText;
    }
  }
}

async function loadSettings() {
  try {
    state.settings = await api('/api/system/settings');
    renderSettingsState();
    if (state.settings.autoRefreshHealth) void healthPoller.start();
    else void healthPoller.refresh();
  } catch {
    void healthPoller.start();
  }
}

function initSettings() {
  el('save-settings-btn').addEventListener('click', async () => {
    const nextStrictFree = el('setting-strict-free').checked;
    if (state.settings.strictFreeMode && !nextStrictFree) {
      const ok = await openModal({
        title: 'Tắt Strict Free Mode?',
        htmlBody: 'Tắt Strict Free Mode sẽ cho phép gọi các model trả phí hoặc chưa xác minh giá mà không bị chặn mặc định. Bạn vẫn chắc chắn muốn tắt?',
        confirmText: 'Tắt Strict Free Mode',
        danger: true,
      });
      if (!ok) {
        el('setting-strict-free').checked = true;
        return;
      }
    }
    try {
      state.settings = await api('/api/system/settings', {
        method: 'POST',
        body: {
          strictFreeMode: nextStrictFree,
          confirmSensitiveActions: el('setting-confirm-actions').checked,
          autoRefreshHealth: el('setting-auto-health').checked,
          defaultBaseUrl: el('setting-default-base-url').value.trim(),
        },
      });
      renderSettingsState();
      if (state.settings.autoRefreshHealth) void healthPoller.start();
      else healthPoller.stop();
      showToast('Đã lưu cài đặt hệ thống.', 'good');
    } catch (error) {
      showToast(errorPresentation(error).message, 'bad');
    }
  });

  el('refresh-usage-btn').addEventListener('click', () => { void loadUsageSummary(); });
  el('clear-usage-btn').addEventListener('click', () => { void clearUsageRecords(); });
  el('refresh-backups-btn').addEventListener('click', () => { void loadBackups(); });
  el('settings-clear-chats').addEventListener('click', () => { void clearAllChats(); });
  el('settings-clear-usage').addEventListener('click', () => { void clearUsageRecords(); });
  el('settings-clear-tasks').addEventListener('click', () => { void clearAgentTasks(); });
}

// ==================== BOOTSTRAP ====================
document.addEventListener('visibilitychange', () => {
  healthPoller.visibilityChanged();
  logPoller.visibilityChanged();
});
window.addEventListener('pagehide', () => {
  healthPoller.stop();
  logPoller.stop();
});
window.addEventListener('pageshow', event => {
  if (event.persisted) {
    if (state.settings.autoRefreshHealth) void healthPoller.start();
    if (el('log-auto-refresh').checked) void logPoller.start();
  }
});

initTheme();
initNavigation();
initRuntimeControls();
initApiKeyUX();
initModelsView();
initChatWorkspace();
initAgentWorkspace();
initLogs();
initSettings();
void loadSettings();
