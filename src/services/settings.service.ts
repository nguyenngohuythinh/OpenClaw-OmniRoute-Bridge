import { bridgeConfig } from '../config/bridge.config.js';
import type { BridgeSettings } from '../types/v3.js';
import { LocalJsonStore } from './storage.service.js';

const SETTINGS_FILE = 'settings.json';

export class SettingsService {
  private cached: BridgeSettings | null = null;

  constructor(private store: LocalJsonStore) {}

  private defaults(): BridgeSettings {
    return {
      strictFreeMode: true,
      autoRefreshHealth: true,
      confirmSensitiveActions: true,
      defaultBaseUrl: bridgeConfig.omniBaseUrl,
    };
  }

  async get(): Promise<BridgeSettings> {
    if (this.cached) return { ...this.cached };
    const saved = await this.store.read<Partial<BridgeSettings>>(SETTINGS_FILE, {});
    const merged: BridgeSettings = {
      strictFreeMode: typeof saved.strictFreeMode === 'boolean' ? saved.strictFreeMode : true,
      autoRefreshHealth: typeof saved.autoRefreshHealth === 'boolean' ? saved.autoRefreshHealth : true,
      confirmSensitiveActions: typeof saved.confirmSensitiveActions === 'boolean' ? saved.confirmSensitiveActions : true,
      defaultBaseUrl: typeof saved.defaultBaseUrl === 'string' && saved.defaultBaseUrl.trim()
        ? saved.defaultBaseUrl.trim()
        : bridgeConfig.omniBaseUrl,
    };
    this.cached = merged;
    return { ...merged };
  }

  async update(patch: Partial<BridgeSettings>): Promise<BridgeSettings> {
    const current = await this.get();
    const next: BridgeSettings = {
      strictFreeMode: typeof patch.strictFreeMode === 'boolean' ? patch.strictFreeMode : current.strictFreeMode,
      autoRefreshHealth: typeof patch.autoRefreshHealth === 'boolean' ? patch.autoRefreshHealth : current.autoRefreshHealth,
      confirmSensitiveActions: typeof patch.confirmSensitiveActions === 'boolean' ? patch.confirmSensitiveActions : current.confirmSensitiveActions,
      defaultBaseUrl: typeof patch.defaultBaseUrl === 'string' && /^https?:\/\/[^\s@]+$/i.test(patch.defaultBaseUrl.trim())
        ? patch.defaultBaseUrl.trim()
        : current.defaultBaseUrl,
    };
    await this.store.write(SETTINGS_FILE, next);
    this.cached = next;
    return { ...next };
  }
}
