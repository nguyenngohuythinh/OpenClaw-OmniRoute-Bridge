import axios from 'axios';
import { createHash } from 'node:crypto';
import { bridgeConfig } from '../config/bridge.config.js';
import { ApiError, required } from '../types/api.js';
import type { ComponentState } from '../types/openclaw.js';
import type {
  AutoRouteOption,
  Connection,
  EnrichedModel,
  Model,
  ModelCatalogResponse,
  ModelPricingInfo,
  ModelPricingTier,
  ProviderSummary,
} from '../types/omniroute.js';

export function normalizeBaseUrl(value: unknown): string {
  let url: URL;
  try {
    url = new URL(required(value, 'baseUrl'));
  } catch {
    throw new ApiError('INVALID_BASE_URL', 'Use an HTTP(S) OmniRoute origin or /v1 URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new ApiError('INVALID_BASE_URL', 'Base URL must use HTTP(S) without credentials, query or fragment.');
  }
  const pathname = url.pathname.replace(/\/+$/, '');
  url.pathname = pathname.endsWith('/v1') ? pathname : `${pathname}/v1`;
  return url.toString().replace(/\/$/, '');
}

export function connectionInput(body: any): Connection {
  return { baseUrl: normalizeBaseUrl(body?.baseUrl), apiKey: required(body?.apiKey, 'apiKey') };
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

function extractPricing(raw: any): ModelPricingInfo | null {
  const src = raw?.pricing && typeof raw.pricing === 'object' ? raw.pricing : null;
  if (!src) return null;
  const prompt = toFiniteNumber(src.prompt ?? src.input ?? src.prompt_per_token ?? src.input_per_1m);
  const completion = toFiniteNumber(src.completion ?? src.output ?? src.completion_per_token ?? src.output_per_1m);
  if (prompt === null && completion === null) return null;
  const currency = typeof src.currency === 'string' && src.currency.trim() ? src.currency.trim().slice(0, 12) : 'USD';
  return { prompt, completion, currency };
}

function deriveProvider(raw: any): string {
  if (typeof raw?.provider === 'string' && raw.provider.trim()) return raw.provider.trim();
  if (typeof raw?.owned_by === 'string' && raw.owned_by.trim() && raw.owned_by.trim().toLowerCase() !== 'system') {
    return raw.owned_by.trim();
  }
  const id = typeof raw?.id === 'string' ? raw.id : '';
  const slash = id.indexOf('/');
  if (slash > 0) return id.slice(0, slash);
  return typeof raw?.owned_by === 'string' && raw.owned_by.trim() ? raw.owned_by.trim() : 'unknown';
}

function classifySingleRaw(raw: any): Omit<EnrichedModel, 'comboMembers'> & { comboMembers?: string[] } {
  const id = String(raw.id);
  const owned_by = typeof raw.owned_by === 'string' ? raw.owned_by : undefined;
  const provider = deriveProvider(raw);
  const pricing = extractPricing(raw);
  const contextLength = toFiniteNumber(raw.context_length ?? raw.contextWindow ?? raw.max_context_tokens);
  const isCombo = raw.type === 'combo' || raw.combo === true || Array.isArray(raw.models);
  const comboMembers = Array.isArray(raw.models)
    ? raw.models.filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0)
    : undefined;

  const tierString = typeof raw.tier === 'string' ? raw.tier.trim().toLowerCase() : '';
  const hasExplicitFreeTier =
    tierString === 'free_tier' ||
    tierString === 'free-tier' ||
    tierString === 'freetier' ||
    raw.free_tier === true ||
    raw.freeTier === true;
  const hasExplicitFree = raw.free === true || raw.is_free === true || raw.isFree === true || tierString === 'free';
  const hasExplicitPaid =
    raw.free === false ||
    raw.is_free === false ||
    raw.isFree === false ||
    tierString === 'paid' ||
    tierString === 'pro' ||
    tierString === 'premium';

  // STRICT RULE: Never assume a model is free based on its name/ID alone.
  // Pricing must be verified from explicit upstream metadata.
  let tier: ModelPricingTier = 'unverified';
  let pricingVerified = false;
  let hasQuotaLimits = false;
  let reason = 'Nhà cung cấp không trả về metadata giá; không coi là miễn phí theo Strict Free Mode.';

  if (pricing && ((pricing.prompt !== null && pricing.prompt > 0) || (pricing.completion !== null && pricing.completion > 0))) {
    tier = 'paid';
    pricingVerified = true;
    reason = 'Metadata từ OmniRoute xác nhận model có tính phí.';
  } else if (hasExplicitPaid) {
    tier = 'paid';
    pricingVerified = true;
    reason = 'Metadata từ OmniRoute đánh dấu model trả phí.';
  } else if (hasExplicitFreeTier) {
    tier = 'free_tier';
    pricingVerified = true;
    hasQuotaLimits = true;
    reason = 'Metadata xác nhận free tier (có thể có giới hạn quota/rate-limit).';
  } else if (
    hasExplicitFree ||
    (pricing && pricing.prompt === 0 && (pricing.completion === 0 || pricing.completion === null))
  ) {
    tier = 'free';
    pricingVerified = true;
    hasQuotaLimits = Boolean(raw.quota || raw.rate_limit || raw.limits);
    reason = 'Metadata từ OmniRoute xác nhận giá 0 / miễn phí.';
  }

  return {
    id,
    ...(owned_by ? { owned_by } : {}),
    provider,
    tier,
    isFree: tier === 'free' || tier === 'free_tier',
    pricingVerified,
    hasQuotaLimits,
    pricing,
    isCombo,
    ...(comboMembers && comboMembers.length > 0 ? { comboMembers } : {}),
    contextLength,
    status: 'available',
    reason,
  };
}

export function buildModelCatalog(rawModels: any[]): ModelCatalogResponse {
  const initial = rawModels.map(classifySingleRaw);
  const byId = new Map<string, EnrichedModel>();
  for (const m of initial) byId.set(m.id, m);

  // Second pass: verify combos strictly by checking all member models.
  const models: EnrichedModel[] = initial.map(model => {
    if (!model.isCombo || !model.comboMembers || model.comboMembers.length === 0) return model;
    const memberEntries = model.comboMembers.map(memberId => byId.get(memberId));
    if (memberEntries.some(member => member?.tier === 'paid')) {
      return {
        ...model,
        tier: 'paid',
        isFree: false,
        pricingVerified: true,
        reason: 'Combo chứa ít nhất một model trả phí.',
      };
    }
    if (memberEntries.every(member => member && (member.tier === 'free' || member.tier === 'free_tier'))) {
      const anyFreeTier = memberEntries.some(member => member?.tier === 'free_tier');
      return {
        ...model,
        tier: anyFreeTier ? 'free_tier' : 'free',
        isFree: true,
        pricingVerified: true,
        hasQuotaLimits: anyFreeTier || model.hasQuotaLimits,
        reason: 'Combo đã xác minh chỉ chứa các model miễn phí.',
      };
    }
    if (model.pricingVerified && model.isFree) return model;
    return {
      ...model,
      tier: 'unverified',
      isFree: false,
      pricingVerified: false,
      reason: 'Combo chứa model chưa xác minh giá; không cho phép trong Strict Free Mode.',
    };
  });

  const modelMap = new Map(models.map(m => [m.id, m]));
  const freeModels = models.filter(m => m.tier === 'free' || m.tier === 'free_tier');

  // Resolve auto:free strictly without ever fabricating an invalid model ID or falling back to paid.
  const nativeAutoFree = modelMap.get('auto:free');
  const verifiedFreeCombo = freeModels.find(m => m.isCombo && m.id !== 'auto:free');
  const firstVerifiedFree = freeModels.find(m => !m.isCombo && m.id !== 'auto:free') ?? freeModels[0];

  let autoFree: AutoRouteOption;
  if (nativeAutoFree && nativeAutoFree.tier !== 'paid') {
    const safeNative = nativeAutoFree.isFree || nativeAutoFree.tier === 'unverified';
    if (nativeAutoFree.isFree) {
      autoFree = {
        id: 'auto:free',
        label: 'auto:free (Strict Free — Native)',
        description: 'Định tuyến tự động chỉ dùng model miễn phí qua native alias của OmniRoute.',
        available: true,
        resolvedModel: 'auto:free',
        source: 'native_alias',
        tier: nativeAutoFree.tier,
        strictFreeSafe: true,
        mappingNote: 'Ánh xạ trực tiếp tới native alias auto:free được OmniRoute xác minh miễn phí.',
      };
    } else if (safeNative && verifiedFreeCombo) {
      autoFree = {
        id: 'auto:free',
        label: 'auto:free (Strict Free — Combo)',
        description: 'Định tuyến tự động chỉ dùng combo model miễn phí đã xác minh.',
        available: true,
        resolvedModel: verifiedFreeCombo.id,
        source: 'verified_combo',
        tier: verifiedFreeCombo.tier,
        strictFreeSafe: true,
        mappingNote: `Ánh xạ auto:free → ${verifiedFreeCombo.id} (combo chỉ chứa model miễn phí đã xác minh).`,
      };
    } else if (safeNative && firstVerifiedFree) {
      autoFree = {
        id: 'auto:free',
        label: 'auto:free (Strict Free — Verified Model)',
        description: 'Chọn tự động model miễn phí đã được xác minh metadata từ OmniRoute.',
        available: true,
        resolvedModel: firstVerifiedFree.id,
        source: 'verified_free_model',
        tier: firstVerifiedFree.tier,
        strictFreeSafe: true,
        mappingNote: `Ánh xạ auto:free → ${firstVerifiedFree.id} (model miễn phí đã xác minh).`,
      };
    } else {
      autoFree = {
        id: 'auto:free',
        label: 'auto:free (Chưa xác minh được route miễn phí)',
        description: 'OmniRoute có alias auto:free nhưng chưa có metadata xác minh miễn phí.',
        available: false,
        resolvedModel: null,
        source: 'unavailable',
        tier: 'unverified',
        strictFreeSafe: false,
        mappingNote: 'Cần xác minh metadata miễn phí hoặc tạo combo chỉ gồm model miễn phí trong OmniRoute.',
      };
    }
  } else if (verifiedFreeCombo) {
    autoFree = {
      id: 'auto:free',
      label: 'auto:free (Strict Free — Combo)',
      description: 'Định tuyến tự động chỉ dùng combo miễn phí đã xác minh trên OmniRoute.',
      available: true,
      resolvedModel: verifiedFreeCombo.id,
      source: 'verified_combo',
      tier: verifiedFreeCombo.tier,
      strictFreeSafe: true,
      mappingNote: `Ánh xạ auto:free → ${verifiedFreeCombo.id} (combo chỉ gồm model miễn phí).`,
    };
  } else if (firstVerifiedFree) {
    autoFree = {
      id: 'auto:free',
      label: 'auto:free (Strict Free — Verified Model)',
      description: 'Tự động chọn model miễn phí đã được xác minh từ danh mục OmniRoute.',
      available: true,
      resolvedModel: firstVerifiedFree.id,
      source: 'verified_free_model',
      tier: firstVerifiedFree.tier,
      strictFreeSafe: true,
      mappingNote: `Ánh xạ auto:free → ${firstVerifiedFree.id} (không fallback sang model trả phí).`,
    };
  } else {
    autoFree = {
      id: 'auto:free',
      label: 'auto:free (Chưa khả dụng)',
      description: 'Chỉ tự động dùng model miễn phí — hiện chưa có model/combo nào được xác minh miễn phí trong catalog.',
      available: false,
      resolvedModel: null,
      source: 'unavailable',
      tier: 'unverified',
      strictFreeSafe: false,
      mappingNote: 'OmniRoute hiện chưa trả về model hoặc combo có metadata miễn phí đã xác minh. Hãy cấu hình free provider/combo trong OmniRoute hoặc tắt Strict Free Mode có kiểm soát.',
    };
  }

  const autoRoutes: AutoRouteOption[] = [autoFree];

  const nativeAuto = modelMap.get('auto');
  if (nativeAuto) {
    autoRoutes.push({
      id: 'auto',
      label: 'auto (Định tuyến tự động OmniRoute)',
      description: nativeAuto.isFree
        ? 'Route auto được OmniRoute xác minh miễn phí.'
        : 'Route auto tiêu chuẩn của OmniRoute — có thể định tuyến sang model trả phí nếu không giới hạn.',
      available: true,
      resolvedModel: nativeAuto.id,
      source: 'native_alias',
      tier: nativeAuto.tier,
      strictFreeSafe: nativeAuto.isFree,
      mappingNote: nativeAuto.isFree
        ? 'Ánh xạ trực tiếp tới route auto (đã xác minh miễn phí).'
        : 'Route auto có thể chọn model trả phí. Strict Free Mode yêu cầu xác nhận trước khi dùng.',
    });
  }

  const bestCoding = modelMap.get('auto:best-coding') ?? modelMap.get('auto/coding:free');
  if (bestCoding) {
    autoRoutes.push({
      id: 'auto:best-coding',
      label: `auto:best-coding (${bestCoding.id})`,
      description: 'Định tuyến tối ưu cho lập trình dựa trên route/combo tương thích thực tế trên OmniRoute.',
      available: true,
      resolvedModel: bestCoding.id,
      source: bestCoding.isCombo ? 'verified_combo' : 'native_alias',
      tier: bestCoding.tier,
      strictFreeSafe: bestCoding.isFree,
      mappingNote: `Ánh xạ auto:best-coding → ${bestCoding.id}.`,
    });
  }

  const providerMap = new Map<string, ProviderSummary>();
  for (const model of models) {
    let summary = providerMap.get(model.provider);
    if (!summary) {
      summary = {
        name: model.provider,
        modelCount: 0,
        freeCount: 0,
        freeTierCount: 0,
        paidCount: 0,
        unverifiedCount: 0,
        status: 'online',
      };
      providerMap.set(model.provider, summary);
    }
    summary.modelCount++;
    if (model.tier === 'free') summary.freeCount++;
    else if (model.tier === 'free_tier') summary.freeTierCount++;
    else if (model.tier === 'paid') summary.paidCount++;
    else summary.unverifiedCount++;
  }

  const providers = [...providerMap.values()].sort((a, b) => a.name.localeCompare(b.name));

  return {
    models,
    freeModels,
    autoRoutes,
    providers,
    fetchedAt: new Date().toISOString(),
    strictFreeReady: autoFree.available && autoFree.strictFreeSafe,
    strictFreeReason: autoFree.mappingNote,
  };
}

export class OmniRouteService {
  private cache = new Map<string, { expires: number; models: Model[]; raw: any[] }>();

  private cacheKey(connection: Connection): string {
    return createHash('sha256').update(connection.baseUrl).update('\0').update(connection.apiKey).digest('hex');
  }

  private async fetchRawModels(connection: Connection, fresh = false): Promise<{ models: Model[]; raw: any[] }> {
    const key = this.cacheKey(connection);
    const cached = this.cache.get(key);
    if (!fresh && cached && cached.expires > Date.now()) {
      return { models: cached.models, raw: cached.raw };
    }
    const data = await this.request(connection, '/models');
    if (!Array.isArray(data?.data) || !data.data.every((m: any) => typeof m?.id === 'string')) {
      throw new ApiError('OMNIROUTE_INVALID_RESPONSE', 'OmniRoute models response is not an OpenAI model catalog.', 502);
    }
    // Project minimal catalog fields for legacy API compatibility; never forward arbitrary secrets.
    const models: Model[] = data.data.map((m: any) => ({
      id: m.id,
      ...(typeof m.owned_by === 'string' ? { owned_by: m.owned_by } : {}),
    }));
    // Keep only allowlisted safe fields for V3 catalog classification.
    const raw = data.data.map((m: any) => ({
      id: m.id,
      owned_by: typeof m.owned_by === 'string' ? m.owned_by : undefined,
      provider: typeof m.provider === 'string' ? m.provider : undefined,
      pricing: m.pricing && typeof m.pricing === 'object' ? {
        prompt: m.pricing.prompt,
        completion: m.pricing.completion,
        input: m.pricing.input,
        output: m.pricing.output,
        prompt_per_token: m.pricing.prompt_per_token,
        completion_per_token: m.pricing.completion_per_token,
        input_per_1m: m.pricing.input_per_1m,
        output_per_1m: m.pricing.output_per_1m,
        currency: typeof m.pricing.currency === 'string' ? m.pricing.currency : undefined,
      } : undefined,
      free: typeof m.free === 'boolean' ? m.free : undefined,
      is_free: typeof m.is_free === 'boolean' ? m.is_free : undefined,
      isFree: typeof m.isFree === 'boolean' ? m.isFree : undefined,
      free_tier: typeof m.free_tier === 'boolean' ? m.free_tier : undefined,
      freeTier: typeof m.freeTier === 'boolean' ? m.freeTier : undefined,
      tier: typeof m.tier === 'string' ? m.tier : undefined,
      type: typeof m.type === 'string' ? m.type : undefined,
      combo: typeof m.combo === 'boolean' ? m.combo : undefined,
      models: Array.isArray(m.models) ? m.models.filter((item: unknown) => typeof item === 'string') : undefined,
      context_length: m.context_length ?? m.contextWindow ?? m.max_context_tokens,
      quota: Boolean(m.quota),
      rate_limit: Boolean(m.rate_limit),
      limits: Boolean(m.limits),
    }));

    if (this.cache.size >= 16) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, { expires: Date.now() + bridgeConfig.modelCacheMs, models, raw });
    return { models, raw };
  }

  async getModels(connection: Connection, fresh = false): Promise<Model[]> {
    const { models } = await this.fetchRawModels(connection, fresh);
    return models;
  }

  async getCatalog(connection: Connection, fresh = false): Promise<ModelCatalogResponse> {
    const { raw } = await this.fetchRawModels(connection, fresh);
    return buildModelCatalog(raw);
  }

  async resolveModel(
    connection: Connection,
    requestedModel: string,
    options: { strictFree: boolean; allowPaidConfirmed?: boolean; fresh?: boolean },
  ): Promise<{
    requestedModel: string;
    resolvedModel: string;
    tier: ModelPricingTier;
    provider: string;
    mappingNote: string | null;
    inCatalog: boolean;
  }> {
    const catalog = await this.getCatalog(connection, options.fresh === true);
    const byId = new Map(catalog.models.map(m => [m.id, m]));

    if (requestedModel === 'auto:free' || requestedModel === 'auto:best-coding') {
      const route = catalog.autoRoutes.find(r => r.id === requestedModel);
      if (!route || !route.available || !route.resolvedModel) {
        throw new ApiError(
          'AUTO_FREE_UNAVAILABLE',
          requestedModel === 'auto:free'
            ? 'Chế độ auto:free chưa khả dụng vì chưa có model hoặc combo miễn phí nào được xác minh trong OmniRoute.'
            : `Route ${requestedModel} không được hỗ trợ trên phiên bản OmniRoute hiện tại.`,
          422,
        );
      }
      if (options.strictFree && !route.strictFreeSafe && !options.allowPaidConfirmed) {
        throw new ApiError(
          'STRICT_FREE_BLOCKED',
          `Strict Free Mode đã chặn route ${requestedModel} vì chưa xác minh miễn phí. Hãy xác nhận nếu bạn chấp nhận khả năng phát sinh chi phí.`,
          403,
        );
      }
      const target = byId.get(route.resolvedModel);
      return {
        requestedModel,
        resolvedModel: route.resolvedModel,
        tier: route.tier,
        provider: target?.provider ?? 'omniroute',
        mappingNote: route.mappingNote,
        inCatalog: true,
      };
    }

    const found = byId.get(requestedModel);
    const tier: ModelPricingTier = found ? found.tier : 'unverified';
    const provider = found ? found.provider : deriveProvider({ id: requestedModel });
    if (options.strictFree && !options.allowPaidConfirmed && tier !== 'free' && tier !== 'free_tier') {
      const reason =
        tier === 'paid'
          ? `Model "${requestedModel}" là model trả phí. Strict Free Mode không cho phép tự động gọi hoặc chuyển sang model trả phí.`
          : `Model "${requestedModel}" chưa có metadata xác minh miễn phí. Strict Free Mode không coi giá chưa xác định là miễn phí.`;
      throw new ApiError('STRICT_FREE_BLOCKED', reason, 403);
    }

    return {
      requestedModel,
      resolvedModel: requestedModel,
      tier,
      provider,
      mappingNote: null,
      inCatalog: Boolean(found),
    };
  }

  async health(connection: Connection) {
    const apiManagerUrl = bridgeConfig.omniApiManagerUrl;
    try {
      const models = await this.getModels(connection);
      return {
        reachable: true,
        modelsAvailable: true,
        modelCount: models.length,
        baseUrl: connection.baseUrl,
        apiManagerUrl,
        apiKeyStatus: 'not_verified' as const,
        state: 'online' as ComponentState,
        code: 'OMNIROUTE_CONNECTED',
      };
    } catch (error) {
      const e = error as ApiError;
      const reachable = e.code !== 'OMNIROUTE_OFFLINE' && e.code !== 'OMNIROUTE_TIMEOUT';
      if (e.code === 'OMNIROUTE_INVALID_KEY' && !connection.apiKey) {
        return {
          reachable: true,
          modelsAvailable: false,
          baseUrl: connection.baseUrl,
          apiManagerUrl,
          apiKeyStatus: 'missing' as const,
          state: 'online' as ComponentState,
          code: 'OMNIROUTE_AUTH_REQUIRED',
        };
      }
      const state: ComponentState = !reachable ? 'offline' : e.code === 'OMNIROUTE_INVALID_KEY' ? 'error' : 'error';
      return {
        reachable,
        modelsAvailable: false,
        baseUrl: connection.baseUrl,
        apiManagerUrl,
        apiKeyStatus: e.code === 'OMNIROUTE_INVALID_KEY' ? ('invalid' as const) : ('not_verified' as const),
        state,
        code: e.code,
      };
    }
  }

  async testChat(connection: Connection, model: string, prompt: string): Promise<string> {
    const result = await this.request(connection, '/chat/completions', {
      model,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 50,
    });
    const content = result?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new ApiError('OMNIROUTE_INVALID_RESPONSE', 'No text was returned by the model test.', 502);
    }
    return redactKey(content, connection.apiKey);
  }

  async chatCompletionStream(
    connection: Connection,
    model: string,
    messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal,
  ): Promise<{
    content: string;
    usage: { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null };
  }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('TIMEOUT')), bridgeConfig.chatTimeout);
    const onExternalAbort = () => controller.abort(new Error('ABORTED'));
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const response = await fetch(`${connection.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(connection.apiKey ? { Authorization: `Bearer ${connection.apiKey}` } : {}),
        },
        body: JSON.stringify({ model, messages, stream: true }),
        redirect: 'error',
        signal: controller.signal,
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new ApiError('OMNIROUTE_INVALID_KEY', 'OmniRoute rejected the API key.', 401);
        }
        if (response.status === 404) {
          throw new ApiError('OMNIROUTE_NOT_FOUND', 'OmniRoute endpoint or model was not found.', 404);
        }
        if (response.status === 429) {
          throw new ApiError('QUOTA_EXHAUSTED', 'Model miễn phí hoặc provider đã hết quota / vượt rate limit. Hãy chờ hoặc chọn route miễn phí khác.', 429);
        }
        throw new ApiError('OMNIROUTE_REQUEST_FAILED', `OmniRoute returned HTTP ${response.status}.`, 502);
      }

      const contentType = response.headers.get('content-type') || '';
      let content = '';
      const usage: { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null } = {
        promptTokens: null,
        completionTokens: null,
        totalTokens: null,
      };

      if (!contentType.includes('text/event-stream') || !response.body) {
        const json: any = await response.json();
        const text = json?.choices?.[0]?.message?.content;
        if (typeof text !== 'string') {
          throw new ApiError('OMNIROUTE_INVALID_RESPONSE', 'OmniRoute did not return assistant text.', 502);
        }
        content = redactKey(text, connection.apiKey);
        if (content) onDelta(content);
        if (json?.usage && typeof json.usage === 'object') {
          usage.promptTokens = toFiniteNumber(json.usage.prompt_tokens);
          usage.completionTokens = toFiniteNumber(json.usage.completion_tokens);
          usage.totalTokens = toFiniteNumber(json.usage.total_tokens);
        }
        return { content, usage };
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newlineIdx = buffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          newlineIdx = buffer.indexOf('\n');

          if (!line || !line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload);
            const delta = parsed?.choices?.[0]?.delta?.content ?? parsed?.choices?.[0]?.message?.content;
            if (typeof delta === 'string' && delta.length > 0) {
              const safeDelta = redactKey(delta, connection.apiKey);
              content += safeDelta;
              onDelta(safeDelta);
            }
            if (parsed?.usage && typeof parsed.usage === 'object') {
              usage.promptTokens = toFiniteNumber(parsed.usage.prompt_tokens);
              usage.completionTokens = toFiniteNumber(parsed.usage.completion_tokens);
              usage.totalTokens = toFiniteNumber(parsed.usage.total_tokens);
            }
          } catch {
            // Skip malformed partial SSE lines safely.
          }
        }
      }

      return { content, usage };
    } catch (error: any) {
      if (error instanceof ApiError) throw error;
      if (signal?.aborted || error?.message === 'ABORTED') {
        throw new ApiError('CHAT_ABORTED', 'Đã dừng tạo phản hồi theo yêu cầu.', 499);
      }
      if (controller.signal.aborted || error?.name === 'AbortError') {
        throw new ApiError('OMNIROUTE_TIMEOUT', 'Yêu cầu trò chuyện tới OmniRoute đã hết thời gian chờ.', 504);
      }
      throw new ApiError('OMNIROUTE_OFFLINE', 'Không thể kết nối OmniRoute cho yêu cầu trò chuyện.', 503);
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  private async request(connection: Connection, endpoint: string, body?: unknown): Promise<any> {
    try {
      const response = await axios.request({
        url: connection.baseUrl + endpoint,
        method: body ? 'POST' : 'GET',
        ...(body ? { data: body } : {}),
        headers: connection.apiKey ? { Authorization: `Bearer ${connection.apiKey}` } : {},
        timeout: bridgeConfig.requestTimeout,
        maxRedirects: 0,
        maxContentLength: 2000000,
        proxy: false,
      });
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        if ([401, 403].includes(error.response?.status || 0)) throw new ApiError('OMNIROUTE_INVALID_KEY', 'OmniRoute rejected the API key.', 401);
        if (error.response?.status === 404) throw new ApiError('OMNIROUTE_NOT_FOUND', 'OmniRoute endpoint or model was not found. Check base URL and model.', 404);
        if (error.response?.status === 429) throw new ApiError('QUOTA_EXHAUSTED', 'Quota miễn phí hoặc giới hạn tốc độ đã đạt ngưỡng.', 429);
        if (error.code === 'ECONNABORTED') throw new ApiError('OMNIROUTE_TIMEOUT', 'OmniRoute request timed out.', 504);
        if (!error.response) throw new ApiError('OMNIROUTE_OFFLINE', 'OmniRoute is offline or cannot be reached.', 503);
      }
      throw new ApiError('OMNIROUTE_REQUEST_FAILED', 'OmniRoute rejected the request. Check provider availability and limits.', 502);
    }
  }
}

function redactKey(text: string, apiKey: string): string {
  if (!apiKey) return text;
  return text.split(apiKey).join('[REDACTED]');
}
