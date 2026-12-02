import React, { useEffect } from 'react';
import { getItalianBlockReason } from '../../shared/parental/filterEngine.js';
import { isChannelApproved, isChannelBlocked, type ChannelEntry, type ParentalPolicy } from '../../shared/parental/policy.js';
import type { OpenVideoResponse, TimeStatus, VideoCard } from '../../shared/ipc.js';

interface PlayerViewProps {
  data: OpenVideoResponse;
  policy: ParentalPolicy;
  timeStatus: TimeStatus;
  onBack: () => void;
  onOpenVideo: (videoId: string) => void;
  onTimeStatusUpdate: (status: TimeStatus) => void;
  onUnlock15Min: () => void;
  onQuickApprove: (channel: ChannelEntry) => void;
  onQuickBlock: (channel: ChannelEntry) => void;
}

export const PlayerView: React.FC<PlayerViewProps> = ({
  data,
  policy,
  timeStatus,
  onBack,
  onOpenVideo,
  onTimeStatusUpdate,
  onUnlock15Min,
  onQuickApprove,
  onQuickBlock
}) => {
  const isTimeBlocked = !timeStatus.timeDecision.allowed;
  const isBlocked = !data.allowed || isTimeBlocked;
  const blockText = isTimeBlocked
    ? getItalianBlockReason(timeStatus.timeDecision)
    : data.message || getItalianBlockReason(data.decision);

  useEffect(() => {
    if (isBlocked || !data.video) {
      return;
    }
    const timer = setInterval(async () => {
      const updated = await window.ambratube.recordWatchedSeconds(5);
      onTimeStatusUpdate(updated);
    }, 5000);
    return () => clearInterval(timer);
  }, [isBlocked, data.video?.videoId]);

  const video = data.video;
  const chEntry: ChannelEntry | null = video ? { id: video.channelId, name: video.author } : null;
  const approved = chEntry ? isChannelApproved(policy, chEntry.id, chEntry.name) : false;
  const blocked = chEntry ? isChannelBlocked(policy, chEntry.id, chEntry.name) : false;

  return (
    <div>
      <div className="field-row" style={{ marginBottom: 14 }}>
        <button className="btn" onClick={onBack}>
          ← Torna ai video
        </button>
      </div>

      <div className={policy.disableSuggestions ? '' : 'player-layout'}>
        <div>
          <div className="player-stage">
            {isBlocked || !video ? (
              <div className="player-lock-overlay">
                <h2 style={{ margin: 0, color: '#ffb300' }}>Riproduzione bloccata</h2>
                <div className="muted" style={{ fontSize: 15 }}>
                  {blockText}
                </div>
                <div className="field-row">
                  <button className="btn" onClick={onBack}>
                    Chiudi video
                  </button>
                  {(isTimeBlocked ||
                    data.decision.reason === 'TIME_LIMIT' ||
                    data.decision.reason === 'TIME_WINDOW') && (
                    <button className="btn btn-primary" onClick={onUnlock15Min}>
                      Sblocca +15 min (PIN Genitore)
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <iframe
                key={video.videoId}
                src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
                  video.videoId
                )}?autoplay=1&rel=0&modestbranding=1&iv_load_policy=3`}
                title={video.title}
                allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            )}
          </div>

          {video && (
            <div className="player-info">
              <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>{video.title}</h2>
              <div className="field-row" style={{ justifyContent: 'space-between' }}>
                <div className="muted">
                  <strong>{video.author}</strong>
                  {video.publishedText ? ` • ${video.publishedText}` : ''}
                </div>
                {chEntry && (
                  <div className="field-row">
                    <button className="btn btn-sm" onClick={() => onQuickApprove(chEntry)}>
                      {approved ? '✓ Canale Approvato' : '+ Approva canale'}
                    </button>
                    <button className="btn btn-sm btn-danger" onClick={() => onQuickBlock(chEntry)}>
                      {blocked ? 'Sblocca canale' : 'Blocca canale'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {!policy.disableSuggestions && (
          <aside className="related-panel">
            <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>Video correlati consentiti</h3>
            {data.related.length === 0 ? (
              <div className="muted">Nessun video correlato disponibile con i filtri attivi.</div>
            ) : (
              data.related.map((item: VideoCard) => (
                <div className="related-item" key={item.videoId} onClick={() => onOpenVideo(item.videoId)}>
                  <img src={item.thumbnailUrl} alt={item.title} loading="lazy" />
                  <div>
                    <div className="card-title" style={{ fontSize: 13 }}>
                      {item.title}
                    </div>
                    <div className="card-meta" style={{ marginTop: 4 }}>
                      {item.author}
                    </div>
                  </div>
                </div>
              ))
            )}
          </aside>
        )}
      </div>
    </div>
  );
};
