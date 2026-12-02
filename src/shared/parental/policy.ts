export type Profile = 'OFF' | 'TEEN' | 'KIDS' | 'WHITELIST';

export const CURRENT_SCHEMA_VERSION = 1;

export interface ChannelEntry {
  id?: string;
  name?: string;
}

export interface ParentalPolicy {
  schemaVersion: number;
  profile: Profile;
  blockAgeRestricted: boolean;
  blockShorts: boolean;
  blockLive: boolean;
  disableSearch: boolean;
  disableSuggestions: boolean;
  useDefaultKeywordPresets: boolean;
  blockedKeywords: string[];
  approvedChannels: ChannelEntry[];
  blockedChannels: ChannelEntry[];
  dailyLimitMinutes: number; // 0 = unlimited
  allowedStartHour: number;  // -1 = disabled, else 0..23
  allowedEndHour: number;    // -1 = disabled, else 0..23
}

export function trimToUndefined(value?: string | null): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseProfile(value?: string | null): Profile {
  if (!value) {
    return 'OFF';
  }
  const upper = value.trim().toUpperCase();
  if (upper === 'TEEN' || upper === 'KIDS' || upper === 'WHITELIST' || upper === 'OFF') {
    return upper;
  }
  return 'OFF';
}

export function createDefaultPolicy(): ParentalPolicy {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    profile: 'OFF',
    blockAgeRestricted: false,
    blockShorts: false,
    blockLive: false,
    disableSearch: false,
    disableSuggestions: false,
    useDefaultKeywordPresets: true,
    blockedKeywords: [],
    approvedChannels: [],
    blockedChannels: [],
    dailyLimitMinutes: 0,
    allowedStartHour: -1,
    allowedEndHour: -1
  };
}

export function clonePolicy(policy?: ParentalPolicy | null): ParentalPolicy {
  if (!policy) {
    return createDefaultPolicy();
  }
  return {
    schemaVersion: policy.schemaVersion || CURRENT_SCHEMA_VERSION,
    profile: parseProfile(policy.profile),
    blockAgeRestricted: Boolean(policy.blockAgeRestricted),
    blockShorts: Boolean(policy.blockShorts),
    blockLive: Boolean(policy.blockLive),
    disableSearch: Boolean(policy.disableSearch),
    disableSuggestions: Boolean(policy.disableSuggestions),
    useDefaultKeywordPresets:
      typeof policy.useDefaultKeywordPresets === 'boolean' ? policy.useDefaultKeywordPresets : true,
    blockedKeywords: Array.isArray(policy.blockedKeywords) ? [...policy.blockedKeywords] : [],
    approvedChannels: Array.isArray(policy.approvedChannels)
      ? policy.approvedChannels.map((c) => ({ id: trimToUndefined(c?.id), name: trimToUndefined(c?.name) }))
      : [],
    blockedChannels: Array.isArray(policy.blockedChannels)
      ? policy.blockedChannels.map((c) => ({ id: trimToUndefined(c?.id), name: trimToUndefined(c?.name) }))
      : [],
    dailyLimitMinutes: Math.max(0, Number(policy.dailyLimitMinutes) || 0),
    allowedStartHour: clampHourOrDisabled(policy.allowedStartHour),
    allowedEndHour: clampHourOrDisabled(policy.allowedEndHour)
  };
}

export function clampHourOrDisabled(hour: unknown): number {
  const n = typeof hour === 'number' ? Math.trunc(hour) : -1;
  if (!Number.isFinite(n) || n < 0 || n > 23) {
    return -1;
  }
  return n;
}

export function applyProfilePreset(policy: ParentalPolicy, targetProfile: Profile): ParentalPolicy {
  const next = clonePolicy(policy);
  next.profile = parseProfile(targetProfile);
  switch (next.profile) {
    case 'OFF':
      next.blockAgeRestricted = false;
      next.blockShorts = false;
      next.blockLive = false;
      next.disableSearch = false;
      next.disableSuggestions = false;
      break;
    case 'TEEN':
      next.blockAgeRestricted = true;
      next.blockShorts = false;
      next.blockLive = false;
      next.disableSearch = false;
      next.disableSuggestions = false;
      next.useDefaultKeywordPresets = true;
      break;
    case 'KIDS':
    case 'WHITELIST':
      next.blockAgeRestricted = true;
      next.blockShorts = true;
      next.blockLive = true;
      next.disableSearch = false;
      next.disableSuggestions = true;
      next.useDefaultKeywordPresets = true;
      break;
  }
  return next;
}

export function channelMatches(entry: ChannelEntry | null | undefined, candidateId?: string | null, candidateName?: string | null): boolean {
  if (!entry) {
    return false;
  }
  const eId = trimToUndefined(entry.id)?.toLowerCase();
  const eName = trimToUndefined(entry.name)?.toLowerCase();
  const cId = trimToUndefined(candidateId)?.toLowerCase();
  const cName = trimToUndefined(candidateName)?.toLowerCase();

  if (eId && cId && eId === cId) {
    return true;
  }
  if (eName && cName && eName === cName) {
    return true;
  }
  if (eName && cId && eName === cId) {
    return true;
  }
  if (eId && cName && eId === cName) {
    return true;
  }
  return false;
}

export function isChannelApproved(policy: ParentalPolicy, channelId?: string | null, channelName?: string | null): boolean {
  return policy.approvedChannels.some((entry) => channelMatches(entry, channelId, channelName));
}

export function isChannelBlocked(policy: ParentalPolicy, channelId?: string | null, channelName?: string | null): boolean {
  return policy.blockedChannels.some((entry) => channelMatches(entry, channelId, channelName));
}

export function addChannelUnique(list: ChannelEntry[], channelId?: string | null, channelName?: string | null): boolean {
  const id = trimToUndefined(channelId);
  const name = trimToUndefined(channelName);
  if (!id && !name) {
    return false;
  }
  const idx = list.findIndex((existing) => channelMatches(existing, id, name));
  if (idx >= 0) {
    const existing = list[idx];
    list[idx] = {
      id: trimToUndefined(existing.id) ?? id,
      name: trimToUndefined(existing.name) ?? name
    };
    return false;
  }
  list.push({ ...(id ? { id } : {}), ...(name ? { name } : {}) });
  return true;
}

export function removeChannelMatching(list: ChannelEntry[], channelId?: string | null, channelName?: string | null): boolean {
  let removed = false;
  for (let i = list.length - 1; i >= 0; i--) {
    if (channelMatches(list[i], channelId, channelName)) {
      list.splice(i, 1);
      removed = true;
    }
  }
  return removed;
}

export function addBlockedKeyword(policy: ParentalPolicy, keyword: string): boolean {
  const normalized = trimToUndefined(keyword);
  if (!normalized) {
    return false;
  }
  const lower = normalized.toLowerCase();
  if (policy.blockedKeywords.some((k) => k.trim().toLowerCase() === lower)) {
    return false;
  }
  policy.blockedKeywords.push(normalized);
  return true;
}

export function removeBlockedKeyword(policy: ParentalPolicy, keyword: string): boolean {
  const lower = trimToUndefined(keyword)?.toLowerCase();
  if (!lower) {
    return false;
  }
  const idx = policy.blockedKeywords.findIndex((k) => k.trim().toLowerCase() === lower);
  if (idx >= 0) {
    policy.blockedKeywords.splice(idx, 1);
    return true;
  }
  return false;
}
