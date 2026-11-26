import { Router } from 'express';
import type { UsageService } from '../services/usage.service.js';
import type { SettingsService } from '../services/settings.service.js';

export function usageRoutes(usage: UsageService, settings: SettingsService) {
  const router = Router();

  router.get('/summary', async (_req, res) => {
    const [summary, currentSettings] = await Promise.all([usage.summary(), settings.get()]);
    res.json({ ...summary, strictFreeMode: currentSettings.strictFreeMode });
  });

  router.delete('/records', async (_req, res) => {
    await usage.clear();
    res.json({ success: true });
  });

  return router;
}
