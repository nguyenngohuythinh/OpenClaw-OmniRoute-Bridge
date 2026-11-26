import { randomUUID } from 'node:crypto';
import { ApiError, required } from '../types/api.js';
import type { AgentTaskRecord, OpenClawAgentInfo, OpenClawCronInfo } from '../types/v3.js';
import { LocalJsonStore } from './storage.service.js';
import { ProcessService } from './process.service.js';
import { LogService, redact } from './log.service.js';

const TASKS_FILE = 'agent-tasks.json';
const MAX_TASKS = 100;
const TASK_TIMEOUT_MS = 120000;

export interface RiskCheckResult {
  requiresConfirmation: boolean;
  riskFlags: string[];
}

const RISK_PATTERNS: Array<{ code: string; label: string; regex: RegExp }> = [
  {
    code: 'DELETE_FILE',
    label: 'Xóa file hoặc thư mục',
    regex: /\b(rm\s+-rf|rm\s+|del\s+|erase\s+|rmdir|remove-item|unlink|delete\s+file|xóa\s+file|xóa\s+thư\s+mục|xóa\s+dữ\s+liệu)\b/i,
  },
  {
    code: 'OVERWRITE_DATA',
    label: 'Ghi đè hoặc xóa sạch dữ liệu',
    regex: /\b(overwrite|truncate|drop\s+table|format\s+[a-z]:|reset\s+--hard|ghi\s+đè|làm\s+sạch\s+dữ\s+liệu)\b/i,
  },
  {
    code: 'SYSTEM_COMMAND',
    label: 'Chạy lệnh hệ thống nhạy cảm',
    regex: /\b(shutdown|reboot|regedit|reg\s+delete|sc\s+delete|taskkill|netsh|bcdedit|powershell\s+-enc|sudo\s+|chmod\s+777|set-executionpolicy)\b/i,
  },
  {
    code: 'EXTERNAL_SEND',
    label: 'Gửi dữ liệu ra ngoài mạng',
    regex: /\b(curl\s+.*-X\s*POST|upload\s+to|webhook|send\s+email|exfiltrate|gửi\s+dữ\s+liệu\s+ra\s+ngoài|đẩy\s+lên\s+server)\b/i,
  },
  {
    code: 'SYSTEM_CONFIG',
    label: 'Thay đổi cấu hình hệ thống / OpenClaw',
    regex: /\b(openclaw\.json|gateway\s+install|gateway\s+uninstall|config\s+set|environment\s+variable|thay\s+đổi\s+cấu\s+hình\s+hệ\s+thống)\b/i,
  },
];

export function detectTaskRisks(prompt: string, isPaidModel = false): RiskCheckResult {
  const flags: string[] = [];
  for (const rule of RISK_PATTERNS) {
    if (rule.regex.test(prompt)) flags.push(`${rule.code}: ${rule.label}`);
  }
  if (isPaidModel) {
    flags.push('PAID_SERVICE: Sử dụng model có khả năng phát sinh chi phí');
  }
  return {
    requiresConfirmation: flags.length > 0,
    riskFlags: flags,
  };
}

export class AgentService {
  private tasks: AgentTaskRecord[] | null = null;
  private runningControllers = new Map<string, AbortController>();

  constructor(
    private cli: ProcessService,
    private store: LocalJsonStore,
    private logs: LogService,
  ) {}

  private async loadTasks(): Promise<AgentTaskRecord[]> {
    if (!this.tasks) {
      const saved = await this.store.read<AgentTaskRecord[]>(TASKS_FILE, []);
      // Mark any leftover 'running' tasks from a prior Bridge crash as 'stopped'.
      this.tasks = Array.isArray(saved)
        ? saved.slice(-MAX_TASKS).map(t => (t.status === 'running' ? { ...t, status: 'stopped', errorCode: 'BRIDGE_RESTARTED', errorMessage: 'Bridge đã khởi động lại khi tác vụ chưa kết thúc.' } : t))
        : [];
    }
    return this.tasks;
  }

  private async saveTasks(): Promise<void> {
    if (!this.tasks) return;
    this.tasks = this.tasks.slice(-MAX_TASKS);
    await this.store.write(TASKS_FILE, this.tasks);
  }

  async overview() {
    const [agentsResult, cronsResult, tasks] = await Promise.all([
      this.listAgents(),
      this.listAutomations(),
      this.loadTasks(),
    ]);

    const summary = {
      totalAgents: agentsResult.agents.length,
      runningTasks: tasks.filter(t => t.status === 'running').length,
      completedTasks: tasks.filter(t => t.status === 'completed').length,
      failedTasks: tasks.filter(t => t.status === 'failed').length,
      stoppedTasks: tasks.filter(t => t.status === 'stopped').length,
    };

    return {
      agents: agentsResult.agents,
      agentsAvailable: agentsResult.available,
      agentsError: agentsResult.error,
      automations: cronsResult.automations,
      automationsAvailable: cronsResult.available,
      automationsError: cronsResult.error,
      tasks: [...tasks].reverse(),
      summary,
      capabilities: {
        canListAgents: true,
        canRunTask: true,
        canStopTask: true,
        requiresGatewayOrLocal: true,
      },
      checkedAt: new Date().toISOString(),
    };
  }

  async listAgents(): Promise<{ available: boolean; agents: OpenClawAgentInfo[]; error: string | null }> {
    try {
      const raw = await this.cli.run(['agents', 'list', '--json'], {}, 20000);
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return { available: false, agents: [], error: 'OpenClaw trả về danh sách agent không đúng định dạng.' };
      }
      const agents: OpenClawAgentInfo[] = parsed
        .filter((item: any) => item && typeof item.id === 'string')
        .map((item: any) => ({
          id: item.id,
          workspace: typeof item.workspace === 'string' ? item.workspace : null,
          model: typeof item.model === 'string' ? item.model : null,
          bindings: typeof item.bindings === 'number' ? item.bindings : 0,
          isDefault: item.isDefault === true,
          status: 'available',
        }));
      return { available: true, agents, error: null };
    } catch (error) {
      const e = error as ApiError;
      return {
        available: false,
        agents: [],
        error: e.code === 'OPENCLAW_NOT_INSTALLED'
          ? 'Chưa tìm thấy OpenClaw CLI trên hệ thống.'
          : 'Không thể đọc danh sách agent từ OpenClaw CLI.',
      };
    }
  }

  async listAutomations(): Promise<{ available: boolean; automations: OpenClawCronInfo[]; error: string | null }> {
    try {
      const raw = await this.cli.run(['cron', 'list', '--json'], {}, 8000);
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.ok === false) {
        return {
          available: false,
          automations: [],
          error: 'OpenClaw Gateway chưa chạy hoặc chưa cấu hình xác thực cho cron/automations.',
        };
      }
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.jobs) ? parsed.jobs : [];
      const automations: OpenClawCronInfo[] = list
        .filter((item: any) => item && typeof item.id === 'string')
        .map((item: any) => ({
          id: item.id,
          name: typeof item.name === 'string' ? item.name : item.id,
          schedule: typeof item.schedule === 'string' ? item.schedule : null,
          enabled: typeof item.enabled === 'boolean' ? item.enabled : null,
          lastStatus: typeof item.lastStatus === 'string' ? item.lastStatus : null,
        }));
      return { available: true, automations, error: null };
    } catch {
      return {
        available: false,
        automations: [],
        error: 'Automations chưa khả dụng khi OpenClaw Gateway chưa kết nối.',
      };
    }
  }

  async runTask(input: {
    agentId?: unknown;
    prompt?: unknown;
    model?: unknown;
    local?: boolean;
    confirmed?: boolean;
    requireConfirmationSetting?: boolean;
    isPaidModel?: boolean;
  }): Promise<AgentTaskRecord> {
    const prompt = required(input.prompt, 'prompt', true);
    const agentId = typeof input.agentId === 'string' && input.agentId.trim() ? input.agentId.trim() : 'main';
    if (!/^[a-zA-Z0-9._-]{1,64}$/.test(agentId)) {
      throw new ApiError('INVALID_INPUT', 'agentId chỉ được chứa chữ cái, số và ký tự . _ -', 400);
    }
    const model = typeof input.model === 'string' && input.model.trim() ? input.model.trim() : null;
    if (model && /[\r\n\0]/.test(model)) {
      throw new ApiError('INVALID_INPUT', 'model chứa ký tự không hợp lệ.', 400);
    }

    const risk = detectTaskRisks(prompt, input.isPaidModel === true);
    if (risk.requiresConfirmation && input.requireConfirmationSetting !== false && input.confirmed !== true) {
      throw new ApiError(
        'PERMISSION_CONFIRMATION_REQUIRED',
        `Tác vụ có hành động cần xác nhận trước khi chạy: ${risk.riskFlags.join('; ')}`,
        409,
      );
    }

    const tasks = await this.loadTasks();
    const now = new Date().toISOString();
    const record: AgentTaskRecord = {
      id: randomUUID(),
      agentId,
      prompt: redact(prompt, {}),
      model,
      status: 'running',
      requiresConfirmation: risk.requiresConfirmation,
      riskFlags: risk.riskFlags,
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      output: '',
      logs: [`${now} Khởi chạy tác vụ OpenClaw agent "${agentId}"`],
      errorCode: null,
      errorMessage: null,
    };
    tasks.push(record);
    await this.saveTasks();

    const controller = new AbortController();
    this.runningControllers.set(record.id, controller);
    this.logs.add(`Agent task ${record.id.slice(0, 8)} started on agent=${agentId}`);

    const args = ['agent', '--agent', agentId, '--message', prompt, '--json'];
    if (model) args.push('--model', model);
    if (input.local === true) args.push('--local');

    try {
      const stdout = await this.cli.run(args, {}, TASK_TIMEOUT_MS, controller.signal);
      const safeOut = redact(stdout, { environment: process.env });
      let text = safeOut;
      try {
        const parsed = JSON.parse(safeOut);
        if (typeof parsed?.reply === 'string') text = parsed.reply;
        else if (typeof parsed?.text === 'string') text = parsed.text;
        else if (typeof parsed?.output === 'string') text = parsed.output;
        else if (typeof parsed?.result?.text === 'string') text = parsed.result.text;
        else text = JSON.stringify(parsed, null, 2);
      } catch {
        // Non-JSON text output from CLI is preserved after redaction.
      }
      record.status = 'completed';
      record.output = text;
      record.finishedAt = new Date().toISOString();
      record.logs.push(`${record.finishedAt} Hoàn thành tác vụ.`);
      this.logs.add(`Agent task ${record.id.slice(0, 8)} completed`);
    } catch (error) {
      const e = error instanceof ApiError ? error : new ApiError('OPENCLAW_COMMAND_FAILED', 'Tác vụ OpenClaw agent thất bại.', 502);
      const wasStopped = controller.signal.aborted;
      record.status = wasStopped ? 'stopped' : 'failed';
      record.errorCode = wasStopped ? 'TASK_STOPPED' : e.code;
      record.errorMessage = wasStopped
        ? 'Tác vụ đã được dừng theo yêu cầu.'
        : e.message;
      record.finishedAt = new Date().toISOString();
      record.logs.push(`${record.finishedAt} ${wasStopped ? 'Đã dừng tác vụ.' : `Thất bại (${record.errorCode}).`}`);
      this.logs.add(`Agent task ${record.id.slice(0, 8)} ${record.status} (${record.errorCode})`);
    } finally {
      this.runningControllers.delete(record.id);
      await this.saveTasks();
    }
    return record;
  }

  async stopTask(taskId: string): Promise<{ stopped: boolean; task: AgentTaskRecord | null }> {
    const tasks = await this.loadTasks();
    const task = tasks.find(t => t.id === taskId) ?? null;
    if (!task) throw new ApiError('TASK_NOT_FOUND', 'Không tìm thấy tác vụ.', 404);
    const controller = this.runningControllers.get(taskId);
    if (!controller) return { stopped: false, task };
    controller.abort();
    return { stopped: true, task };
  }

  async clearTasks(): Promise<void> {
    for (const controller of this.runningControllers.values()) controller.abort();
    this.runningControllers.clear();
    this.tasks = [];
    await this.saveTasks();
  }
}
