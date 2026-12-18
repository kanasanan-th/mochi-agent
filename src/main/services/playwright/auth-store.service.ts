import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PwProfile, PwProfileInput } from '../../../shared/types/playwright';
import { PW_LIMITS, validateProfileId, validateProfileInput } from '../../validation/playwright.validation';

export interface CryptoAdapter {
  isAvailable: () => boolean;
  encrypt: (plain: string) => Buffer;
  decrypt: (cipher: Buffer) => string;
}

export interface AuthStoreOptions {
  baseDir: string;
  crypto?: CryptoAdapter;
}

export interface TempStorageStateHandle {
  filePath: string;
  cleanup: () => void;
}

function defaultElectronCrypto(): CryptoAdapter {
  return {
    isAvailable: () => {
      try {
        /* Lazy require so unit tests can import this service outside Electron. */
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const electron = require('electron') as { safeStorage?: { isEncryptionAvailable?: () => boolean } };
        return Boolean(electron.safeStorage?.isEncryptionAvailable?.());
      } catch {
        return false;
      }
    },
    encrypt: (plain: string) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electron = require('electron') as { safeStorage: { encryptString: (s: string) => Buffer } };
      return electron.safeStorage.encryptString(plain);
    },
    decrypt: (cipher: Buffer) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electron = require('electron') as { safeStorage: { decryptString: (b: Buffer) => string } };
      return electron.safeStorage.decryptString(cipher);
    }
  };
}

function projectHash(projectPath: string): string {
  const normalized = path.resolve(projectPath || 'default').toLowerCase();
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

function slugId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const rand = crypto.randomBytes(3).toString('hex');
  return `${base || 'profile'}-${rand}`;
}

export class PlaywrightAuthStore {
  private readonly baseDir: string;
  private readonly cryptoAdapter: CryptoAdapter;

  constructor(opts: AuthStoreOptions) {
    this.baseDir = path.resolve(opts.baseDir);
    this.cryptoAdapter = opts.crypto ?? defaultElectronCrypto();
  }

  private projectDir(projectPath: string): string {
    return path.join(this.baseDir, projectHash(projectPath));
  }

  private profilesFile(projectPath: string): string {
    return path.join(this.projectDir(projectPath), 'profiles.json');
  }

  private sessionFile(projectPath: string, profileId: string): string {
    return path.join(this.projectDir(projectPath), 'sessions', `${profileId}.enc`);
  }

  private readProfilesRaw(projectPath: string): PwProfile[] {
    const file = this.profilesFile(projectPath);
    if (!fs.existsSync(file)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item): item is PwProfile =>
          typeof item === 'object' && item !== null && typeof (item as PwProfile).id === 'string'
      );
    } catch {
      return [];
    }
  }

  private writeProfilesRaw(projectPath: string, profiles: PwProfile[]): void {
    const dir = this.projectDir(projectPath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(this.profilesFile(projectPath), JSON.stringify(profiles, null, 2), 'utf8');
  }

  listProfiles(projectPath: string): PwProfile[] {
    const profiles = this.readProfilesRaw(projectPath);
    return profiles.map((p) => ({
      ...p,
      hasSession: fs.existsSync(this.sessionFile(projectPath, p.id))
    }));
  }

  getProfile(projectPath: string, profileId: string): PwProfile | null {
    const idCheck = validateProfileId(profileId);
    if (!idCheck.ok) return null;
    const found = this.listProfiles(projectPath).find((p) => p.id === idCheck.value);
    return found ?? null;
  }

  saveProfile(
    projectPath: string,
    rawInput: PwProfileInput | unknown
  ): { ok: true; profile: PwProfile } | { ok: false; error: string } {
    const check = validateProfileInput(rawInput);
    if (!check.ok) return check;
    const input = check.value;

    const existing = this.readProfilesRaw(projectPath);
    const now = Date.now();
    const id = input.id ?? slugId(input.name);
    const idx = existing.findIndex((p) => p.id === id);

    if (idx === -1 && existing.length >= PW_LIMITS.maxProfiles) {
      return { ok: false, error: `Maximum ${PW_LIMITS.maxProfiles} profiles per project reached` };
    }

    const prev = idx >= 0 ? existing[idx] : null;
    const next: PwProfile = {
      id,
      name: input.name,
      targetType: input.targetType,
      targetUrl: input.targetUrl,
      loginUrl: input.loginUrl ?? (input.targetType === 'web' ? input.targetUrl : ''),
      allowedDomains: input.allowedDomains ?? [],
      authMode: input.authMode ?? 'session',
      envFile: input.envFile ?? '',
      browserChannel: input.browserChannel ?? 'msedge',
      hasSession: fs.existsSync(this.sessionFile(projectPath, id)),
      sessionUpdatedAt: prev?.sessionUpdatedAt ?? null,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now
    };

    if (idx >= 0) existing[idx] = next;
    else existing.push(next);

    this.writeProfilesRaw(projectPath, existing);
    return { ok: true, profile: next };
  }

  deleteProfile(projectPath: string, profileId: string): { ok: true } | { ok: false; error: string } {
    const idCheck = validateProfileId(profileId);
    if (!idCheck.ok) return idCheck;
    const existing = this.readProfilesRaw(projectPath);
    const filtered = existing.filter((p) => p.id !== idCheck.value);
    if (filtered.length === existing.length) {
      return { ok: false, error: 'Profile not found' };
    }
    this.writeProfilesRaw(projectPath, filtered);
    this.clearSession(projectPath, idCheck.value);
    return { ok: true };
  }

  saveSessionState(
    projectPath: string,
    profileId: string,
    storageStateJson: string
  ): { ok: true; updatedAt: number } | { ok: false; error: string } {
    const idCheck = validateProfileId(profileId);
    if (!idCheck.ok) return idCheck;
    const existing = this.readProfilesRaw(projectPath);
    const idx = existing.findIndex((p) => p.id === idCheck.value);
    if (idx === -1) return { ok: false, error: 'Profile not found' };

    /* Validate JSON before encrypting so corrupted data is never persisted. */
    try {
      const parsed = JSON.parse(storageStateJson) as unknown;
      if (typeof parsed !== 'object' || parsed === null) {
        return { ok: false, error: 'Invalid storageState JSON' };
      }
    } catch {
      return { ok: false, error: 'Invalid storageState JSON' };
    }

    if (!this.cryptoAdapter.isAvailable()) {
      return { ok: false, error: 'OS encryption (safeStorage) is unavailable; refusing to store session in plaintext' };
    }

    const encBuf = this.cryptoAdapter.encrypt(storageStateJson);
    const sFile = this.sessionFile(projectPath, idCheck.value);
    fs.mkdirSync(path.dirname(sFile), { recursive: true });
    fs.writeFileSync(sFile, encBuf, { mode: 0o600 });

    const now = Date.now();
    existing[idx] = { ...existing[idx], hasSession: true, sessionUpdatedAt: now, updatedAt: now };
    this.writeProfilesRaw(projectPath, existing);
    return { ok: true, updatedAt: now };
  }

  clearSession(projectPath: string, profileId: string): { ok: true } | { ok: false; error: string } {
    const idCheck = validateProfileId(profileId);
    if (!idCheck.ok) return idCheck;
    const sFile = this.sessionFile(projectPath, idCheck.value);
    try {
      if (fs.existsSync(sFile)) fs.unlinkSync(sFile);
    } catch {
      /* ignore already-deleted */
    }
    const existing = this.readProfilesRaw(projectPath);
    const idx = existing.findIndex((p) => p.id === idCheck.value);
    if (idx >= 0) {
      existing[idx] = { ...existing[idx], hasSession: false, sessionUpdatedAt: null, updatedAt: Date.now() };
      this.writeProfilesRaw(projectPath, existing);
    }
    return { ok: true };
  }

  materializeTempStorageState(
    projectPath: string,
    profileId: string
  ): { ok: true; handle: TempStorageStateHandle } | { ok: false; error: string } {
    const idCheck = validateProfileId(profileId);
    if (!idCheck.ok) return idCheck;
    const sFile = this.sessionFile(projectPath, idCheck.value);
    if (!fs.existsSync(sFile)) {
      return { ok: false, error: 'No saved session for this profile' };
    }
    if (!this.cryptoAdapter.isAvailable()) {
      return { ok: false, error: 'OS encryption (safeStorage) is unavailable' };
    }

    let plain: string;
    try {
      plain = this.cryptoAdapter.decrypt(fs.readFileSync(sFile));
    } catch {
      return { ok: false, error: 'Failed to decrypt saved session; please log in again' };
    }

    const tmpFile = path.join(os.tmpdir(), `mochi-pw-state-${crypto.randomBytes(8).toString('hex')}.json`);
    fs.writeFileSync(tmpFile, plain, { encoding: 'utf8', mode: 0o600 });

    let cleaned = false;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch {
        /* ignore cleanup errors */
      }
    };

    return { ok: true, handle: { filePath: tmpFile, cleanup } };
  }
}
