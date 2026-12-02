import type { Decision } from './parental/filterEngine.js';
import type { ChannelEntry, ParentalPolicy, Profile } from './parental/policy.js';

export interface VideoCard {
  videoId: string;
  title: string;
  channelId?: string;
  author: string;
  thumbnailUrl: string;
  durationText?: string;
  durationSeconds?: number;
  publishedText?: string;
  viewCountText?: string;
  isLive: boolean;
  isShorts: boolean;
  isAgeRestricted?: boolean;
}

export interface ChannelSearchResult {
  channelId: string;
  name: string;
  thumbnailUrl?: string;
  subscriberCount?: string;
}

export interface TimeStatus {
  watchedSecondsToday: number;
  bonusMinutesToday: number;
  dailyLimitMinutes: number;
  remainingSecondsToday: number; // -1 if unlimited
  timeDecision: Decision;
}

export interface LanServerStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  urls: string[];
  error?: string;
}

export interface PublicAppState {
  policy: ParentalPolicy;
  hasPin: boolean;
  timeStatus: TimeStatus;
  remoteConfigUrl: string;
  autoSyncOnStartup: boolean;
  lanServer: LanServerStatus;
}

export interface FeedResponse {
  items: VideoCard[];
  blockedReason?: string;
  notice?: string;
}

export interface OpenVideoResponse {
  allowed: boolean;
  decision: Decision;
  message?: string;
  video?: VideoCard & { description?: string };
  related: VideoCard[];
}

export interface ActionResult {
  ok: boolean;
  error?: string;
  state?: PublicAppState;
  filePath?: string;
}

export interface AmbraTubeApi {
  getState: () => Promise<PublicAppState>;
  getHomeFeed: (channelFilterId?: string) => Promise<FeedResponse>;
  searchVideos: (query: string) => Promise<FeedResponse>;
  openVideo: (videoId: string) => Promise<OpenVideoResponse>;
  recordWatchedSeconds: (deltaSeconds: number) => Promise<TimeStatus>;
  unlockWithPin: (pin: string) => Promise<ActionResult>;

  verifyPin: (pin: string) => Promise<boolean>;
  setPin: (currentPin: string, newPin: string) => Promise<ActionResult>;
  clearPin: (currentPin: string) => Promise<ActionResult>;
  setProfile: (pin: string, profile: Profile) => Promise<ActionResult>;
  updatePolicy: (pin: string, policy: ParentalPolicy) => Promise<ActionResult>;
  toggleApproveChannel: (pin: string, channel: ChannelEntry) => Promise<ActionResult>;
  toggleBlockChannel: (pin: string, channel: ChannelEntry) => Promise<ActionResult>;
  searchChannels: (pin: string, query: string) => Promise<{ ok: boolean; items: ChannelSearchResult[]; error?: string }>;
  resetToday: (pin: string) => Promise<ActionResult>;
  grant15Min: (pin: string) => Promise<ActionResult>;
  exportJson: (pin: string) => Promise<ActionResult>;
  importJson: (pin: string) => Promise<ActionResult>;
  setRemoteSync: (pin: string, url: string, autoSyncOnStartup: boolean) => Promise<ActionResult>;
  syncRemoteNow: (pin: string) => Promise<ActionResult>;
  setLanServer: (pin: string, enabled: boolean, port?: number) => Promise<ActionResult>;
}

declare global {
  interface Window {
    ambratube: AmbraTubeApi;
  }
}
