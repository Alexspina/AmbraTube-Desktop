import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateTime } from '../shared/parental/filterEngine.js';
import { ParentalPolicy, clonePolicy, createDefaultPolicy } from '../shared/parental/policy.js';
import { parsePolicyJson, serializePolicyJson } from '../shared/parental/policyJson.js';
import type { TimeStatus } from '../shared/ipc.js';

interface PersistedState {
  policy: ParentalPolicy;
  pinSalt?: string;
  pinHash?: string;
  watchedDate: string;
  watchedSecondsToday: number;
  bonusMinutesToday: number;
  tempUnlockUntilMs: number;
  remoteConfigUrl: string;
  autoSyncOnStartup: boolean;
  lanServerEnabled: boolean;
  lanServerPort: number;
}

export const DEFAULT_LAN_PORT = 8765;

export class ParentalStore {
  private readonly filePath: string;
  private state: PersistedState;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): PersistedState {
    const today = formatLocalDate(new Date());
    const fallback: PersistedState = {
      policy: createDefaultPolicy(),
      watchedDate: today,
      watchedSecondsToday: 0,
      bonusMinutesToday: 0,
      tempUnlockUntilMs: 0,
      remoteConfigUrl: '',
      autoSyncOnStartup: false,
      lanServerEnabled: true,
      lanServerPort: DEFAULT_LAN_PORT
    };

    try {
      if (!fs.existsSync(this.filePath)) {
        return fallback;
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const policy = parsed.policy
        ? parsePolicyJson(JSON.stringify(parsed.policy))
        : createDefaultPolicy();
      return {
        policy,
        pinSalt: typeof parsed.pinSalt === 'string' ? parsed.pinSalt : undefined,
        pinHash: typeof parsed.pinHash === 'string' ? parsed.pinHash : undefined,
        watchedDate: typeof parsed.watchedDate === 'string' ? parsed.watchedDate : today,
        watchedSecondsToday: Math.max(0, Number(parsed.watchedSecondsToday) || 0),
        bonusMinutesToday: Math.max(0, Number(parsed.bonusMinutesToday) || 0),
        tempUnlockUntilMs: Math.max(0, Number(parsed.tempUnlockUntilMs) || 0),
        remoteConfigUrl: typeof parsed.remoteConfigUrl === 'string' ? parsed.remoteConfigUrl : '',
        autoSyncOnStartup: Boolean(parsed.autoSyncOnStartup),
        lanServerEnabled: typeof parsed.lanServerEnabled === 'boolean' ? parsed.lanServerEnabled : true,
        lanServerPort:
          typeof parsed.lanServerPort === 'number' && parsed.lanServerPort >= 1024 && parsed.lanServerPort <= 65535
            ? Math.trunc(parsed.lanServerPort)
            : DEFAULT_LAN_PORT
      };
    } catch {
      return fallback;
    }
  }

  private saveToDisk(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf8');
  }

  getPolicy(): ParentalPolicy {
    return clonePolicy(this.state.policy);
  }

  setPolicy(policy: ParentalPolicy): ParentalPolicy {
    this.state.policy = parsePolicyJson(serializePolicyJson(policy));
    this.saveToDisk();
    return this.getPolicy();
  }

  hasPin(): boolean {
    return Boolean(this.state.pinHash && this.state.pinSalt);
  }

  setPin(rawPin: string): void {
    const clean = rawPin?.trim() ?? '';
    if (!clean) {
      this.clearPin();
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = sha256Hex(`${salt}:${clean}`);
    this.state.pinSalt = salt;
    this.state.pinHash = hash;
    this.saveToDisk();
  }

  clearPin(): void {
    delete this.state.pinSalt;
    delete this.state.pinHash;
    this.saveToDisk();
  }

  verifyPin(candidate?: string | null): boolean {
    if (!this.hasPin()) {
      return true;
    }
    if (!candidate) {
      return false;
    }
    const actual = sha256Hex(`${this.state.pinSalt}:${candidate.trim()}`);
    const expected = this.state.pinHash!;
    if (actual.length !== expected.length) {
      return false;
    }
    return crypto.timingSafeEqual(Buffer.from(actual, 'utf8'), Buffer.from(expected, 'utf8'));
  }

  ensureDateCurrent(now: Date = new Date()): void {
    const today = formatLocalDate(now);
    if (this.state.watchedDate !== today) {
      this.state.watchedDate = today;
      this.state.watchedSecondsToday = 0;
      this.state.bonusMinutesToday = 0;
      this.state.tempUnlockUntilMs = 0;
      this.saveToDisk();
    }
  }

  addWatchedSeconds(deltaSeconds: number, now: Date = new Date()): TimeStatus {
    this.ensureDateCurrent(now);
    if (deltaSeconds > 0) {
      const capped = Math.min(Math.trunc(deltaSeconds), 30);
      this.state.watchedSecondsToday += capped;
      this.saveToDisk();
    }
    return this.getTimeStatus(now);
  }

  addBonusMinutes(extraMinutes: number, now: Date = new Date()): TimeStatus {
    this.ensureDateCurrent(now);
    if (extraMinutes > 0) {
      this.state.bonusMinutesToday += Math.trunc(extraMinutes);
      this.state.tempUnlockUntilMs = now.getTime() + Math.trunc(extraMinutes) * 60_000;
      this.saveToDisk();
    }
    return this.getTimeStatus(now);
  }

  resetWatchTimeToday(now: Date = new Date()): TimeStatus {
    this.state.watchedDate = formatLocalDate(now);
    this.state.watchedSecondsToday = 0;
    this.state.bonusMinutesToday = 0;
    this.state.tempUnlockUntilMs = 0;
    this.saveToDisk();
    return this.getTimeStatus(now);
  }

  getTimeStatus(now: Date = new Date()): TimeStatus {
    this.ensureDateCurrent(now);
    const policy = this.state.policy;
    const watched = this.state.watchedSecondsToday;
    const bonus = this.state.bonusMinutesToday;
    const remaining =
      policy.dailyLimitMinutes > 0
        ? Math.max(0, (policy.dailyLimitMinutes + bonus) * 60 - watched)
        : -1;

    return {
      watchedSecondsToday: watched,
      bonusMinutesToday: bonus,
      dailyLimitMinutes: policy.dailyLimitMinutes,
      remainingSecondsToday: remaining,
      timeDecision: evaluateTime(policy, watched, bonus, this.state.tempUnlockUntilMs, now)
    };
  }

  getRemoteConfigUrl(): string {
    return this.state.remoteConfigUrl;
  }

  isAutoSyncOnStartup(): boolean {
    return this.state.autoSyncOnStartup;
  }

  setRemoteSync(url: string, autoSyncOnStartup: boolean): void {
    this.state.remoteConfigUrl = url.trim();
    this.state.autoSyncOnStartup = Boolean(autoSyncOnStartup);
    this.saveToDisk();
  }

  isLanServerEnabled(): boolean {
    return this.state.lanServerEnabled;
  }

  getLanServerPort(): number {
    return this.state.lanServerPort;
  }

  setLanServerConfig(enabled: boolean, port?: number): void {
    this.state.lanServerEnabled = Boolean(enabled);
    if (typeof port === 'number' && Number.isFinite(port) && port >= 1024 && port <= 65535) {
      this.state.lanServerPort = Math.trunc(port);
    }
    this.saveToDisk();
  }
}

export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}
