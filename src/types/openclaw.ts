export type ComponentState = 'online' | 'offline' | 'error' | 'unknown' | 'not_installed';

export interface OpenClawStatus {
  installed: boolean;
  commandExists: boolean;
  running: boolean | null;
  reachable: boolean;
  pid: number | null;
  version: string | null;
  configPath: string | null;
  configExists: boolean;
  currentModel: string | null;
  gatewayPort: number | null;
  uptimeSeconds: number | null;
  state: ComponentState;
  gatewayState: ComponentState;
  code: string;
  message: string;
  checkedAt: string;
  operation: RuntimeOperation | null;
}

export type RuntimeAction = 'start' | 'stop' | 'restart';

export interface RuntimeOperation {
  action: RuntimeAction | 'configure' | 'restore';
  startedAt: string;
  timeoutMs: number;
}

export interface RuntimePolicy {
  actionTimeoutMs: number;
  commandTimeoutMs: number;
  confirmationAttempts: number;
  confirmationDelayMs: number;
}

export interface ConfigBackupEntry {
  name: string;
  sizeBytes: number;
  modifiedAt: string;
}
