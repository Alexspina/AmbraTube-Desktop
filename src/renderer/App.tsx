import React, { useEffect, useState } from 'react';
import type { ChannelEntry } from '../shared/parental/policy.js';
import type { FeedResponse, OpenVideoResponse, PublicAppState, TimeStatus } from '../shared/ipc.js';
import { HeaderBar } from './components/HeaderBar.js';
import { ParentPanel } from './components/ParentPanel.js';
import { PinModal } from './components/PinModal.js';
import { PlayerView } from './components/PlayerView.js';
import { VideoGrid } from './components/VideoGrid.js';

type PinPromptAction =
  | { kind: 'openParentPanel' }
  | { kind: 'approveChannel'; channel: ChannelEntry }
  | { kind: 'blockChannel'; channel: ChannelEntry }
  | { kind: 'unlock15Min' };

export const App: React.FC = () => {
  const [appState, setAppState] = useState<PublicAppState | null>(null);
  const [feed, setFeed] = useState<FeedResponse>({ items: [] });
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [activeChannelFilterId, setActiveChannelFilterId] = useState<string | undefined>(undefined);
  const [currentSearch, setCurrentSearch] = useState<string | null>(null);
  const [openVideoData, setOpenVideoData] = useState<OpenVideoResponse | null>(null);

  const [parentPanelOpen, setParentPanelOpen] = useState(false);
  const [parentSessionPin, setParentSessionPin] = useState('');
  const [pinPrompt, setPinPrompt] = useState<PinPromptAction | null>(null);

  const loadHome = async (channelFilterId?: string) => {
    setLoadingFeed(true);
    setCurrentSearch(null);
    setOpenVideoData(null);
    setActiveChannelFilterId(channelFilterId);
    const res = await window.ambratube.getHomeFeed(channelFilterId);
    setFeed(res);
    setLoadingFeed(false);
  };

  const refreshState = async () => {
    const next = await window.ambratube.getState();
    setAppState(next);
    return next;
  };

  useEffect(() => {
    void (async () => {
      await refreshState();
      await loadHome();
    })();
  }, []);

  const handleSearch = async (query: string) => {
    setLoadingFeed(true);
    setOpenVideoData(null);
    setCurrentSearch(query);
    const res = await window.ambratube.searchVideos(query);
    setFeed(res);
    setLoadingFeed(false);
  };

  const handleOpenVideo = async (videoId: string) => {
    const res = await window.ambratube.openVideo(videoId);
    await refreshState();
    setOpenVideoData(res);
  };

  const handleTimeStatusUpdate = (timeStatus: TimeStatus) => {
    setAppState((prev) => (prev ? { ...prev, timeStatus } : prev));
  };

  const executeWithOptionalPin = async (action: PinPromptAction) => {
    if (!appState) return;
    if (!appState.hasPin) {
      if (action.kind === 'openParentPanel') {
        setParentSessionPin('');
        setParentPanelOpen(true);
      } else if (action.kind === 'approveChannel') {
        const res = await window.ambratube.toggleApproveChannel('', action.channel);
        if (res.state) setAppState(res.state);
        if (!openVideoData) await loadHome(activeChannelFilterId);
      } else if (action.kind === 'blockChannel') {
        const res = await window.ambratube.toggleBlockChannel('', action.channel);
        if (res.state) setAppState(res.state);
        if (!openVideoData) await loadHome(activeChannelFilterId);
      } else if (action.kind === 'unlock15Min') {
        const res = await window.ambratube.unlockWithPin('');
        if (res.state) setAppState(res.state);
      }
      return;
    }
    setPinPrompt(action);
  };

  const handlePinConfirm = async (pin: string): Promise<string | null> => {
    if (!pinPrompt) return null;
    if (pinPrompt.kind === 'openParentPanel') {
      const valid = await window.ambratube.verifyPin(pin);
      if (!valid) return 'PIN genitore errato';
      setParentSessionPin(pin);
      setPinPrompt(null);
      setParentPanelOpen(true);
      return null;
    }
    if (pinPrompt.kind === 'approveChannel') {
      const res = await window.ambratube.toggleApproveChannel(pin, pinPrompt.channel);
      if (!res.ok) return res.error || 'PIN genitore errato';
      if (res.state) setAppState(res.state);
      setPinPrompt(null);
      if (!openVideoData) await loadHome(activeChannelFilterId);
      return null;
    }
    if (pinPrompt.kind === 'blockChannel') {
      const res = await window.ambratube.toggleBlockChannel(pin, pinPrompt.channel);
      if (!res.ok) return res.error || 'PIN genitore errato';
      if (res.state) setAppState(res.state);
      setPinPrompt(null);
      if (!openVideoData) await loadHome(activeChannelFilterId);
      return null;
    }
    if (pinPrompt.kind === 'unlock15Min') {
      const res = await window.ambratube.unlockWithPin(pin);
      if (!res.ok) return res.error || 'PIN genitore errato';
      if (res.state) setAppState(res.state);
      setPinPrompt(null);
      return null;
    }
    return null;
  };

  if (!appState) {
    return (
      <div className="app-shell">
        <main className="main-content">
          <div className="banner-notice">Avvio di AmbraTube...</div>
        </main>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <HeaderBar
        state={appState}
        onGoHome={() => void loadHome(undefined)}
        onSearch={(q) => void handleSearch(q)}
        onOpenParentPanel={() => void executeWithOptionalPin({ kind: 'openParentPanel' })}
      />

      <main className="main-content">
        {openVideoData ? (
          <PlayerView
            data={openVideoData}
            policy={appState.policy}
            timeStatus={appState.timeStatus}
            onBack={() => {
              setOpenVideoData(null);
              if (currentSearch) void handleSearch(currentSearch);
              else void loadHome(activeChannelFilterId);
            }}
            onOpenVideo={(id) => void handleOpenVideo(id)}
            onTimeStatusUpdate={handleTimeStatusUpdate}
            onUnlock15Min={() => void executeWithOptionalPin({ kind: 'unlock15Min' })}
            onQuickApprove={(ch) => void executeWithOptionalPin({ kind: 'approveChannel', channel: ch })}
            onQuickBlock={(ch) => void executeWithOptionalPin({ kind: 'blockChannel', channel: ch })}
          />
        ) : (
          <VideoGrid
            items={feed.items}
            policy={appState.policy}
            loading={loadingFeed}
            notice={feed.notice}
            blockedReason={feed.blockedReason}
            activeChannelFilterId={activeChannelFilterId}
            onSelectChannelFilter={(id) => void loadHome(id)}
            onOpenVideo={(id) => void handleOpenVideo(id)}
            onQuickApprove={(ch) => void executeWithOptionalPin({ kind: 'approveChannel', channel: ch })}
            onQuickBlock={(ch) => void executeWithOptionalPin({ kind: 'blockChannel', channel: ch })}
          />
        )}
      </main>

      {pinPrompt && (
        <PinModal
          title="Autorizzazione Genitore"
          subtitle="Inserisci il PIN per continuare."
          onCancel={() => setPinPrompt(null)}
          onConfirm={handlePinConfirm}
        />
      )}

      {parentPanelOpen && (
        <ParentPanel
          state={appState}
          sessionPin={parentSessionPin}
          onStateChanged={(next) => setAppState(next)}
          onClose={() => {
            setParentPanelOpen(false);
            if (!openVideoData) {
              if (currentSearch) void handleSearch(currentSearch);
              else void loadHome(activeChannelFilterId);
            }
          }}
        />
      )}
    </div>
  );
};
