import { Router } from 'express';
import type { HealthService } from '../services/health.service.js';
import type { SettingsService } from '../services/settings.service.js';
import { ApiError } from '../types/api.js';

export function systemRoutes(health: HealthService, settings?: SettingsService) {
  const router = Router();

  router.get('/health', async (_req, res) => {
    const current = settings ? await settings.get() : { strictFreeMode: true };
    res.json(await health.health(current.strictFreeMode));
  });

  if (settings) {
    router.get('/settings', async (_req, res) => {
      res.json(await settings.get());
    });

    router.post('/settings', async (req, res) => {
      const body = req.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new ApiError('INVALID_INPUT', 'Settings payload must be a JSON object.');
      }
      res.json(await settings.update(body));
    });
  }

  return router;
}
