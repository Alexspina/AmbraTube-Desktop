import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BLOCKED_KEYWORDS,
  evaluatePlayback,
  evaluateSearch,
  evaluateTime,
  evaluateVideo,
  isHourWithinWindow
} from '../src/shared/parental/filterEngine.js';
import {
  addBlockedKeyword,
  addChannelUnique,
  applyProfilePreset,
  createDefaultPolicy,
  isChannelApproved,
  isChannelBlocked
} from '../src/shared/parental/policy.js';
import { parsePolicyJson, serializePolicyJson } from '../src/shared/parental/policyJson.js';

function dateAt(year: number, monthIndex: number, day: number, hour: number, minute = 0): Date {
  return new Date(year, monthIndex, day, hour, minute, 0, 0);
}

describe('ParentalFilterEngine (1:1 Android TV parity)', () => {
  it('allows everything in OFF profile even with limits set', () => {
    let policy = createDefaultPolicy();
    policy = applyProfilePreset(policy, 'OFF');
    policy.dailyLimitMinutes = 1;

    const decision = evaluatePlayback(
      policy,
      {
        title: 'nsfw skibidi',
        channelId: 'UCbad',
        author: 'BadChannel',
        isShorts: true,
        isLive: true,
        isAgeRestricted: true
      },
      9999,
      0,
      0,
      dateAt(2026, 11, 1, 23, 0)
    );
    expect(decision.allowed).toBe(true);
    expect(evaluateSearch(policy, 'nsfw').allowed).toBe(true);
  });

  it('blocks Shorts, Live, Age-restricted, preset & custom keywords in KIDS profile without false positives', () => {
    let policy = createDefaultPolicy();
    policy = applyProfilePreset(policy, 'KIDS');
    addBlockedKeyword(policy, 'minecraft horror');

    expect(
      evaluateVideo(policy, { title: 'Cartoons', channelId: 'UC1', author: 'KidsTV', isShorts: true }).reason
    ).toBe('SHORTS_BLOCKED');

    expect(
      evaluateVideo(policy, { title: 'Cartoons Live', channelId: 'UC1', author: 'KidsTV', isLive: true }).reason
    ).toBe('LIVE_BLOCKED');

    expect(
      evaluateVideo(policy, { title: 'Restricted', channelId: 'UC1', author: 'KidsTV', isAgeRestricted: true }).reason
    ).toBe('AGE_RESTRICTED');

    expect(
      evaluateVideo(policy, { title: 'Playing Minecraft Horror Map', channelId: 'UC1', author: 'Gamer' }).reason
    ).toBe('KEYWORD_BLOCKED');

    expect(
      evaluateVideo(policy, { title: 'Funny Skibidi compilation', channelId: 'UC2', author: 'Meme' }).reason
    ).toBe('KEYWORD_BLOCKED');

    // Benign title must not false-match short tokens like "xxx"
    expect(
      evaluateVideo(policy, { title: 'Learn Mathematics & Science for Kids', channelId: 'UC3', author: 'EduChannel' })
        .allowed
    ).toBe(true);
    expect(DEFAULT_BLOCKED_KEYWORDS.length).toBe(19);
  });

  it('enforces WHITELIST mode by channelId and case-insensitive name', () => {
    let policy = createDefaultPolicy();
    policy = applyProfilePreset(policy, 'WHITELIST');
    policy.blockShorts = false;
    addChannelUnique(policy.approvedChannels, 'UC_PEPPA_123', 'Peppa Pig Official');
    addChannelUnique(policy.approvedChannels, undefined, 'Rai Yoyo');

    expect(
      evaluateVideo(policy, { title: 'Episode 1', channelId: 'UC_PEPPA_123', author: 'Localized Name' }).allowed
    ).toBe(true);

    expect(evaluateVideo(policy, { title: 'La Pimpa', author: 'rai yoyo' }).allowed).toBe(true);

    expect(
      evaluateVideo(policy, { title: 'Random Video', channelId: 'UC_UNKNOWN', author: 'Random Creator' }).reason
    ).toBe('NOT_IN_WHITELIST');
  });

  it('blocks blacklisted channels in TEEN profile', () => {
    let policy = createDefaultPolicy();
    policy = applyProfilePreset(policy, 'TEEN');
    addChannelUnique(policy.blockedChannels, 'UC_TOXIC', 'Toxic Channel');

    expect(
      evaluateVideo(policy, { title: 'Normal looking title', channelId: 'UC_TOXIC', author: 'Toxic Channel' }).reason
    ).toBe('CHANNEL_BLOCKED');
  });

  it('evaluates search disabling and search keyword blocking', () => {
    let policy = createDefaultPolicy();
    policy = applyProfilePreset(policy, 'TEEN');
    addBlockedKeyword(policy, 'slenderman');

    expect(evaluateSearch(policy, 'scary Slenderman video').reason).toBe('SEARCH_KEYWORD_BLOCKED');
    expect(evaluateSearch(policy, 'documentario spazio').allowed).toBe(true);

    policy.disableSearch = true;
    expect(evaluateSearch(policy, 'documentario spazio').reason).toBe('SEARCH_DISABLED');
  });

  it('enforces daily limits, time windows (including wrap-around), and temporary unlock', () => {
    let policy = createDefaultPolicy();
    policy = applyProfilePreset(policy, 'KIDS');
    policy.dailyLimitMinutes = 30;
    policy.allowedStartHour = 8;
    policy.allowedEndHour = 21;

    const at10 = dateAt(2026, 11, 1, 10, 0);
    const at22 = dateAt(2026, 11, 1, 22, 0);

    expect(evaluateTime(policy, 29 * 60, 0, 0, at10).allowed).toBe(true);
    expect(evaluateTime(policy, 30 * 60, 0, 0, at10).reason).toBe('TIME_LIMIT');
    expect(evaluateTime(policy, 0, 0, 0, at22).reason).toBe('TIME_WINDOW');

    // +15m temporary unlock grants access even outside window
    expect(evaluateTime(policy, 30 * 60, 15, at22.getTime() + 15 * 60_000, at22).allowed).toBe(true);

    // Wrap-around 22..06
    expect(isHourWithinWindow(23, 22, 6)).toBe(true);
    expect(isHourWithinWindow(5, 22, 6)).toBe(true);
    expect(isHourWithinWindow(12, 22, 6)).toBe(false);
  });

  it('parses Android TV Schema v1 JSON cleanly and round-trips escaped characters', () => {
    const androidTvJson = `{
      "schemaVersion": 1,
      "profile": "WHITELIST",
      "blockAgeRestricted": true,
      "blockShorts": true,
      "blockLive": true,
      "disableSearch": false,
      "disableSuggestions": true,
      "useDefaultKeywordPresets": false,
      "blockedKeywords": [
        "casino",
        "parola \\"con\\\\virgolette\\" e più"
      ],
      "approvedChannels": [
        {"id": "UC_EDU_1", "name": "Kurzgesagt — Città"}
      ],
      "blockedChannels": [
        {"id": "UC_BAD_1", "name": "SpamTV"}
      ],
      "dailyLimitMinutes": 45,
      "allowedStartHour": 9,
      "allowedEndHour": 20
    }`;

    const parsed = parsePolicyJson(androidTvJson);
    expect(parsed.profile).toBe('WHITELIST');
    expect(parsed.dailyLimitMinutes).toBe(45);
    expect(parsed.allowedStartHour).toBe(9);
    expect(parsed.allowedEndHour).toBe(20);
    expect(parsed.useDefaultKeywordPresets).toBe(false);
    expect(parsed.blockedKeywords).toContain('parola "con\\virgolette" e più');
    expect(isChannelApproved(parsed, 'UC_EDU_1', null)).toBe(true);
    expect(isChannelApproved(parsed, null, 'Kurzgesagt — Città')).toBe(true);
    expect(isChannelBlocked(parsed, null, 'SpamTV')).toBe(true);

    const reserialized = serializePolicyJson(parsed);
    expect(reserialized.toLowerCase()).not.toContain('pin');
    const secondPass = parsePolicyJson(reserialized);
    expect(secondPass).toEqual(parsed);
  });

  it('rejects invalid JSON or unsupported future schemaVersion', () => {
    expect(() => parsePolicyJson('{broken')).toThrow();
    expect(() => parsePolicyJson('{"schemaVersion": 99}')).toThrow();
  });
});
