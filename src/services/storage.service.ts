import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { bridgeConfig } from '../config/bridge.config.js';

// Lightweight local atomic JSON storage. Never store API keys, tokens or secrets here.
export class LocalJsonStore {
  constructor(private baseDir = bridgeConfig.dataDir) {}

  private filePath(name: string): string {
    if (!/^[a-z0-9_-]+\.json$/i.test(name)) {
      throw new Error('Invalid store file name.');
    }
    return path.join(this.baseDir, name);
  }

  async read<T>(name: string, fallback: T): Promise<T> {
    try {
      const text = await fs.readFile(this.filePath(name), 'utf8');
      return JSON.parse(text) as T;
    } catch {
      return fallback;
    }
  }

  async write<T>(name: string, data: T): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    const target = this.filePath(name);
    const tmp = `${target}.${randomUUID()}.tmp`;
    const content = JSON.stringify(data, null, 2) + '\n';
    try {
      await fs.writeFile(tmp, content, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmp, target);
    } catch (error) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw error;
    }
  }
}
