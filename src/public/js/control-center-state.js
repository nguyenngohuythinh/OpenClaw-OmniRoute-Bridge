// Shared by the dashboard and Node regression tests; no DOM/global timer work on import.
export function createPoller(task, { isHidden = () => false, activeMs = 7000, inactiveMs = 45000,
  setTimer = setTimeout, clearTimer = clearTimeout, onError = () => {} } = {}) {
  let timer; let pending; let started = false;
  const cancel = () => { if (timer !== undefined) clearTimer(timer); timer = undefined; };
  const schedule = () => {
    cancel();
    if (started) timer = setTimer(() => { timer = undefined; void refresh(); }, isHidden() ? inactiveMs : activeMs);
  };
  function refresh() {
    if (pending) return pending;
    cancel();
    pending = Promise.resolve().then(task).catch(onError).finally(() => { pending = undefined; schedule(); });
    return pending;
  }
  return {
    refresh,
    async refreshAfterCurrent() { if (pending) await pending; return refresh(); },
    start() { started = true; return refresh(); },
    stop() { started = false; cancel(); },
    visibilityChanged() { if (!started) return; if (isHidden()) schedule(); else { cancel(); void refresh(); } },
  };
}

const messages = {
  OPENCLAW_READY: 'OpenClaw đã sẵn sàng nhận yêu cầu.',
  OPENCLAW_STOPPED: 'OpenClaw đang dừng. Chọn Start để khởi động Gateway.',
  OPENCLAW_NOT_INSTALLED: 'Chưa tìm thấy OpenClaw. Hãy cài đặt hoặc kiểm tra đường dẫn OPENCLAW_COMMAND, rồi làm mới trạng thái.',
  OPENCLAW_GATEWAY_UNREACHABLE: 'OpenClaw đang chạy nhưng chưa kết nối được Gateway. Kiểm tra cổng và xác thực Gateway.',
  OPENCLAW_STATUS_UNKNOWN: 'Chưa xác định được trạng thái OpenClaw. Làm mới trạng thái hoặc kiểm tra Gateway trong terminal.',
  OPENCLAW_BUSY: 'Một thao tác OpenClaw đang được xử lý. Hãy chờ trạng thái cập nhật trước khi thử lại.',
  OPENCLAW_TIMEOUT: 'Thao tác OpenClaw đã hết thời gian chờ. Gateway có thể vẫn đang xử lý; hãy kiểm tra trạng thái trước khi thử lại.',
  OPENCLAW_COMMAND_FAILED: 'Không thể chạy lệnh OpenClaw. Kiểm tra cài đặt, quyền truy cập và cấu hình Gateway.',
  OPENCLAW_RUNTIME_FAILED: 'OpenClaw chưa xác nhận thao tác. Kiểm tra Gateway service và quyền chạy trên Windows.',
  OPENCLAW_SERVICE_NOT_INSTALLED: 'Chưa có Gateway service. Chạy openclaw gateway install trong terminal rồi thử lại.',
  OPENCLAW_PERMISSION_DENIED: 'Không đủ quyền điều khiển OpenClaw. Kiểm tra quyền của tài khoản chạy Gateway service.',
  OPENCLAW_CLI_UNSUPPORTED: 'Phiên bản OpenClaw chưa hỗ trợ lệnh này. Kiểm tra hoặc cập nhật OpenClaw.',
  CONFIG_MISSING: 'Chưa có cấu hình OpenClaw. Chạy openclaw onboard để tạo cấu hình trước.',
  CONFIG_UNAVAILABLE: 'Chưa đọc được cấu hình OpenClaw. Đang hiển thị log thao tác của Bridge.',
  CONFIG_PERMISSION_DENIED: 'Không đọc hoặc ghi được cấu hình OpenClaw. Kiểm tra quyền truy cập file.',
  CONFIG_INVALID: 'Cấu hình OpenClaw không hợp lệ. Kiểm tra bằng openclaw config validate hoặc openclaw doctor --fix.',
  CONFIG_VALIDATION_FAILED: 'OpenClaw từ chối cấu hình mới. Bản cấu hình trước đó đã được giữ nguyên an toàn.',
  CONFIG_BUSY: 'Đang có thao tác ghi cấu hình khác. Hãy đợi hoàn tất rồi thử lại.',
  CONFIG_CHANGED: 'File cấu hình đã thay đổi từ bên ngoài. Hãy làm mới trạng thái rồi áp dụng lại.',
  CONFIG_INCLUDES_UNSUPPORTED: 'Cấu hình đang dùng $include. Hãy chỉnh sửa trực tiếp bằng OpenClaw CLI.',
  CONFIG_READ_ONLY: 'Cấu hình OpenClaw đang ở chế độ chỉ đọc.',
  CONFIG_UNSUPPORTED: 'Không hỗ trợ ghi đè symlink hoặc file cấu hình không hợp lệ.',
  BACKUP_NOT_FOUND: 'Không tìm thấy file sao lưu được chọn.',
  PORT_IN_USE: 'Cổng Gateway đang bị chiếm. Kiểm tra ứng dụng đang dùng cổng trước khi khởi động lại.',
  CLI_OUTPUT_INVALID: 'Không đọc được kết quả từ OpenClaw. Kiểm tra phiên bản CLI đang sử dụng.',
  CLI_OUTPUT_LIMIT: 'OpenClaw trả quá nhiều dữ liệu. Giảm số dòng log hoặc kiểm tra CLI.',
  OMNIROUTE_OFFLINE: 'Không kết nối được tới OmniRoute. Hãy chắc chắn OmniRoute đang chạy tại cổng 20128.',
  OMNIROUTE_TIMEOUT: 'OmniRoute không phản hồi trong thời gian chờ. Kiểm tra trạng thái OmniRoute hoặc provider.',
  OMNIROUTE_INVALID_KEY: 'OmniRoute từ chối API Key (401/403). Bấm "Lấy API Key" để mở API Manager và kiểm tra lại khóa.',
  OMNIROUTE_AUTH_REQUIRED: 'OmniRoute đang online và yêu cầu API Key. Nhập OmniRoute API Key ở mục Connections để tải danh mục model.',
  OMNIROUTE_NOT_FOUND: 'Không tìm thấy endpoint hoặc model trên OmniRoute. Kiểm tra lại Base URL (mặc định http://127.0.0.1:20128).',
  OMNIROUTE_INVALID_RESPONSE: 'OmniRoute trả về dữ liệu không đúng chuẩn OpenAI /v1/models.',
  OMNIROUTE_REQUEST_FAILED: 'Yêu cầu tới OmniRoute bị từ chối. Kiểm tra provider, model và giới hạn sử dụng.',
  OMNIROUTE_CONNECTION_REQUIRED: 'Chưa có kết nối OmniRoute trong phiên hiện tại. Hãy nhập Base URL và API Key ở mục Connections trước.',
  INVALID_BASE_URL: 'Base URL không hợp lệ. Chỉ dùng địa chỉ http:// hoặc https:// không chứa thông tin đăng nhập.',
  MODEL_UNAVAILABLE: 'Model được chọn không có trong danh mục OmniRoute hiện tại. Hãy làm mới danh sách model.',
  AUTO_FREE_UNAVAILABLE: 'Chế độ auto:free chưa khả dụng vì chưa có model hoặc combo miễn phí nào được xác minh metadata trên OmniRoute.',
  STRICT_FREE_BLOCKED: 'Strict Free Mode đã chặn model trả phí hoặc chưa xác minh giá để bảo vệ chi phí.',
  QUOTA_EXHAUSTED: 'Đã hết quota miễn phí hoặc vượt giới hạn tốc độ (429). Bridge không tự chuyển sang model trả phí — hãy chờ hoặc chọn route miễn phí khác.',
  PERMISSION_CONFIRMATION_REQUIRED: 'Tác vụ có hành động nhạy cảm và yêu cầu xác nhận rõ ràng trước khi thực thi.',
  CHAT_ABORTED: 'Đã dừng tạo phản hồi AI theo yêu cầu.',
  TASK_STOPPED: 'Đã dừng tác vụ Agent theo yêu cầu.',
  NETWORK_ERROR: 'Không kết nối được Bridge. Kiểm tra Bridge còn chạy tại localhost:3000 và thử làm mới.',
  REQUEST_TIMEOUT: 'Bridge chưa phản hồi trong thời gian chờ. Hãy làm mới trạng thái trước khi thử lại.',
};

const guidances = {
  OPENCLAW_NOT_INSTALLED: 'Cài OpenClaw CLI hoặc đặt biến môi trường OPENCLAW_COMMAND trỏ đến openclaw.cmd.',
  OPENCLAW_SERVICE_NOT_INSTALLED: 'Mở PowerShell và chạy: openclaw.cmd gateway install',
  CONFIG_MISSING: 'Mở PowerShell và chạy: openclaw.cmd onboard',
  CONFIG_INVALID: 'Kiểm tra cấu hình bằng lệnh: openclaw.cmd config validate hoặc openclaw.cmd doctor --fix',
  OMNIROUTE_OFFLINE: 'Khởi động OmniRoute trên máy local (mặc định cổng 20128) rồi bấm Kiểm tra kết nối.',
  OMNIROUTE_INVALID_KEY: 'Bấm nút "Lấy API Key" để mở http://localhost:20128/dashboard/api-manager, sao chép OmniRoute API key (không phải OpenClaw Gateway token).',
  OMNIROUTE_AUTH_REQUIRED: 'Bấm "Lấy API Key" để lấy khóa từ OmniRoute API Manager và dán vào ô API Key.',
  AUTO_FREE_UNAVAILABLE: 'Mở OmniRoute dashboard, thêm provider/combo miễn phí có khai báo metadata giá 0, sau đó bấm Làm mới Models.',
  STRICT_FREE_BLOCKED: 'Chọn một model có nhãn Miễn phí (Free / Free Tier), hoặc xác nhận sử dụng model có phí nếu bạn muốn tiếp tục.',
  QUOTA_EXHAUSTED: 'Đợi quota miễn phí hồi phục hoặc chọn một model miễn phí khác trong mục OmniRoute Models.',
};

export function errorPresentation(error) {
  const code = error?.code || 'NETWORK_ERROR';
  return {
    message: messages[code] || error?.message || 'Không thể hoàn tất yêu cầu. Hãy kiểm tra trạng thái và thử lại.',
    guidance: guidances[code] || '',
    code,
  };
}

export function runtimeLabel(status) {
  return !status ? 'Đang kiểm tra' : !status.installed ? status.commandExists ? 'Chưa xác nhận' : 'Chưa cài đặt'
    : status.running === true ? 'Running' : status.running === false ? 'Stopped' : 'Chưa xác định';
}

export function statePresentation(state) {
  switch (state) {
    case 'online':
      return { label: 'Online', tone: 'online' };
    case 'offline':
      return { label: 'Offline', tone: 'offline' };
    case 'error':
      return { label: 'Error', tone: 'error' };
    case 'not_installed':
      return { label: 'Not Installed', tone: 'not-installed' };
    default:
      return { label: 'Unknown', tone: 'unknown' };
  }
}

export function resolveTheme(preference, prefersLight = false) {
  if (preference === 'light') return 'light';
  if (preference === 'dark') return 'dark';
  if (preference === 'system') return prefersLight ? 'light' : 'dark';
  return 'dark';
}

export function validateApiKeyFormat(rawValue) {
  if (typeof rawValue !== 'string') {
    return { valid: false, level: 'error', message: 'API Key phải là chuỗi ký tự.' };
  }
  const value = rawValue.trim();
  if (!value) {
    return { valid: false, level: 'muted', message: 'Chưa nhập OmniRoute API Key. Bấm "Lấy API Key" để mở API Manager.' };
  }
  if (/[\r\n\t\s]/.test(value)) {
    return { valid: false, level: 'error', message: 'API Key không được chứa khoảng trắng hoặc ký tự xuống dòng.' };
  }
  if (/^https?:\/\//i.test(value)) {
    return { valid: false, level: 'error', message: 'Đây là đường dẫn URL, không phải OmniRoute API Key.' };
  }
  if (/^Bearer\s+/i.test(rawValue.trim())) {
    return { valid: false, level: 'warn', message: 'Chỉ nhập chuỗi API Key, không cần tiền tố "Bearer ".' };
  }
  if (value.length < 8) {
    return { valid: false, level: 'warn', message: 'API Key có vẻ quá ngắn (< 8 ký tự). Hãy kiểm tra lại trên OmniRoute API Manager.' };
  }
  if (/gateway/i.test(value)) {
    return { valid: true, level: 'warn', message: 'Lưu ý: Đảm bảo đây là OmniRoute API Key, không phải OpenClaw Gateway token.' };
  }
  return { valid: true, level: 'good', message: 'Định dạng API Key hợp lệ. Sẵn sàng kiểm tra kết nối.' };
}

export function filterModels(models, { query = '', provider = 'all', freeOnly = false } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const p = String(provider || 'all');
  return (Array.isArray(models) ? models : []).filter(model => {
    if (freeOnly && !model.isFree) return false;
    if (p !== 'all' && model.provider !== p) return false;
    if (q) {
      const hay = `${model.id} ${model.provider || ''} ${model.owned_by || ''} ${model.tier || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function formatUptime(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return 'Chưa xác định';
  const s = Math.floor(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

export function formatNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Not Available';
  return value.toLocaleString('vi-VN');
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInlineMarkdown(escapedLine) {
  // Inline code first so markdown inside backticks is not formatted.
  const codeSpans = [];
  let text = escapedLine.replace(/`([^`\n]+)`/g, (_m, code) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code class="md-inline-code">${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  // Safe links: strictly http:// or https:// only.
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label, url) => {
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  // Bold and italic
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

  return text.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx) => codeSpans[Number(idx)] || '');
}

// Strict XSS-safe Markdown renderer: all raw HTML is escaped before formatting.
export function renderSafeMarkdown(input) {
  const source = String(input ?? '').replace(/\r\n/g, '\n');
  const blocks = [];
  const fenceRegex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match;

  while ((match = fenceRegex.exec(source)) !== null) {
    if (match.index > lastIndex) {
      blocks.push({ type: 'text', content: source.slice(lastIndex, match.index) });
    }
    blocks.push({ type: 'code', lang: match[1] || 'text', content: match[2] });
    lastIndex = fenceRegex.lastIndex;
  }
  if (lastIndex < source.length) {
    blocks.push({ type: 'text', content: source.slice(lastIndex) });
  }

  const htmlParts = [];
  for (const block of blocks) {
    if (block.type === 'code') {
      const lang = escapeHtml(block.lang);
      const code = escapeHtml(block.content.replace(/\n$/, ''));
      htmlParts.push(
        `<div class="md-code-block"><div class="md-code-header"><span>${lang}</span><button type="button" class="button ghost small md-copy-code">Sao chép</button></div><pre><code>${code}</code></pre></div>`,
      );
      continue;
    }

    const lines = block.content.split('\n');
    let inUl = false;
    let inOl = false;
    const closeLists = () => {
      if (inUl) { htmlParts.push('</ul>'); inUl = false; }
      if (inOl) { htmlParts.push('</ol>'); inOl = false; }
    };

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (!line.trim()) {
        closeLists();
        continue;
      }
      const hMatch = /^(#{1,4})\s+(.*)$/.exec(line);
      if (hMatch) {
        closeLists();
        const level = Math.min(4, hMatch[1].length) + 1;
        htmlParts.push(`<h${level} class="md-heading">${formatInlineMarkdown(escapeHtml(hMatch[2]))}</h${level}>`);
        continue;
      }
      const ulMatch = /^[-*]\s+(.*)$/.exec(line);
      if (ulMatch) {
        if (inOl) { htmlParts.push('</ol>'); inOl = false; }
        if (!inUl) { htmlParts.push('<ul class="md-list">'); inUl = true; }
        htmlParts.push(`<li>${formatInlineMarkdown(escapeHtml(ulMatch[1]))}</li>`);
        continue;
      }
      const olMatch = /^\d+\.\s+(.*)$/.exec(line);
      if (olMatch) {
        if (inUl) { htmlParts.push('</ul>'); inUl = false; }
        if (!inOl) { htmlParts.push('<ol class="md-list">'); inOl = true; }
        htmlParts.push(`<li>${formatInlineMarkdown(escapeHtml(olMatch[1]))}</li>`);
        continue;
      }
      const bqMatch = /^>\s?(.*)$/.exec(line);
      if (bqMatch) {
        closeLists();
        htmlParts.push(`<blockquote class="md-quote">${formatInlineMarkdown(escapeHtml(bqMatch[1]))}</blockquote>`);
        continue;
      }
      closeLists();
      htmlParts.push(`<p>${formatInlineMarkdown(escapeHtml(line))}</p>`);
    }
    closeLists();
  }

  return htmlParts.join('');
}
