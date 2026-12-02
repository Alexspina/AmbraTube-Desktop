import {
  CURRENT_SCHEMA_VERSION,
  ParentalPolicy,
  addBlockedKeyword,
  addChannelUnique,
  clampHourOrDisabled,
  createDefaultPolicy,
  parseProfile,
  trimToUndefined
} from './policy.js';

/**
 * Serializes and parses Schema v1 JSON (`ambratube-parental.json`),
 * byte-for-byte compatible with AmbraTube Android TV (`ParentalPolicyJson.java`).
 * Parent PIN hashes are strictly local and never included in exported JSON.
 */
export function serializePolicyJson(policy?: ParentalPolicy | null): string {
  const src = policy ?? createDefaultPolicy();
  const payload = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    profile: parseProfile(src.profile),
    blockAgeRestricted: Boolean(src.blockAgeRestricted),
    blockShorts: Boolean(src.blockShorts),
    blockLive: Boolean(src.blockLive),
    disableSearch: Boolean(src.disableSearch),
    disableSuggestions: Boolean(src.disableSuggestions),
    useDefaultKeywordPresets: Boolean(src.useDefaultKeywordPresets),
    blockedKeywords: (src.blockedKeywords || [])
      .map((k) => trimToUndefined(k))
      .filter((k): k is string => Boolean(k)),
    approvedChannels: serializeChannels(src.approvedChannels),
    blockedChannels: serializeChannels(src.blockedChannels),
    dailyLimitMinutes: Math.max(0, Math.trunc(Number(src.dailyLimitMinutes) || 0)),
    allowedStartHour: clampHourOrDisabled(src.allowedStartHour),
    allowedEndHour: clampHourOrDisabled(src.allowedEndHour)
  };
  return JSON.stringify(payload, null, 2);
}

export function parsePolicyJson(raw: string): ParentalPolicy {
  if (!raw || !raw.trim()) {
    throw new Error('Empty parental policy JSON');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid parental policy JSON: ${(err as Error).message}`);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Root JSON value must be an object');
  }

  const root = parsed as Record<string, unknown>;
  const version = typeof root.schemaVersion === 'number' ? Math.trunc(root.schemaVersion) : 1;
  if (version < 1 || version > CURRENT_SCHEMA_VERSION) {
    throw new Error(`Unsupported schemaVersion: ${version}`);
  }

  const policy = createDefaultPolicy();
  policy.schemaVersion = version;
  policy.profile = parseProfile(typeof root.profile === 'string' ? root.profile : 'OFF');
  policy.blockAgeRestricted = root.blockAgeRestricted === true;
  policy.blockShorts = root.blockShorts === true;
  policy.blockLive = root.blockLive === true;
  policy.disableSearch = root.disableSearch === true;
  policy.disableSuggestions = root.disableSuggestions === true;
  policy.useDefaultKeywordPresets =
    typeof root.useDefaultKeywordPresets === 'boolean' ? root.useDefaultKeywordPresets : true;

  if (Array.isArray(root.blockedKeywords)) {
    for (const item of root.blockedKeywords) {
      if (typeof item === 'string') {
        addBlockedKeyword(policy, item);
      }
    }
  }

  parseChannels(root.approvedChannels, policy.approvedChannels);
  parseChannels(root.blockedChannels, policy.blockedChannels);

  policy.dailyLimitMinutes =
    typeof root.dailyLimitMinutes === 'number' && Number.isFinite(root.dailyLimitMinutes)
      ? Math.max(0, Math.trunc(root.dailyLimitMinutes))
      : 0;
  policy.allowedStartHour = clampHourOrDisabled(root.allowedStartHour);
  policy.allowedEndHour = clampHourOrDisabled(root.allowedEndHour);

  return policy;
}

function serializeChannels(entries: ParentalPolicy['approvedChannels']) {
  const result: Array<{ id?: string; name?: string }> = [];
  for (const entry of entries || []) {
    const id = trimToUndefined(entry?.id);
    const name = trimToUndefined(entry?.name);
    if (!id && !name) {
      continue;
    }
    const obj: { id?: string; name?: string } = {};
    if (id) obj.id = id;
    if (name) obj.name = name;
    result.push(obj);
  }
  return result;
}

function parseChannels(raw: unknown, target: ParentalPolicy['approvedChannels']) {
  if (!Array.isArray(raw)) {
    return;
  }
  for (const item of raw) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' ? obj.id : undefined;
      const name = typeof obj.name === 'string' ? obj.name : undefined;
      addChannelUnique(target, id, name);
    } else if (typeof item === 'string') {
      addChannelUnique(target, undefined, item);
    }
  }
}
