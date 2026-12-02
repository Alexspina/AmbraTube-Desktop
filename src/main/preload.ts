import { contextBridge, ipcRenderer } from 'electron';
import type { AmbraTubeApi } from '../shared/ipc.js';

const api: AmbraTubeApi = {
  getState: () => ipcRenderer.invoke('app:getState'),
  getHomeFeed: (channelFilterId?: string) => ipcRenderer.invoke('yt:home', channelFilterId),
  searchVideos: (query: string) => ipcRenderer.invoke('yt:search', query),
  openVideo: (videoId: string) => ipcRenderer.invoke('yt:openVideo', videoId),
  recordWatchedSeconds: (deltaSeconds: number) => ipcRenderer.invoke('time:recordSeconds', deltaSeconds),
  unlockWithPin: (pin: string) => ipcRenderer.invoke('time:unlockWithPin', pin),

  verifyPin: (pin: string) => ipcRenderer.invoke('parent:verifyPin', pin),
  setPin: (currentPin: string, newPin: string) => ipcRenderer.invoke('parent:setPin', currentPin, newPin),
  clearPin: (currentPin: string) => ipcRenderer.invoke('parent:clearPin', currentPin),
  setProfile: (pin: string, profile) => ipcRenderer.invoke('parent:setProfile', pin, profile),
  updatePolicy: (pin: string, policy) => ipcRenderer.invoke('parent:updatePolicy', pin, policy),
  toggleApproveChannel: (pin: string, channel) => ipcRenderer.invoke('parent:toggleApproveChannel', pin, channel),
  toggleBlockChannel: (pin: string, channel) => ipcRenderer.invoke('parent:toggleBlockChannel', pin, channel),
  searchChannels: (pin: string, query: string) => ipcRenderer.invoke('parent:searchChannels', pin, query),
  resetToday: (pin: string) => ipcRenderer.invoke('parent:resetToday', pin),
  grant15Min: (pin: string) => ipcRenderer.invoke('parent:grant15Min', pin),
  exportJson: (pin: string) => ipcRenderer.invoke('parent:exportJson', pin),
  importJson: (pin: string) => ipcRenderer.invoke('parent:importJson', pin),
  setRemoteSync: (pin: string, url: string, autoSyncOnStartup: boolean) =>
    ipcRenderer.invoke('parent:setRemoteSync', pin, url, autoSyncOnStartup),
  syncRemoteNow: (pin: string) => ipcRenderer.invoke('parent:syncRemoteNow', pin),
  setLanServer: (pin: string, enabled: boolean, port?: number) =>
    ipcRenderer.invoke('parent:setLanServer', pin, enabled, port)
};

contextBridge.exposeInMainWorld('ambratube', api);
