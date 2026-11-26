import { Router } from 'express';
import type { OmniRouteService } from '../services/omniroute.service.js';
import { connectionInput } from '../services/omniroute.service.js';
import type { HealthService } from '../services/health.service.js';
import type { UsageService } from '../services/usage.service.js';
import { ApiError, required } from '../types/api.js';

export function omniRouteRoutes(omni: OmniRouteService, health: HealthService, usage?: UsageService) {
  const router = Router();

  router.post('/check', async (req, res) => {
    const connection = connectionInput(req.body);
    const fresh = req.body?.fresh === true;
    const [models, catalog] = await Promise.all([
      omni.getModels(connection, fresh),
      omni.getCatalog(connection, false),
    ]);
    health.remember(connection);
    res.json({ connected: true, models, catalog, apiKeyStatus: 'not_verified' });
  });

  router.post('/models', async (req, res) => {
    const hasBodyCreds = typeof req.body?.baseUrl === 'string' && typeof req.body?.apiKey === 'string' && req.body.apiKey.trim().length > 0;
    const connection = hasBodyCreds ? connectionInput(req.body) : health.getConnection();
    if (!connection || !connection.apiKey) {
      throw new ApiError('OMNIROUTE_CONNECTION_REQUIRED', 'Hãy nhập Base URL và OmniRoute API Key rồi kiểm tra kết nối trước.', 400);
    }
    const catalog = await omni.getCatalog(connection, req.body?.fresh === true);
    if (hasBodyCreds) health.remember(connection);
    res.json({ connected: true, ...catalog });
  });

  router.post('/validate-model', async (req, res) => {
    const hasBodyCreds = typeof req.body?.baseUrl === 'string' && typeof req.body?.apiKey === 'string' && req.body.apiKey.trim().length > 0;
    const connection = hasBodyCreds ? connectionInput(req.body) : health.getConnection();
    if (!connection || !connection.apiKey) {
      throw new ApiError('OMNIROUTE_CONNECTION_REQUIRED', 'Hãy nhập Base URL và OmniRoute API Key trước khi kiểm tra model.', 400);
    }
    const modelId = required(req.body?.model, 'model');
    const catalog = await omni.getCatalog(connection, req.body?.fresh === true);
    const found = catalog.models.find(m => m.id === modelId);
    const autoRoute = catalog.autoRoutes.find(r => r.id === modelId);
    if (autoRoute) {
      res.json({
        valid: autoRoute.available,
        inCatalog: autoRoute.available,
        model: modelId,
        resolvedModel: autoRoute.resolvedModel,
        tier: autoRoute.tier,
        strictFreeSafe: autoRoute.strictFreeSafe,
        message: autoRoute.mappingNote,
      });
      return;
    }
    if (!found) {
      res.json({
        valid: false,
        inCatalog: false,
        model: modelId,
        resolvedModel: null,
        tier: 'unverified',
        strictFreeSafe: false,
        message: `Model "${modelId}" không có trong danh mục GET /v1/models của OmniRoute.`,
      });
      return;
    }
    res.json({
      valid: true,
      inCatalog: true,
      model: found.id,
      resolvedModel: found.id,
      tier: found.tier,
      strictFreeSafe: found.isFree,
      provider: found.provider,
      message: found.reason,
    });
  });

  router.get('/providers', async (_req, res) => {
    const connection = health.getConnection();
    if (!connection || !connection.apiKey) {
      res.json({
        available: false,
        providers: [],
        message: 'Chưa kết nối OmniRoute trong phiên hiện tại. Hãy kết nối ở mục Connections hoặc Models.',
      });
      return;
    }
    try {
      const catalog = await omni.getCatalog(connection, false);
      res.json({
        available: true,
        providers: catalog.providers,
        fetchedAt: catalog.fetchedAt,
        note: 'Trạng thái provider lấy từ danh mục GET /v1/models (không gửi inference test hàng loạt).',
      });
    } catch (error) {
      const e = error as ApiError;
      res.json({
        available: false,
        providers: [],
        code: e.code,
        message: 'Không thể lấy trạng thái provider từ OmniRoute.',
      });
    }
  });

  router.post('/test', async (req, res) => {
    const connection = connectionInput(req.body);
    const requestedModel = required(req.body?.model, 'model');
    const prompt = required(req.body?.prompt, 'prompt', true);
    const strictFree = req.body?.strictFree === true;
    const allowPaidConfirmed = req.body?.allowPaidConfirmed === true;

    let targetModel = requestedModel;
    let tier: 'free' | 'free_tier' | 'paid' | 'unverified' = 'unverified';
    let provider = 'unknown';
    let mappingNote: string | null = null;

    if (strictFree || requestedModel === 'auto:free' || requestedModel === 'auto:best-coding') {
      const resolved = await omni.resolveModel(connection, requestedModel, {
        strictFree,
        allowPaidConfirmed,
      });
      targetModel = resolved.resolvedModel;
      tier = resolved.tier;
      provider = resolved.provider;
      mappingNote = resolved.mappingNote;
    }

    try {
      const result = await omni.testChat(connection, targetModel, prompt);
      health.remember(connection);
      if (usage) {
        await usage.record({
          source: 'model_test',
          provider,
          model: targetModel,
          tier,
          success: true,
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          estimatedCostUsd: tier === 'free' ? 0 : null,
        });
      }
      res.json({
        success: true,
        result,
        requestedModel,
        resolvedModel: targetModel,
        tier,
        ...(mappingNote ? { mappingNote } : {}),
      });
    } catch (error) {
      const e = error as ApiError;
      if (usage) {
        await usage.record({
          source: 'model_test',
          provider,
          model: targetModel,
          tier,
          success: false,
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          estimatedCostUsd: null,
          errorCode: e.code,
        });
      }
      throw error;
    }
  });

  return router;
}
