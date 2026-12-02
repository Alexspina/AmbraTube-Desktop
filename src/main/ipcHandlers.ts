import fs from 'node:fs/promises';
import { BrowserWindow, dialog, ipcMain } from 'electron';
import {
  addChannelUnique,
  applyProfilePreset,
  isChannelApproved,
  isChannelBlocked,
  removeChannelMatching,
  type ChannelEntry,
  type ParentalPolicy,
  type Profile
} from '../shared/parental/policy.js';
import { parsePolicyJson, serializePolicyJson } from '../shared/parental/policyJson.js';
import type { ActionResult, PublicAppState } from '../shared/ipc.js';
import type { LanSyncServer } from './lanSyncServer.js';
import type { ParentalStore } from './storage.js';
import type { YouTubeService } from './youtubeService.js';

export function buildPublicState(store: ParentalStore, lanServer: LanSyncServer): PublicAppState {
  return {
    policy: store.getPolicy(),
    hasPin: store.hasPin(),
    timeStatus: store.getTimeStatus(),
    remoteConfigUrl: store.getRemoteConfigUrl(),
    autoSyncOnStartup: store.isAutoSyncOnStartup(),
    lanServer: lanServer.getStatus()
  };
}

export async function syncPolicyFromRemoteUrl(store: ParentalStore, url: string): Promise<ParentalPolicy> {
  const clean = url.trim();
  if (!clean) {
    throw new Error('URL remoto vuoto');
  }
  const res = await fetch(clean);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const raw = await res.text();
  const parsed = parsePolicyJson(raw);
  return store.setPolicy(parsed);
}

export function registerIpcHandlers(
  store: ParentalStore,
  yt: YouTubeService,
  lanServer: LanSyncServer,
  getMainWindow: () => BrowserWindow | null
): void {
  const requirePin = (pin: string): ActionResult | null => {
    if (!store.verifyPin(pin)) {
      return { ok: false, error: 'PIN genitore errato' };
    }
    return null;
  };

  ipcMain.handle('app:getState', () => buildPublicState(store, lanServer));

  ipcMain.handle('yt:home', (_e, channelFilterId?: string) =>
    yt.getHomeFeed(store.getPolicy(), channelFilterId)
  );

  ipcMain.handle('yt:search', (_e, query: string) =>
    yt.searchVideos(store.getPolicy(), query || '')
  );

  ipcMain.handle('yt:openVideo', (_e, videoId: string) =>
    yt.openVideo(store, videoId)
  );

  ipcMain.handle('time:recordSeconds', (_e, deltaSeconds: number) =>
    store.addWatchedSeconds(deltaSeconds)
  );

  ipcMain.handle('time:unlockWithPin', (_e, pin: string): ActionResult => {
    const denied = requirePin(pin);
    if (denied) return denied;
    store.addBonusMinutes(15);
    return { ok: true, state: buildPublicState(store, lanServer) };
  });

  ipcMain.handle('parent:verifyPin', (_e, pin: string) => store.verifyPin(pin));

  ipcMain.handle('parent:setPin', (_e, currentPin: string, newPin: string): ActionResult => {
    const denied = requirePin(currentPin);
    if (denied) return denied;
    if (!newPin || newPin.trim().length < 4) {
      return { ok: false, error: 'Il PIN deve avere almeno 4 caratteri' };
    }
    store.setPin(newPin);
    return { ok: true, state: buildPublicState(store, lanServer) };
  });

  ipcMain.handle('parent:clearPin', (_e, currentPin: string): ActionResult => {
    const denied = requirePin(currentPin);
    if (denied) return denied;
    store.clearPin();
    return { ok: true, state: buildPublicState(store, lanServer) };
  });

  ipcMain.handle('parent:setProfile', (_e, pin: string, profile: Profile): ActionResult => {
    const denied = requirePin(pin);
    if (denied) return denied;
    const next = applyProfilePreset(store.getPolicy(), profile);
    store.setPolicy(next);
    return { ok: true, state: buildPublicState(store, lanServer) };
  });

  ipcMain.handle('parent:updatePolicy', (_e, pin: string, policy: ParentalPolicy): ActionResult => {
    const denied = requirePin(pin);
    if (denied) return denied;
    store.setPolicy(policy);
    return { ok: true, state: buildPublicState(store, lanServer) };
  });

  ipcMain.handle('parent:toggleApproveChannel', (_e, pin: string, channel: ChannelEntry): ActionResult => {
    const denied = requirePin(pin);
    if (denied) return denied;
    const policy = store.getPolicy();
    if (isChannelApproved(policy, channel.id, channel.name)) {
      removeChannelMatching(policy.approvedChannels, channel.id, channel.name);
    } else {
      addChannelUnique(policy.approvedChannels, channel.id, channel.name);
    }
    store.setPolicy(policy);
    return { ok: true, state: buildPublicState(store, lanServer) };
  });

  ipcMain.handle('parent:toggleBlockChannel', (_e, pin: string, channel: ChannelEntry): ActionResult => {
    const denied = requirePin(pin);
    if (denied) return denied;
    const policy = store.getPolicy();
    if (isChannelBlocked(policy, channel.id, channel.name)) {
      removeChannelMatching(policy.blockedChannels, channel.id, channel.name);
    } else {
      addChannelUnique(policy.blockedChannels, channel.id, channel.name);
    }
    store.setPolicy(policy);
    return { ok: true, state: buildPublicState(store, lanServer) };
  });

  ipcMain.handle('parent:searchChannels', async (_e, pin: string, query: string) => {
    const denied = requirePin(pin);
    if (denied) return { ok: false, items: [], error: denied.error };
    try {
      const items = await yt.searchChannels(query);
      return { ok: true, items };
    } catch (err) {
      return { ok: false, items: [], error: (err as Error).message };
    }
  });

  ipcMain.handle('parent:resetToday', (_e, pin: string): ActionResult => {
    const denied = requirePin(pin);
    if (denied) return denied;
    store.resetWatchTimeToday();
    return { ok: true, state: buildPublicState(store, lanServer) };
  });

  ipcMain.handle('parent:grant15Min', (_e, pin: string): ActionResult => {
    const denied = requirePin(pin);
    if (denied) return denied;
    store.addBonusMinutes(15);
    return { ok: true, state: buildPublicState(store, lanServer) };
  });

  ipcMain.handle('parent:exportJson', async (_e, pin: string): Promise<ActionResult> => {
    const denied = requirePin(pin);
    if (denied) return denied;
    const win = getMainWindow();
    const res = await dialog.showSaveDialog(win ?? undefined!, {
      title: 'Esporta regole AmbraTube',
      defaultPath: 'ambratube-parental.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePath) {
      return { ok: false, error: 'Operazione annullata' };
    }
    await fs.writeFile(res.filePath, serializePolicyJson(store.getPolicy()), 'utf8');
    return { ok: true, filePath: res.filePath, state: buildPublicState(store, lanServer) };
  });

  ipcMain.handle('parent:importJson', async (_e, pin: string): Promise<ActionResult> => {
    const denied = requirePin(pin);
    if (denied) return denied;
    const win = getMainWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Importa regole AmbraTube',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { ok: false, error: 'Operazione annullata' };
    }
    try {
      const raw = await fs.readFile(res.filePaths[0], 'utf8');
      const parsed = parsePolicyJson(raw);
      store.setPolicy(parsed);
      return { ok: true, filePath: res.filePaths[0], state: buildPublicState(store, lanServer) };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle(
    'parent:setRemoteSync',
    (_e, pin: string, url: string, autoSyncOnStartup: boolean): ActionResult => {
      const denied = requirePin(pin);
      if (denied) return denied;
      store.setRemoteSync(url, autoSyncOnStartup);
      return { ok: true, state: buildPublicState(store, lanServer) };
    }
  );

  ipcMain.handle('parent:syncRemoteNow', async (_e, pin: string): Promise<ActionResult> => {
    const denied = requirePin(pin);
    if (denied) return denied;
    try {
      await syncPolicyFromRemoteUrl(store, store.getRemoteConfigUrl());
      return { ok: true, state: buildPublicState(store, lanServer) };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle(
    'parent:setLanServer',
    async (_e, pin: string, enabled: boolean, port?: number): Promise<ActionResult> => {
      const denied = requirePin(pin);
      if (denied) return denied;
      store.setLanServerConfig(enabled, port);
      if (enabled) {
        await lanServer.start(store.getLanServerPort());
      } else {
        await lanServer.stop();
      }
      return { ok: true, state: buildPublicState(store, lanServer) };
    }
  );
}
