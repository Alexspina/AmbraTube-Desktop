import React from 'react';
import { isChannelApproved, isChannelBlocked, type ChannelEntry, type ParentalPolicy } from '../../shared/parental/policy.js';
import type { VideoCard } from '../../shared/ipc.js';

interface VideoGridProps {
  items: VideoCard[];
  policy: ParentalPolicy;
  loading: boolean;
  notice?: string;
  blockedReason?: string;
  activeChannelFilterId?: string;
  onSelectChannelFilter: (channelId?: string) => void;
  onOpenVideo: (videoId: string) => void;
  onQuickApprove: (channel: ChannelEntry) => void;
  onQuickBlock: (channel: ChannelEntry) => void;
}

export const VideoGrid: React.FC<VideoGridProps> = ({
  items,
  policy,
  loading,
  notice,
  blockedReason,
  activeChannelFilterId,
  onSelectChannelFilter,
  onOpenVideo,
  onQuickApprove,
  onQuickBlock
}) => {
  return (
    <div>
      {policy.profile === 'WHITELIST' && policy.approvedChannels.length > 0 && (
        <div className="chip-row">
          <button
            className={`chip ${!activeChannelFilterId ? 'active' : ''}`}
            onClick={() => onSelectChannelFilter(undefined)}
          >
            Tutti i canali approvati ({policy.approvedChannels.length})
          </button>
          {policy.approvedChannels.map((ch, idx) => {
            const label = ch.name || ch.id || 'Canale';
            const isSelected = Boolean(ch.id && ch.id === activeChannelFilterId);
            return (
              <button
                key={`${ch.id || ch.name || idx}`}
                className={`chip ${isSelected ? 'active' : ''}`}
                disabled={!ch.id}
                onClick={() => onSelectChannelFilter(ch.id)}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {blockedReason && <div className="banner-notice banner-blocked">{blockedReason}</div>}
      {notice && <div className="banner-notice">{notice}</div>}
      {loading && <div className="banner-notice">Caricamento video in corso...</div>}

      {!loading && items.length === 0 && !blockedReason && !notice && (
        <div className="banner-notice">
          Nessun video disponibile con i filtri attivi in questo profilo.
        </div>
      )}

      <div className="video-grid">
        {items.map((video) => {
          const chEntry: ChannelEntry = { id: video.channelId, name: video.author };
          const approved = isChannelApproved(policy, video.channelId, video.author);
          const blocked = isChannelBlocked(policy, video.channelId, video.author);

          return (
            <article className="video-card" key={video.videoId}>
              <div className="thumb-wrap" onClick={() => onOpenVideo(video.videoId)}>
                <img src={video.thumbnailUrl} alt={video.title} loading="lazy" />
                {video.isLive ? (
                  <span className="duration-pill live-pill">LIVE</span>
                ) : video.durationText ? (
                  <span className="duration-pill">{video.durationText}</span>
                ) : null}
              </div>

              <div className="card-body">
                <div className="card-title" onClick={() => onOpenVideo(video.videoId)}>
                  {video.title}
                </div>
                <div className="card-meta">
                  {video.author}
                  {video.viewCountText ? ` • ${video.viewCountText}` : ''}
                </div>

                {(video.channelId || video.author) && (
                  <div className="card-actions">
                    <button
                      className="btn btn-sm"
                      onClick={() => onQuickApprove(chEntry)}
                      title="Richiede PIN genitore se impostato"
                    >
                      {approved ? '✓ Approvato' : '+ Approva'}
                    </button>
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => onQuickBlock(chEntry)}
                      title="Richiede PIN genitore se impostato"
                    >
                      {blocked ? 'Sblocca' : 'Blocca'}
                    </button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
