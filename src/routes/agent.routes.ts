import { Router } from 'express';
import type { AgentService } from '../services/agent.service.js';
import { detectTaskRisks } from '../services/agent.service.js';
import type { SettingsService } from '../services/settings.service.js';
import type { UsageService } from '../services/usage.service.js';
import { required } from '../types/api.js';

export function agentRoutes(agents: AgentService, settings: SettingsService, usage: UsageService) {
  const router = Router();

  router.get('/overview', async (_req, res) => {
    res.json(await agents.overview());
  });

  router.post('/check-risk', (req, res) => {
    const prompt = required(req.body?.prompt, 'prompt', true);
    const isPaidModel = req.body?.isPaidModel === true;
    res.json(detectTaskRisks(prompt, isPaidModel));
  });

  router.post('/tasks', async (req, res) => {
    const currentSettings = await settings.get();
    const task = await agents.runTask({
      agentId: req.body?.agentId,
      prompt: req.body?.prompt,
      model: req.body?.model,
      local: req.body?.local === true,
      confirmed: req.body?.confirmed === true,
      requireConfirmationSetting: currentSettings.confirmSensitiveActions,
      isPaidModel: req.body?.isPaidModel === true,
    });
    await usage.record({
      source: 'agent',
      provider: 'openclaw',
      model: task.model ?? 'default',
      tier: req.body?.isPaidModel === true ? 'paid' : 'unverified',
      success: task.status === 'completed',
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      estimatedCostUsd: null,
      ...(task.errorCode ? { errorCode: task.errorCode } : {}),
    });
    res.json({ success: task.status === 'completed', task });
  });

  router.post('/tasks/:id/stop', async (req, res) => {
    res.json(await agents.stopTask(req.params.id));
  });

  router.delete('/tasks', async (_req, res) => {
    await agents.clearTasks();
    res.json({ success: true });
  });

  return router;
}
