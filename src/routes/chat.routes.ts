import { Router } from 'express';
import type { ChatService } from '../services/chat.service.js';
import type { OmniRouteService } from '../services/omniroute.service.js';
import { connectionInput } from '../services/omniroute.service.js';
import type { HealthService } from '../services/health.service.js';
import type { SettingsService } from '../services/settings.service.js';
import type { UsageService } from '../services/usage.service.js';
import { ApiError, required } from '../types/api.js';

export function chatRoutes(
  chat: ChatService,
  omni: OmniRouteService,
  health: HealthService,
  settings: SettingsService,
  usage: UsageService,
) {
  const router = Router();

  router.get('/conversations', async (_req, res) => {
    res.json({ conversations: await chat.list() });
  });

  router.post('/conversations', async (req, res) => {
    const conv = await chat.create({ title: req.body?.title, model: req.body?.model });
    res.status(201).json({ conversation: conv });
  });

  router.get('/conversations/:id', async (req, res) => {
    const conv = await chat.get(req.params.id);
    res.json({ conversation: conv });
  });

  router.patch('/conversations/:id', async (req, res) => {
    const conv = await chat.rename(req.params.id, req.body?.title);
    res.json({ conversation: conv });
  });

  router.delete('/conversations/:id', async (req, res) => {
    await chat.remove(req.params.id);
    res.json({ success: true });
  });

  router.delete('/conversations', async (_req, res) => {
    await chat.clearAll();
    res.json({ success: true });
  });

  router.get('/conversations/:id/export', async (req, res) => {
    const format = req.query.format === 'markdown' ? 'markdown' : 'json';
    const exported = await chat.exportConversation(req.params.id, format);
    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.send(exported.body);
  });

  router.post('/conversations/:id/stop', (req, res) => {
    const stopped = chat.abortStream(req.params.id);
    res.json({ success: true, stopped });
  });

  router.post('/conversations/:id/send', async (req, res) => {
    const convId = req.params.id;
    const conv = await chat.get(convId);
    const hasBodyCreds = typeof req.body?.baseUrl === 'string' && typeof req.body?.apiKey === 'string' && req.body.apiKey.trim().length > 0;
    const connection = hasBodyCreds ? connectionInput(req.body) : health.getConnection();
    if (!connection || !connection.apiKey) {
      throw new ApiError('OMNIROUTE_CONNECTION_REQUIRED', 'Chưa có kết nối OmniRoute. Hãy nhập Base URL và API Key ở mục Connections trước khi trò chuyện.', 400);
    }
    if (hasBodyCreds) health.remember(connection);

    const requestedModel = required(req.body?.model ?? conv.model, 'model');
    const regenerate = req.body?.regenerate === true;
    const prompt = regenerate ? '' : required(req.body?.prompt, 'prompt', true);
    const currentSettings = await settings.get();
    const strictFree = typeof req.body?.strictFree === 'boolean' ? req.body.strictFree : currentSettings.strictFreeMode;
    const allowPaidConfirmed = req.body?.allowPaidConfirmed === true;

    const resolved = await omni.resolveModel(connection, requestedModel, {
      strictFree,
      allowPaidConfirmed,
    });

    if (regenerate) {
      await chat.removeLastAssistantMessage(convId);
      if (!conv.messages.some(m => m.role === 'user')) {
        throw new ApiError('INVALID_INPUT', 'Không có tin nhắn người dùng để tạo lại phản hồi.', 400);
      }
    } else {
      await chat.appendMessage(convId, { role: 'user', content: prompt, model: resolved.resolvedModel }, [connection.apiKey]);
    }

    const updatedConv = await chat.get(convId);
    const history = updatedConv.messages.slice(-24).map(m => ({ role: m.role, content: m.content }));

    const controller = chat.registerStream(convId);
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    writeEvent('meta', {
      conversationId: convId,
      title: updatedConv.title,
      requestedModel,
      resolvedModel: resolved.resolvedModel,
      tier: resolved.tier,
      provider: resolved.provider,
      mappingNote: resolved.mappingNote,
    });

    try {
      const result = await omni.chatCompletionStream(
        connection,
        resolved.resolvedModel,
        history,
        chunk => writeEvent('delta', { content: chunk }),
        controller.signal,
      );

      const assistantMsg = await chat.appendMessage(
        convId,
        {
          role: 'assistant',
          content: result.content || '(Không có nội dung phản hồi)',
          model: resolved.resolvedModel,
          usage: result.usage,
        },
        [connection.apiKey],
      );

      await usage.record({
        source: 'chat',
        provider: resolved.provider,
        model: resolved.resolvedModel,
        tier: resolved.tier,
        success: true,
        inputTokens: result.usage.promptTokens,
        outputTokens: result.usage.completionTokens,
        totalTokens: result.usage.totalTokens,
        estimatedCostUsd: resolved.tier === 'free' ? 0 : null,
      });

      const finalConv = await chat.get(convId);
      writeEvent('done', {
        message: assistantMsg,
        conversation: {
          id: finalConv.id,
          title: finalConv.title,
          model: finalConv.model,
          updatedAt: finalConv.updatedAt,
        },
      });
    } catch (error) {
      const e = error instanceof ApiError ? error : new ApiError('OMNIROUTE_REQUEST_FAILED', 'Không thể nhận phản hồi từ OmniRoute.', 502);
      await usage.record({
        source: 'chat',
        provider: resolved.provider,
        model: resolved.resolvedModel,
        tier: resolved.tier,
        success: false,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        estimatedCostUsd: null,
        errorCode: e.code,
      });
      writeEvent('error', { code: e.code, message: e.message });
    } finally {
      chat.releaseStream(convId, controller);
      if (!res.writableEnded) res.end();
    }
  });

  return router;
}
