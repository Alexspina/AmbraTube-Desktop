import { Innertube } from 'youtubei.js';
import {
  ALLOWED_DECISION,
  evaluatePlayback,
  evaluateSearch,
  evaluateTime,
  evaluateVideo,
  getItalianBlockReason
} from '../shared/parental/filterEngine.js';
import type { ChannelEntry, ParentalPolicy } from '../shared/parental/policy.js';
import type { ChannelSearchResult, FeedResponse, OpenVideoResponse, VideoCard } from '../shared/ipc.js';
import type { ParentalStore } from './storage.js';

let innertubePromise: Promise<Innertube> | null = null;

async function getYt(): Promise<Innertube> {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      retrieve_player: false,
      lang: 'it',
      location: 'IT'
    }).catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
}

export class YouTubeService {
  async getHomeFeed(policy: ParentalPolicy, channelFilterId?: string): Promise<FeedResponse> {
    if (policy.profile === 'WHITELIST') {
      return this.getWhitelistFeed(policy, channelFilterId);
    }

    try {
      const yt = await getYt();
      let rawVideos: unknown[] = [];

      try {
        const home = await yt.getHomeFeed();
        rawVideos = home.videos ?? [];
      } catch {
        rawVideos = [];
      }

      if (rawVideos.length === 0) {
        const fallbackQuery =
          policy.profile === 'KIDS'
            ? 'cartoni animati scienza documentari bambini'
            : 'documentari scienza tecnologia musica';
        const search = await yt.search(fallbackQuery, { type: 'video' });
        rawVideos = search.videos ?? [];
      }

      const items = dedupeAndFilter(rawVideos, policy);
      return { items };
    } catch (err) {
      return {
        items: [],
        notice: `Impossibile caricare il feed YouTube: ${(err as Error).message}`
      };
    }
  }

  private async getWhitelistFeed(policy: ParentalPolicy, channelFilterId?: string): Promise<FeedResponse> {
    const approved = policy.approvedChannels;
    if (approved.length === 0) {
      return {
        items: [],
        notice: 'Nessun canale approvato nella Whitelist. Apri il Controllo Parentale per approvare i canali.'
      };
    }

    const targets = channelFilterId
      ? approved.filter((c) => c.id?.toLowerCase() === channelFilterId.toLowerCase())
      : approved;

    const results = await Promise.all(
      targets.map(async (entry) => {
        const channelId = await this.resolveChannelId(entry);
        if (!channelId) {
          return [] as VideoCard[];
        }
        return this.fetchChannelRss(channelId, entry.name);
      })
    );

    const merged = new Map<string, { card: VideoCard; publishedMs: number }>();
    for (const batch of results) {
      for (const card of batch) {
        const decision = evaluateVideo(policy, card);
        if (!decision.allowed) {
          continue;
        }
        const existing = merged.get(card.videoId);
        const pubMs = card.publishedText ? Date.parse(card.publishedText) || 0 : 0;
        if (!existing || pubMs > existing.publishedMs) {
          merged.set(card.videoId, { card, publishedMs: pubMs });
        }
      }
    }

    const items = Array.from(merged.values())
      .sort((a, b) => b.publishedMs - a.publishedMs)
      .map((entry) => entry.card);

    return { items };
  }

  private async resolveChannelId(entry: ChannelEntry): Promise<string | null> {
    if (entry.id && /^UC[A-Za-z0-9_-]{10,}$/.test(entry.id.trim())) {
      return entry.id.trim();
    }
    if (!entry.name) {
      return null;
    }
    try {
      const channels = await this.searchChannels(entry.name);
      return channels[0]?.channelId ?? null;
    } catch {
      return null;
    }
  }

  private async fetchChannelRss(channelId: string, fallbackAuthor?: string): Promise<VideoCard[]> {
    try {
      const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
      const res = await fetch(url);
      if (!res.ok) {
        return [];
      }
      const xml = await res.text();
      return parseYoutubeRssXml(xml, channelId, fallbackAuthor);
    } catch {
      return [];
    }
  }

  async searchVideos(policy: ParentalPolicy, query: string): Promise<FeedResponse> {
    const decision = evaluateSearch(policy, query);
    if (!decision.allowed) {
      return {
        items: [],
        blockedReason: getItalianBlockReason(decision)
      };
    }

    try {
      const yt = await getYt();
      const search = await yt.search(query.trim(), { type: 'video' });
      const items = dedupeAndFilter(search.videos ?? [], policy);
      return { items };
    } catch (err) {
      return {
        items: [],
        notice: `Errore durante la ricerca: ${(err as Error).message}`
      };
    }
  }

  async searchChannels(query: string): Promise<ChannelSearchResult[]> {
    const clean = query.trim();
    if (!clean) {
      return [];
    }
    const yt = await getYt();
    const res = await yt.search(clean, { type: 'channel' });
    const out: ChannelSearchResult[] = [];
    const seen = new Set<string>();

    for (const raw of res.channels ?? []) {
      const ch = raw as Record<string, any>;
      const id: string | undefined = ch.id || ch.author?.id || ch.endpoint?.payload?.browseId;
      const name: string | undefined =
        readText(ch.author?.name) || readText(ch.title) || readText(ch.name);
      if (!id || !name || seen.has(id)) {
        continue;
      }
      seen.add(id);
      const thumbs = ch.author?.thumbnails || ch.thumbnails;
      const thumbUrl = Array.isArray(thumbs) && thumbs.length > 0 ? normalizeUrl(thumbs[0]?.url) : undefined;
      out.push({
        channelId: id,
        name,
        thumbnailUrl: thumbUrl,
        subscriberCount: readText(ch.subscriber_count) || readText(ch.video_count)
      });
    }
    return out.slice(0, 12);
  }

  async openVideo(store: ParentalStore, videoId: string): Promise<OpenVideoResponse> {
    const policy = store.getPolicy();
    const timeStatus = store.getTimeStatus();
    if (!timeStatus.timeDecision.allowed) {
      return {
        allowed: false,
        decision: timeStatus.timeDecision,
        message: getItalianBlockReason(timeStatus.timeDecision),
        related: []
      };
    }

    try {
      const yt = await getYt();
      let info;
      if (policy.disableSuggestions) {
        info = await yt.getBasicInfo(videoId);
      } else {
        try {
          info = await yt.getInfo(videoId);
        } catch {
          info = await yt.getBasicInfo(videoId);
        }
      }

      const b = info.basic_info;
      const playStatus = (info as any).playability_status?.status;
      const playReason = String((info as any).playability_status?.reason ?? '');
      const isAgeRestricted =
        b.is_family_safe === false ||
        playStatus === 'LOGIN_REQUIRED' ||
        /age|età|18\+/i.test(playReason);

      const durationSeconds = typeof b.duration === 'number' ? b.duration : undefined;
      const canonical = b.url_canonical || '';
      const isShorts =
        canonical.includes('/shorts/') ||
        (typeof durationSeconds === 'number' && durationSeconds > 0 && durationSeconds <= 60 && /#shorts/i.test(b.title || ''));

      const card: VideoCard = {
        videoId: b.id || videoId,
        title: b.title || 'Video',
        channelId: b.channel?.id || b.channel_id,
        author: b.channel?.name || b.author || 'Canale sconosciuto',
        thumbnailUrl:
          (b.thumbnail && b.thumbnail[0]?.url) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        durationText: formatDuration(durationSeconds),
        durationSeconds,
        publishedText: b.publish_date || b.upload_date || undefined,
        isLive: Boolean(b.is_live || b.is_live_content),
        isShorts,
        isAgeRestricted
      };

      const latestTime = store.getTimeStatus();
      const decision = evaluatePlayback(
        policy,
        card,
        latestTime.watchedSecondsToday,
        latestTime.bonusMinutesToday,
        0,
        new Date()
      );
      const effectiveDecision = !latestTime.timeDecision.allowed ? latestTime.timeDecision : decision;

      if (!effectiveDecision.allowed) {
        return {
          allowed: false,
          decision: effectiveDecision,
          message: getItalianBlockReason(effectiveDecision),
          related: []
        };
      }

      const watchNext = !policy.disableSuggestions ? ((info as any).watch_next_feed ?? []) : [];
      const related = dedupeAndFilter(watchNext, policy).filter((v) => v.videoId !== card.videoId);

      return {
        allowed: true,
        decision: ALLOWED_DECISION,
        video: {
          ...card,
          description: b.short_description || ''
        },
        related: related.slice(0, 20)
      };
    } catch (err) {
      // Fall back to direct time check if InnerTube basic info temporarily fails
      const nowTime = evaluateTime(policy, timeStatus.watchedSecondsToday, timeStatus.bonusMinutesToday, 0, new Date());
      if (!nowTime.allowed) {
        return {
          allowed: false,
          decision: nowTime,
          message: getItalianBlockReason(nowTime),
          related: []
        };
      }
      return {
        allowed: false,
        decision: { allowed: false, reason: 'NONE' },
        message: `Impossibile verificare i metadati del video (bloccato per sicurezza): ${(err as Error).message}`,
        related: []
      };
    }
  }
}

function dedupeAndFilter(rawNodes: unknown[], policy: ParentalPolicy): VideoCard[] {
  const seen = new Set<string>();
  const out: VideoCard[] = [];
  for (const raw of rawNodes) {
    const card = normalizeVideoNode(raw);
    if (!card || seen.has(card.videoId)) {
      continue;
    }
    seen.add(card.videoId);
    const decision = evaluateVideo(policy, card);
    if (decision.allowed) {
      out.push(card);
    }
  }
  return out;
}

function normalizeVideoNode(raw: unknown): VideoCard | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const n = raw as Record<string, any>;
  const typeName = String(n.type || n.constructor?.name || '');

  // ShortsLockupView or ReelItem
  if (typeName.includes('Shorts') || typeName.includes('Reel')) {
    const id = n.on_tap_endpoint?.payload?.videoId || n.id || n.video_id;
    const title = readText(n.overlay_metadata?.primary_text) || readText(n.headline) || readText(n.title) || 'Short';
    if (!id) return null;
    const thumb = extractThumb(n.thumbnail || n.thumbnails) || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    return {
      videoId: id,
      title,
      author: readText(n.author?.name) || '',
      channelId: n.author?.id,
      thumbnailUrl: thumb,
      isLive: false,
      isShorts: true
    };
  }

  // LockupView (newer InnerTube layout)
  if (typeName === 'LockupView' || (n.content_id && n.metadata)) {
    const id = n.content_id;
    if (!id || n.content_type === 'PLAYLIST') return null;
    const title = readText(n.metadata?.title) || '';
    if (!title) return null;
    const rows = n.metadata?.metadata?.metadata_rows ?? [];
    const firstParts = rows[0]?.metadata_parts ?? [];
    const author = readText(firstParts[0]?.text) || 'YouTube';
    const thumb =
      extractThumb(n.content_image?.image) ||
      extractThumb(n.content_image?.primary_thumbnail?.image) ||
      `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    const isLive = JSON.stringify(n.content_image?.overlays || []).toUpperCase().includes('LIVE');
    return {
      videoId: id,
      title,
      author,
      thumbnailUrl: thumb,
      isLive,
      isShorts: false
    };
  }

  const videoId: string | undefined = n.id || n.video_id;
  const title = readText(n.title);
  if (!videoId || !title) {
    return null;
  }

  const author = readText(n.author?.name) || readText(n.short_byline) || 'YouTube';
  const channelId: string | undefined = n.author?.id || n.channel_id;
  const durationSec: number | undefined =
    typeof n.duration?.seconds === 'number' ? n.duration.seconds : undefined;
  const durationText = readText(n.duration?.text) || formatDuration(durationSec);
  const url: string = n.endpoint?.metadata?.url || '';
  const badgesText = Array.isArray(n.badges) ? n.badges.map((b: any) => readText(b?.label) || '').join(' ') : '';

  const isLive = Boolean(n.is_live || /LIVE|DAL VIVO/i.test(badgesText) || /^LIVE$/i.test(durationText || ''));
  const isShorts = Boolean(
    n.is_short ||
      url.includes('/shorts/') ||
      /SHORTS/i.test(badgesText)
  );

  return {
    videoId,
    title,
    channelId,
    author,
    thumbnailUrl: extractThumb(n.thumbnails) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    durationText,
    durationSeconds: durationSec,
    publishedText: readText(n.published),
    viewCountText: readText(n.short_view_count) || readText(n.view_count),
    isLive,
    isShorts
  };
}

function parseYoutubeRssXml(xml: string, channelId: string, fallbackAuthor?: string): VideoCard[] {
  const feedAuthorMatch = xml.match(/<author>\s*<name>([^<]+)<\/name>/);
  const feedAuthor = feedAuthorMatch ? decodeXmlEntities(feedAuthorMatch[1]) : fallbackAuthor || 'Canale';

  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
  const cards: VideoCard[] = [];

  for (const entry of entries) {
    const idMatch = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
    const titleMatch = entry.match(/<title>([^<]+)<\/title>/);
    if (!idMatch || !titleMatch) continue;

    const videoId = idMatch[1].trim();
    const title = decodeXmlEntities(titleMatch[1]);
    const chMatch = entry.match(/<yt:channelId>([^<]+)<\/yt:channelId>/);
    const pubMatch = entry.match(/<published>([^<]+)<\/published>/);
    const thumbMatch = entry.match(/<media:thumbnail[^>]+url="([^"]+)"/);
    const linkMatch = entry.match(/<link[^>]+href="([^"]+)"/);
    const isShorts = Boolean(linkMatch && linkMatch[1].includes('/shorts/'));

    cards.push({
      videoId,
      title,
      channelId: chMatch ? chMatch[1].trim() : channelId,
      author: feedAuthor,
      thumbnailUrl: thumbMatch ? thumbMatch[1] : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      publishedText: pubMatch ? pubMatch[1].trim() : undefined,
      isLive: false,
      isShorts
    });
  }
  return cards;
}

function readText(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.text === 'string') return obj.text.trim();
    if (typeof (obj as { toString?: () => string }).toString === 'function') {
      const s = String(obj);
      return s === '[object Object]' ? '' : s.trim();
    }
  }
  return '';
}

function extractThumb(thumbs: unknown): string | undefined {
  if (!Array.isArray(thumbs) || thumbs.length === 0) {
    return undefined;
  }
  const best = thumbs[0] as { url?: string };
  return normalizeUrl(best?.url);
}

function normalizeUrl(url?: string): string | undefined {
  if (!url) return undefined;
  return url.startsWith('//') ? `https:${url}` : url;
}

function formatDuration(seconds?: number): string | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return undefined;
  }
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}
