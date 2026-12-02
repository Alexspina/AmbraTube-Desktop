import React, { useState } from 'react';
import type { PublicAppState } from '../../shared/ipc.js';
import type { Profile } from '../../shared/parental/policy.js';

interface HeaderBarProps {
  state: PublicAppState;
  onGoHome: () => void;
  onSearch: (query: string) => void;
  onOpenParentPanel: () => void;
}

const PROFILE_LABELS: Record<Profile, string> = {
  OFF: 'Libero',
  TEEN: 'Ragazzi',
  KIDS: 'Bambini',
  WHITELIST: 'Solo Whitelist'
};

export const HeaderBar: React.FC<HeaderBarProps> = ({
  state,
  onGoHome,
  onSearch,
  onOpenParentPanel
}) => {
  const [query, setQuery] = useState('');
  const { policy, timeStatus } = state;

  const formatTimeBadge = () => {
    if (policy.profile === 'OFF') {
      return 'Nessun limite';
    }
    if (timeStatus.remainingSecondsToday < 0) {
      const watchedMin = Math.floor(timeStatus.watchedSecondsToday / 60);
      return `${watchedMin}m visti oggi`;
    }
    const remMin = Math.ceil(timeStatus.remainingSecondsToday / 60);
    return `${remMin}m rimasti`;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || policy.disableSearch) {
      return;
    }
    onSearch(query.trim());
  };

  return (
    <header className="header-bar">
      <div className="brand" onClick={onGoHome} title="Torna alla Home">
        <img src="./icon.png" alt="AmbraTube" />
        <div className="brand-title">
          <span>Ambra</span>Tube
        </div>
      </div>

      <form className="search-form" onSubmit={handleSubmit}>
        <input
          className="search-input"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          disabled={policy.disableSearch}
          placeholder={
            policy.disableSearch
              ? 'Ricerca disabilitata in questo profilo'
              : 'Cerca video su AmbraTube...'
          }
        />
        <button className="btn" type="submit" disabled={policy.disableSearch || !query.trim()}>
          Cerca
        </button>
      </form>

      <div className="header-actions">
        <span className="badge badge-amber">Profilo: {PROFILE_LABELS[policy.profile]}</span>
        <span className={`badge ${timeStatus.timeDecision.allowed ? '' : 'badge-danger'}`}>
          {formatTimeBadge()}
        </span>
        <button className="btn btn-primary" onClick={onOpenParentPanel}>
          Controllo Parentale
        </button>
      </div>
    </header>
  );
};
