import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import JSON5 from 'json5';
import { ApiError, jsonOutput } from '../types/api.js';
import type { Connection } from '../types/omniroute.js';
import type { ConfigBackupEntry } from '../types/openclaw.js';
import { ProcessService } from './process.service.js';

export class ConfigService {
  constructor(private cli: ProcessService) {}

  async getPath(signal?: AbortSignal): Promise<string> {
    const result = jsonOutput(await this.cli.run(['config', 'file', '--json'], {}, undefined, signal));
    if (typeof result.path !== 'string' || !path.isAbsolute(result.path)) {
      throw new ApiError('CONFIG_PATH_INVALID', 'OpenClaw did not return an absolute config path.', 502);
    }
    return result.path;
  }

  async read(configPath: string, signal?: AbortSignal): Promise<{ raw: string; data: any }> {
    try {
      const raw = await fs.readFile(configPath, { encoding: 'utf8', ...(signal ? { signal } : {}) });
      const data = JSON5.parse(raw);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
      return { raw, data };
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') throw new ApiError('CONFIG_MISSING', 'OpenClaw config is missing. Run openclaw onboard first.', 404);
      if (code === 'EACCES' || code === 'EPERM') throw new ApiError('CONFIG_PERMISSION_DENIED', 'Cannot read OpenClaw config. Check file permissions.', 403);
      throw new ApiError('CONFIG_INVALID', 'OpenClaw config is not a valid JSON/JSON5 object.', 422);
    }
  }

  async listBackups(): Promise<{ configPath: string; backups: ConfigBackupEntry[] }> {
    const configPath = await this.getPath();
    const dir = path.dirname(configPath);
    const prefix = `${path.basename(configPath)}.`;
    let entries: string[];
    try {
      entries = await fs.readdir(dir);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return { configPath, backups: [] };
      throw new ApiError('CONFIG_PERMISSION_DENIED', 'Cannot inspect OpenClaw backup directory.', 403);
    }
    const matching = entries.filter(name => name.startsWith(prefix) && name.endsWith('.bak'));
    const backups: ConfigBackupEntry[] = [];
    for (const name of matching) {
      try {
        const stat = await fs.lstat(path.join(dir, name));
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        backups.push({ name, sizeBytes: stat.size, modifiedAt: stat.mtime.toISOString() });
      } catch {
        // Ignore transient or unreadable entries.
      }
    }
    backups.sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));
    return { configPath, backups: backups.slice(0, 25) };
  }

  async update(connection: Connection, model: string) {
    if (process.env.OPENCLAW_CONFIG_READONLY === '1' || process.env.OPENCLAW_NIX_MODE === '1') {
      throw new ApiError('CONFIG_READ_ONLY', 'OpenClaw config is managed as read-only.', 403);
    }
    const configPath = await this.getPath();
    const lockPath = configPath + '.bridge.lock';
    let lock;
    try {
      lock = await fs.open(lockPath, 'wx', 0o600);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      throw code === 'EEXIST'
        ? new ApiError('CONFIG_BUSY', 'Another config write is in progress. Check for a pending Bridge operation.', 409)
        : code === 'ENOENT'
        ? new ApiError('CONFIG_MISSING', 'OpenClaw config directory is missing. Run openclaw onboard first.', 404)
        : new ApiError('CONFIG_PERMISSION_DENIED', 'Cannot create config write lock. Check file permissions.', 403);
    }
    const candidate = configPath + '.' + randomUUID() + '.tmp';
    let backupPath: string | null = null;
    let wrote = false;
    let original = '';
    let next = '';
    try {
      const stat = await fs.lstat(configPath);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new ApiError('CONFIG_UNSUPPORTED', 'Configuration must be a regular file; symlinks are not rewritten.', 422);
      }
      const snapshot = await this.read(configPath);
      original = snapshot.raw;
      if (hasInclude(snapshot.data)) {
        throw new ApiError('CONFIG_INCLUDES_UNSUPPORTED', 'Config uses $include. Use OpenClaw config tooling to update included files.', 422);
      }
      const config = snapshot.data;
      config.models ??= {};
      config.models.providers ??= {};
      const existing = config.models.providers.omniroute ?? {};
      const models = Array.isArray(existing.models) ? existing.models : [];
      config.models.providers.omniroute = {
        ...existing,
        baseUrl: connection.baseUrl,
        apiKey: connection.apiKey,
        api: 'openai-completions',
        auth: 'api-key',
        models: models.some((m: any) => m.id === model) ? models : [...models, { id: model, name: model }],
      };
      config.agents ??= {};
      config.agents.defaults ??= {};
      const previous = config.agents.defaults.model;
      const reference = `omniroute/${model}`;
      config.agents.defaults.model = { ...(previous && typeof previous === 'object' ? previous : {}), primary: reference };
      if (config.agents.defaults.models) config.agents.defaults.models[reference] ??= {};
      next = JSON.stringify(config, null, 2) + '\n';
      await fs.writeFile(candidate, next, { flag: 'wx', mode: 0o600 });
      await this.validate(candidate);
      if ((await fs.readFile(configPath, 'utf8')) !== original) {
        throw new ApiError('CONFIG_CHANGED', 'Config changed externally. Refresh and apply again.', 409);
      }
      backupPath = configPath + '.' + randomUUID() + '.bak';
      await fs.writeFile(backupPath, original, { flag: 'wx', mode: 0o600 });
      await fs.rename(candidate, configPath);
      wrote = true;
      await this.validate(configPath);
      return { configPath, backupPath, currentModel: reference, restartRequired: true };
    } catch (error) {
      if (wrote) {
        if ((await fs.readFile(configPath, 'utf8')) !== next) {
          throw new ApiError('CONFIG_ROLLBACK_CONFLICT', 'Config changed during validation. Restore the protected backup using OpenClaw before retrying.', 409);
        }
        await fs.writeFile(candidate, original, { mode: 0o600 });
        await fs.rename(candidate, configPath);
      }
      if (error instanceof ApiError) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      throw new ApiError(
        code === 'EACCES' || code === 'EPERM' ? 'CONFIG_PERMISSION_DENIED' : code === 'ENOENT' ? 'CONFIG_MISSING' : 'CONFIG_WRITE_FAILED',
        'Cannot update OpenClaw config. Check config existence, structure and file permissions.',
        422,
      );
    } finally {
      await fs.rm(candidate, { force: true }).catch(() => {});
      await lock.close();
      await fs.rm(lockPath, { force: true });
    }
  }

  async restoreBackup(backupName: string) {
    if (process.env.OPENCLAW_CONFIG_READONLY === '1' || process.env.OPENCLAW_NIX_MODE === '1') {
      throw new ApiError('CONFIG_READ_ONLY', 'OpenClaw config is managed as read-only.', 403);
    }
    const configPath = await this.getPath();
    const expectedPrefix = `${path.basename(configPath)}.`;
    if (
      !backupName ||
      backupName.includes('/') ||
      backupName.includes('\\') ||
      backupName.includes('..') ||
      !backupName.startsWith(expectedPrefix) ||
      !backupName.endsWith('.bak')
    ) {
      throw new ApiError('INVALID_INPUT', 'Backup file name is invalid.', 400);
    }
    const dir = path.dirname(configPath);
    const sourceBackupPath = path.join(dir, backupName);
    const lockPath = configPath + '.bridge.lock';
    let lock;
    try {
      lock = await fs.open(lockPath, 'wx', 0o600);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      throw code === 'EEXIST'
        ? new ApiError('CONFIG_BUSY', 'Another config write is in progress. Check for a pending Bridge operation.', 409)
        : new ApiError('CONFIG_PERMISSION_DENIED', 'Cannot create config write lock. Check file permissions.', 403);
    }
    const candidate = configPath + '.' + randomUUID() + '.tmp';
    let safetyBackupPath: string | null = null;
    let wrote = false;
    let original = '';
    let restoredContent = '';
    try {
      const backupStat = await fs.lstat(sourceBackupPath);
      if (!backupStat.isFile() || backupStat.isSymbolicLink()) {
        throw new ApiError('CONFIG_UNSUPPORTED', 'Backup must be a regular file.', 422);
      }
      const configStat = await fs.lstat(configPath);
      if (!configStat.isFile() || configStat.isSymbolicLink()) {
        throw new ApiError('CONFIG_UNSUPPORTED', 'Configuration must be a regular file; symlinks are not rewritten.', 422);
      }
      original = await fs.readFile(configPath, 'utf8');
      restoredContent = await fs.readFile(sourceBackupPath, 'utf8');
      // Validate backup JSON/JSON5 parseability and CLI schema before replacing.
      const parsed = JSON5.parse(restoredContent);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new ApiError('CONFIG_INVALID', 'Backup file is not a valid JSON/JSON5 object.', 422);
      }
      await fs.writeFile(candidate, restoredContent, { flag: 'wx', mode: 0o600 });
      await this.validate(candidate);
      safetyBackupPath = configPath + '.' + randomUUID() + '.bak';
      await fs.writeFile(safetyBackupPath, original, { flag: 'wx', mode: 0o600 });
      await fs.rename(candidate, configPath);
      wrote = true;
      await this.validate(configPath);
      return { configPath, restoredFrom: backupName, safetyBackupPath, restartRequired: true };
    } catch (error) {
      if (wrote) {
        if ((await fs.readFile(configPath, 'utf8')) !== restoredContent) {
          throw new ApiError('CONFIG_ROLLBACK_CONFLICT', 'Config changed during restore validation.', 409);
        }
        await fs.writeFile(candidate, original, { mode: 0o600 });
        await fs.rename(candidate, configPath);
      }
      if (error instanceof ApiError) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      throw new ApiError(
        code === 'ENOENT' ? 'BACKUP_NOT_FOUND' : code === 'EACCES' || code === 'EPERM' ? 'CONFIG_PERMISSION_DENIED' : 'CONFIG_WRITE_FAILED',
        code === 'ENOENT' ? 'Backup file was not found.' : 'Cannot restore OpenClaw backup.',
        code === 'ENOENT' ? 404 : 422,
      );
    } finally {
      await fs.rm(candidate, { force: true }).catch(() => {});
      await lock.close();
      await fs.rm(lockPath, { force: true });
    }
  }

  private async validate(configPath: string) {
    try {
      const output = jsonOutput(await this.cli.run(['config', 'validate', '--json'], { OPENCLAW_CONFIG_PATH: configPath }, 30000));
      if (output.valid !== true) throw new Error();
    } catch {
      throw new ApiError('CONFIG_VALIDATION_FAILED', 'OpenClaw rejected the configuration. The previous config is preserved; inspect openclaw config validate locally.', 422);
    }
  }
}

function hasInclude(value: unknown): boolean {
  return !!value && typeof value === 'object' && Object.entries(value).some(([key, child]) => key === '$include' || hasInclude(child));
}
