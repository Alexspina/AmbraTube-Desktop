import {
  ParentalPolicy,
  isChannelApproved,
  isChannelBlocked,
  trimToUndefined
} from './policy.js';

export type BlockReason =
  | 'NONE'
  | 'TIME_LIMIT'
  | 'TIME_WINDOW'
  | 'NOT_IN_WHITELIST'
  | 'CHANNEL_BLOCKED'
  | 'SHORTS_BLOCKED'
  | 'LIVE_BLOCKED'
  | 'AGE_RESTRICTED'
  | 'KEYWORD_BLOCKED'
  | 'SEARCH_DISABLED'
  | 'SEARCH_KEYWORD_BLOCKED';

export interface Decision {
  allowed: boolean;
  reason: BlockReason;
  detail?: string;
}

export interface VideoSnapshot {
  title?: string;
  channelId?: string;
  author?: string;
  isShorts?: boolean;
  isLive?: boolean;
  isAgeRestricted?: boolean;
}

export const ALLOWED_DECISION: Decision = { allowed: true, reason: 'NONE' };

/**
 * Exact 19-term IT/EN default preset list shared with AmbraTube Android TV.
 */
export const DEFAULT_BLOCKED_KEYWORDS: readonly string[] = [
  '18+',
  'nsfw',
  'porn',
  'porno',
  'xxx',
  'hentai',
  'onlyfans',
  'gore',
  'creepypasta',
  'jumpscare',
  'skibidi',
  'brainrot',
  'gambling',
  'casino',
  'scommesse',
  'droga',
  'bestemmie',
  'horror estremo',
  'prank estremo'
];

export function isHourWithinWindow(currentHour: number, startHour: number, endHour: number): boolean {
  if (startHour < endHour) {
    return currentHour >= startHour && currentHour < endHour;
  }
  // Wrap-around window (e.g., 22 -> 6)
  return currentHour >= startHour || currentHour < endHour;
}

export function evaluateTime(
  policy: ParentalPolicy,
  watchedSecondsToday: number,
  bonusMinutesToday: number,
  tempUnlockUntilMs: number,
  now: Date = new Date()
): Decision {
  if (!policy || policy.profile === 'OFF') {
    return ALLOWED_DECISION;
  }

  if (tempUnlockUntilMs > 0 && now.getTime() < tempUnlockUntilMs) {
    return ALLOWED_DECISION;
  }

  if (
    policy.allowedStartHour >= 0 &&
    policy.allowedEndHour >= 0 &&
    policy.allowedStartHour !== policy.allowedEndHour
  ) {
    const hour = now.getHours();
    if (!isHourWithinWindow(hour, policy.allowedStartHour, policy.allowedEndHour)) {
      const startStr = String(policy.allowedStartHour).padStart(2, '0');
      const endStr = String(policy.allowedEndHour).padStart(2, '0');
      return {
        allowed: false,
        reason: 'TIME_WINDOW',
        detail: `${startStr}:00-${endStr}:00`
      };
    }
  }

  if (policy.dailyLimitMinutes > 0) {
    const totalAllowedSeconds = (policy.dailyLimitMinutes + Math.max(0, bonusMinutesToday)) * 60;
    if (watchedSecondsToday >= totalAllowedSeconds) {
      return {
        allowed: false,
        reason: 'TIME_LIMIT',
        detail: String(policy.dailyLimitMinutes)
      };
    }
  }

  return ALLOWED_DECISION;
}

export function evaluateVideo(policy: ParentalPolicy, video: VideoSnapshot | null | undefined): Decision {
  if (!policy || policy.profile === 'OFF' || !video) {
    return ALLOWED_DECISION;
  }

  const hasChannelMetadata = Boolean(trimToUndefined(video.channelId) || trimToUndefined(video.author));

  if (policy.profile === 'WHITELIST') {
    if (hasChannelMetadata && !isChannelApproved(policy, video.channelId, video.author)) {
      return {
        allowed: false,
        reason: 'NOT_IN_WHITELIST',
        detail: video.author || video.channelId
      };
    }
  }

  if (hasChannelMetadata && isChannelBlocked(policy, video.channelId, video.author)) {
    return {
      allowed: false,
      reason: 'CHANNEL_BLOCKED',
      detail: video.author || video.channelId
    };
  }

  if (policy.blockAgeRestricted && video.isAgeRestricted) {
    return { allowed: false, reason: 'AGE_RESTRICTED' };
  }

  if (policy.blockShorts && video.isShorts) {
    return { allowed: false, reason: 'SHORTS_BLOCKED' };
  }

  if (policy.blockLive && video.isLive) {
    return { allowed: false, reason: 'LIVE_BLOCKED' };
  }

  const matchedKeyword = findBlockedKeyword(policy, video.title, video.author);
  if (matchedKeyword) {
    return {
      allowed: false,
      reason: 'KEYWORD_BLOCKED',
      detail: matchedKeyword
    };
  }

  return ALLOWED_DECISION;
}

export function evaluatePlayback(
  policy: ParentalPolicy,
  video: VideoSnapshot | null | undefined,
  watchedSecondsToday: number,
  bonusMinutesToday: number,
  tempUnlockUntilMs: number,
  now: Date = new Date()
): Decision {
  const timeDecision = evaluateTime(policy, watchedSecondsToday, bonusMinutesToday, tempUnlockUntilMs, now);
  if (!timeDecision.allowed) {
    return timeDecision;
  }
  return evaluateVideo(policy, video);
}

export function evaluateSearch(policy: ParentalPolicy, query: string): Decision {
  if (!policy || policy.profile === 'OFF') {
    return ALLOWED_DECISION;
  }
  if (policy.disableSearch) {
    return { allowed: false, reason: 'SEARCH_DISABLED' };
  }
  const matchedKeyword = findBlockedKeyword(policy, query);
  if (matchedKeyword) {
    return {
      allowed: false,
      reason: 'SEARCH_KEYWORD_BLOCKED',
      detail: matchedKeyword
    };
  }
  return ALLOWED_DECISION;
}

export function findBlockedKeyword(policy: ParentalPolicy, ...texts: Array<string | undefined>): string | null {
  if (!policy) {
    return null;
  }
  if (policy.useDefaultKeywordPresets) {
    const presetHit = matchAnyKeyword(DEFAULT_BLOCKED_KEYWORDS, texts);
    if (presetHit) {
      return presetHit;
    }
  }
  return matchAnyKeyword(policy.blockedKeywords, texts);
}

function matchAnyKeyword(keywords: readonly string[], texts: Array<string | undefined>): string | null {
  for (const raw of keywords) {
    const trimmed = trimToUndefined(raw);
    if (!trimmed) {
      continue;
    }
    const lower = trimmed.toLowerCase();
    for (const text of texts) {
      if (containsKeyword(text, lower)) {
        return trimmed;
      }
    }
  }
  return null;
}

export function containsKeyword(text: string | undefined, normalizedLowerKeyword: string): boolean {
  const cleanText = trimToUndefined(text);
  const cleanKw = trimToUndefined(normalizedLowerKeyword);
  if (!cleanText || !cleanKw) {
    return false;
  }
  const lowerText = cleanText.toLowerCase();
  const isSimpleWord = /^[\p{L}\p{N}]+$/u.test(cleanKw);
  if (!isSimpleWord) {
    return lowerText.includes(cleanKw);
  }
  const escaped = cleanKw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u');
  return regex.test(lowerText);
}

export function getItalianBlockReason(decision: Decision): string {
  if (decision.allowed) {
    return '';
  }
  switch (decision.reason) {
    case 'TIME_LIMIT':
      return 'AmbraTube: Limite giornaliero raggiunto';
    case 'TIME_WINDOW':
      return `AmbraTube: Fuori dalla fascia oraria consentita (${decision.detail ?? ''})`;
    case 'NOT_IN_WHITELIST':
      return 'AmbraTube: Canale non presente nei canali approvati';
    case 'CHANNEL_BLOCKED':
      return 'AmbraTube: Canale bloccato dal controllo parentale';
    case 'AGE_RESTRICTED':
      return 'AmbraTube: Video 18+ bloccato dal controllo parentale';
    case 'SHORTS_BLOCKED':
      return 'AmbraTube: Gli YouTube Shorts sono bloccati';
    case 'LIVE_BLOCKED':
      return 'AmbraTube: Le dirette Live sono bloccate';
    case 'KEYWORD_BLOCKED':
      return `AmbraTube: Bloccato dal filtro parole (${decision.detail ?? ''})`;
    case 'SEARCH_DISABLED':
      return 'AmbraTube: Ricerca disabilitata in questo profilo';
    case 'SEARCH_KEYWORD_BLOCKED':
      return 'AmbraTube: Ricerca bloccata dal filtro parole';
    default:
      return 'AmbraTube: Contenuto bloccato';
  }
}
