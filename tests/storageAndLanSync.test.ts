import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LanSyncServer } from '../src/main/lanSyncServer.js';
import { ParentalStore } from '../src/main/storage.js';
import { addChannelUnique, applyProfilePreset } from '../src/shared/parental/policy.js';
import { parsePolicyJson } from '../src/shared/parental/policyJson.js';

const tempDirs: string[] = [];

function createTempStore(): ParentalStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ambratube-test-'));
  tempDirs.push(dir);
  return new ParentalStore(path.join(dir, 'state.json'));
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('ParentalStore & LanSyncServer', () => {
  it('persists policy, hashes PIN securely, tracks daily watch time and resets on midnight', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ambratube-store-'));
    tempDirs.push(dir);
    const stateFile = path.join(dir, 'ambratube-state.json');

    const store = new ParentalStore(stateFile);
    expect(store.hasPin()).toBe(false);
    expect(store.verifyPin(null)).toBe(true);

    store.setPin('2580');
    expect(store.hasPin()).toBe(true);
    expect(store.verifyPin('2580')).toBe(true);
    expect(store.verifyPin('0000')).toBe(false);

    let policy = applyProfilePreset(store.getPolicy(), 'KIDS');
    policy.dailyLimitMinutes = 30;
    addChannelUnique(policy.approvedChannels, 'UC_OK', 'Canale OK');
    store.setPolicy(policy);

    const day1 = new Date(2026, 11, 1, 14, 0, 0);
    const day2 = new Date(2026, 11, 2, 9, 0, 0);

    store.resetWatchTimeToday(day1);
    store.addWatchedSeconds(30, day1);
    store.addWatchedSeconds(30, day1);
    expect(store.getTimeStatus(day1).watchedSecondsToday).toBe(60);
    expect(store.getTimeStatus(day1).remainingSecondsToday).toBe(29 * 60);

    store.addBonusMinutes(15, day1);
    expect(store.getTimeStatus(day1).remainingSecondsToday).toBe(44 * 60);

    // Reload from disk in a fresh ParentalStore instance
    const reloaded = new ParentalStore(stateFile);
    expect(reloaded.verifyPin('2580')).toBe(true);
    expect(reloaded.getPolicy().profile).toBe('KIDS');
    expect(reloaded.getTimeStatus(day1).watchedSecondsToday).toBe(60);

    // Next day resets counters automatically
    expect(reloaded.getTimeStatus(day2).watchedSecondsToday).toBe(0);
    expect(reloaded.getTimeStatus(day2).bonusMinutesToday).toBe(0);
    expect(reloaded.getTimeStatus(day2).remainingSecondsToday).toBe(30 * 60);

    reloaded.clearPin();
    expect(reloaded.hasPin()).toBe(false);
  });

  it('serves Schema v1 JSON over LAN HTTP without exposing PIN and handles unknown routes', async () => {
    const store = createTempStore();
    store.setPin('9999');
    let policy = applyProfilePreset(store.getPolicy(), 'WHITELIST');
    addChannelUnique(policy.approvedChannels, 'UC_LAN_TEST', 'Canale LAN');
    policy.dailyLimitMinutes = 60;
    store.setPolicy(policy);

    const server = new LanSyncServer(store);
    const status = await server.start(0); // ephemeral port

    try {
      expect(status.running).toBe(true);
      expect(status.port).toBeGreaterThan(0);

      const jsonRes = await fetch(`http://127.0.0.1:${status.port}/ambratube-parental.json`);
      expect(jsonRes.status).toBe(200);
      const rawBody = await jsonRes.text();
      expect(rawBody).not.toContain('9999');
      expect(rawBody.toLowerCase()).not.toContain('pin');

      const parsed = parsePolicyJson(rawBody);
      expect(parsed.profile).toBe('WHITELIST');
      expect(parsed.dailyLimitMinutes).toBe(60);
      expect(parsed.approvedChannels[0]?.id).toBe('UC_LAN_TEST');

      const healthRes = await fetch(`http://127.0.0.1:${status.port}/health`);
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as { status: string; schemaVersion: number };
      expect(healthJson.status).toBe('ok');
      expect(healthJson.schemaVersion).toBe(1);

      const notFoundRes = await fetch(`http://127.0.0.1:${status.port}/secret`);
      expect(notFoundRes.status).toBe(404);
    } finally {
      await server.stop();
      expect(server.getStatus().running).toBe(false);
    }
  });
});
