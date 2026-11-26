import { OpenClawService } from './openclaw.service.js';
import { OmniRouteService, normalizeBaseUrl } from './omniroute.service.js';
import { bridgeConfig } from '../config/bridge.config.js';
import type { Connection } from '../types/omniroute.js';
import type { ComponentState } from '../types/openclaw.js';

export class HealthService {
  private connection: Connection | null = null;
  private readonly startedAt = new Date().toISOString();
  private readonly startedMs = Date.now();

  constructor(private openclaw: OpenClawService, private omni: OmniRouteService) {}

  remember(connection: Connection) {
    this.connection = connection;
  }

  getConnection(): Connection | null {
    return this.connection;
  }

  async resolveConnection(): Promise<Connection> {
    if (this.connection) return this.connection;
    try {
      const configPath = await this.openclaw.config.getPath();
      const { data } = await this.openclaw.config.read(configPath);
      const provider = data.models?.providers?.omniroute;
      if (typeof provider?.baseUrl === 'string' && typeof provider?.apiKey === 'string') {
        return { baseUrl: normalizeBaseUrl(provider.baseUrl), apiKey: provider.apiKey };
      }
    } catch {
      // Unreadable config must not break Bridge health or fallback.
    }
    return { baseUrl: normalizeBaseUrl(bridgeConfig.omniBaseUrl), apiKey: process.env.OMNIROUTE_API_KEY || '' };
  }

  async health(strictFreeMode = true) {
    const openclaw = await this.openclaw.status();
    let connection = this.connection;
    if (!connection && openclaw.configPath) {
      try {
        const { data } = await this.openclaw.config.read(openclaw.configPath);
        const provider = data.models?.providers?.omniroute;
        if (typeof provider?.baseUrl === 'string' && typeof provider?.apiKey === 'string') {
          connection = { baseUrl: normalizeBaseUrl(provider.baseUrl), apiKey: provider.apiKey };
        }
      } catch {
        /* Unreadable config must not hide Bridge health. */
      }
    }
    connection ??= { baseUrl: normalizeBaseUrl(bridgeConfig.omniBaseUrl), apiKey: process.env.OMNIROUTE_API_KEY || '' };
    const omniroute = await this.omni.health(connection);

    const apiState: ComponentState = omniroute.modelsAvailable
      ? 'online'
      : !omniroute.reachable
      ? 'offline'
      : omniroute.apiKeyStatus === 'invalid'
      ? 'error'
      : 'unknown';

    const apiStatus = omniroute.modelsAvailable
      ? 'connected'
      : !omniroute.reachable
      ? 'offline'
      : omniroute.apiKeyStatus === 'invalid'
      ? 'invalid_key'
      : omniroute.apiKeyStatus === 'missing'
      ? 'missing_key'
      : 'untested';

    const activeModelId = openclaw.currentModel;
    const activeProvider = activeModelId && activeModelId.includes('/') ? activeModelId.split('/')[0] ?? null : null;

    return {
      bridge: {
        status: 'online',
        state: 'online' as ComponentState,
        version: bridgeConfig.version,
        startedAt: this.startedAt,
        uptimeSeconds: Math.floor((Date.now() - this.startedMs) / 1000),
      },
      openclaw,
      omniroute,
      apiConnection: {
        state: apiState,
        status: apiStatus,
        baseUrl: omniroute.baseUrl,
        apiManagerUrl: bridgeConfig.omniApiManagerUrl,
        apiKeyStatus: omniroute.apiKeyStatus,
        modelCount: typeof omniroute.modelCount === 'number' ? omniroute.modelCount : null,
      },
      activeModel: {
        model: activeModelId,
        provider: activeProvider,
        state: activeModelId ? ('online' as ComponentState) : ('unknown' as ComponentState),
        strictFreeMode,
      },
    };
  }
}
