import { randomUUID } from 'node:crypto';
import type { UsageRecord } from '../types/v3.js';
import type { ModelPricingTier } from '../types/omniroute.js';
import { LocalJsonStore } from './storage.service.js';
import { ProcessService } from './process.service.js';

const USAGE_FILE = 'usage.json';
const MAX_RECORDS = 500;

export class UsageService {
  private records: UsageRecord[] | null = null;

  constructor(private store: LocalJsonStore, private cli: ProcessService) {}

  private async load(): Promise<UsageRecord[]> {
    if (!this.records) {
      const saved = await this.store.read<UsageRecord[]>(USAGE_FILE, []);
      this.records = Array.isArray(saved) ? saved.slice(-MAX_RECORDS) : [];
    }
    return this.records;
  }

  async record(entry: Omit<UsageRecord, 'id' | 'timestamp'>): Promise<UsageRecord> {
    const list = await this.load();
    const item: UsageRecord = {
      ...entry,
      id: randomUUID(),
      timestamp: new Date().toISOString(),
    };
    list.push(item);
    this.records = list.slice(-MAX_RECORDS);
    await this.store.write(USAGE_FILE, this.records);
    return item;
  }

  async clear(): Promise<void> {
    this.records = [];
    await this.store.write(USAGE_FILE, []);
  }

  private async readOpenClawUsageCost(): Promise<{
    available: boolean;
    data: Record<string, unknown> | null;
    reason: string | null;
  }> {
    try {
      const output = await this.cli.run(['gateway', 'usage-cost', '--json'], {}, 6000);
      const parsed = JSON.parse(output);
      if (parsed && typeof parsed === 'object' && parsed.ok !== false) {
        return { available: true, data: parsed, reason: null };
      }
      return {
        available: false,
        data: null,
        reason: 'OpenClaw Gateway chưa chạy hoặc chưa cấu hình xác thực để đọc usage-cost.',
      };
    } catch {
      return {
        available: false,
        data: null,
        reason: 'Không đọc được thống kê từ OpenClaw Gateway (Gateway có thể đang dừng).',
      };
    }
  }

  async summary() {
    const records = await this.load();
    let successRequests = 0;
    let failedRequests = 0;
    let inputTokensSum = 0;
    let outputTokensSum = 0;
    let totalTokensSum = 0;
    let hasInputTokens = false;
    let hasOutputTokens = false;
    let hasTotalTokens = false;
    let estimatedCostSum = 0;
    let hasCost = false;

    const byModelMap = new Map<
      string,
      {
        model: string;
        provider: string;
        tier: ModelPricingTier;
        requests: number;
        success: number;
        failed: number;
        inputTokens: number | null;
        outputTokens: number | null;
        totalTokens: number | null;
        estimatedCostUsd: number | null;
      }
    >();

    for (const r of records) {
      if (r.success) successRequests++;
      else failedRequests++;

      if (typeof r.inputTokens === 'number') {
        inputTokensSum += r.inputTokens;
        hasInputTokens = true;
      }
      if (typeof r.outputTokens === 'number') {
        outputTokensSum += r.outputTokens;
        hasOutputTokens = true;
      }
      if (typeof r.totalTokens === 'number') {
        totalTokensSum += r.totalTokens;
        hasTotalTokens = true;
      }
      if (typeof r.estimatedCostUsd === 'number') {
        estimatedCostSum += r.estimatedCostUsd;
        hasCost = true;
      }

      const key = `${r.provider}::${r.model}`;
      let row = byModelMap.get(key);
      if (!row) {
        row = {
          model: r.model,
          provider: r.provider,
          tier: r.tier,
          requests: 0,
          success: 0,
          failed: 0,
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          estimatedCostUsd: null,
        };
        byModelMap.set(key, row);
      }
      row.requests++;
      if (r.success) row.success++;
      else row.failed++;
      if (typeof r.inputTokens === 'number') row.inputTokens = (row.inputTokens ?? 0) + r.inputTokens;
      if (typeof r.outputTokens === 'number') row.outputTokens = (row.outputTokens ?? 0) + r.outputTokens;
      if (typeof r.totalTokens === 'number') row.totalTokens = (row.totalTokens ?? 0) + r.totalTokens;
      if (typeof r.estimatedCostUsd === 'number') row.estimatedCostUsd = (row.estimatedCostUsd ?? 0) + r.estimatedCostUsd;
    }

    const openclawGatewayUsage = await this.readOpenClawUsageCost();

    return {
      source: 'bridge_local_telemetry',
      totalRequests: records.length,
      successRequests,
      failedRequests,
      inputTokens: hasInputTokens ? inputTokensSum : null,
      outputTokens: hasOutputTokens ? outputTokensSum : null,
      totalTokens: hasTotalTokens ? totalTokensSum : null,
      estimatedCostUsd: hasCost ? Number(estimatedCostSum.toFixed(6)) : null,
      freeQuotaRemaining: null as number | null,
      freeQuotaNote: 'Not Available — OmniRoute API hiện không cung cấp chỉ số free quota remaining công khai.',
      byModel: [...byModelMap.values()].sort((a, b) => b.requests - a.requests),
      recent: records.slice(-30).reverse(),
      openclawGatewayUsage,
      updatedAt: new Date().toISOString(),
    };
  }
}
