import React, { useState } from 'react';
import { DEFAULT_BLOCKED_KEYWORDS } from '../../shared/parental/filterEngine.js';
import {
  addBlockedKeyword,
  addChannelUnique,
  clonePolicy,
  removeBlockedKeyword,
  removeChannelMatching,
  type ParentalPolicy,
  type Profile
} from '../../shared/parental/policy.js';
import type { ActionResult, ChannelSearchResult, PublicAppState } from '../../shared/ipc.js';

interface ParentPanelProps {
  state: PublicAppState;
  sessionPin: string;
  onStateChanged: (nextState: PublicAppState) => void;
  onClose: () => void;
}

type TabId = 'profile' | 'channels' | 'keywords' | 'time' | 'sync';

const PROFILE_CARDS: Array<{ id: Profile; title: string; desc: string }> = [
  { id: 'OFF', title: 'Libero', desc: 'Nessun filtro attivo (modalità adulto).' },
  { id: 'TEEN', title: 'Ragazzi (Moderato)', desc: 'Blocca 18+, blacklist canali e parole chiave.' },
  { id: 'KIDS', title: 'Bambini (Stretto)', desc: 'Blocca 18+, Shorts, Live, suggerimenti e parole.' },
  { id: 'WHITELIST', title: 'Solo Canali Approvati', desc: 'Visibili solo i canali approvati nella whitelist.' }
];

const DAILY_LIMITS = [0, 15, 30, 45, 60, 90, 120];

export const ParentPanel: React.FC<ParentPanelProps> = ({
  state,
  sessionPin,
  onStateChanged,
  onClose
}) => {
  const [tab, setTab] = useState<TabId>('profile');
  const [activePin, setActivePin] = useState(sessionPin);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // PIN inputs
  const [newPin, setNewPin] = useState('');

  // Channel search & manual add
  const [channelQuery, setChannelQuery] = useState('');
  const [channelResults, setChannelResults] = useState<ChannelSearchResult[]>([]);
  const [searchingChannels, setSearchingChannels] = useState(false);
  const [manualApproved, setManualApproved] = useState('');
  const [manualBlocked, setManualBlocked] = useState('');

  // Keywords
  const [newKeyword, setNewKeyword] = useState('');

  // Remote sync & LAN
  const [remoteUrl, setRemoteUrl] = useState(state.remoteConfigUrl);
  const [autoSync, setAutoSync] = useState(state.autoSyncOnStartup);
  const [lanPort, setLanPort] = useState(String(state.lanServer.port || 8765));

  const policy = state.policy;

  const applyAction = async (promise: Promise<ActionResult>, successMessage?: string) => {
    const res = await promise;
    if (!res.ok) {
      setStatusMsg(res.error || 'Errore');
      return false;
    }
    if (res.state) {
      onStateChanged(res.state);
    }
    if (successMessage) {
      setStatusMsg(successMessage);
    } else if (res.filePath) {
      setStatusMsg(`Operazione completata: ${res.filePath}`);
    }
    return true;
  };

  const updatePolicy = async (mutator: (draft: ParentalPolicy) => void, msg?: string) => {
    const draft = clonePolicy(policy);
    mutator(draft);
    await applyAction(window.ambratube.updatePolicy(activePin, draft), msg);
  };

  const handleSavePin = async () => {
    if (newPin.trim().length < 4) {
      setStatusMsg('Il PIN deve avere almeno 4 caratteri.');
      return;
    }
    const ok = await applyAction(window.ambratube.setPin(activePin, newPin.trim()), 'PIN genitore salvato.');
    if (ok) {
      setActivePin(newPin.trim());
      setNewPin('');
    }
  };

  const handleClearPin = async () => {
    const ok = await applyAction(window.ambratube.clearPin(activePin), 'PIN genitore rimosso.');
    if (ok) {
      setActivePin('');
    }
  };

  const handleSearchChannels = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!channelQuery.trim()) return;
    setSearchingChannels(true);
    const res = await window.ambratube.searchChannels(activePin, channelQuery.trim());
    setSearchingChannels(false);
    if (!res.ok) {
      setStatusMsg(res.error || 'Errore ricerca canali');
      return;
    }
    setChannelResults(res.items);
  };

  const addManualChannel = async (approved: boolean, rawValue: string) => {
    const clean = rawValue.trim();
    if (!clean) return;
    const isUcId = /^UC[A-Za-z0-9_-]{10,}$/.test(clean);
    await updatePolicy((draft) => {
      addChannelUnique(
        approved ? draft.approvedChannels : draft.blockedChannels,
        isUcId ? clean : undefined,
        isUcId ? undefined : clean
      );
    }, approved ? 'Canale aggiunto alla whitelist.' : 'Canale aggiunto ai bloccati.');
    if (approved) setManualApproved('');
    else setManualBlocked('');
  };

  const watchedMin = Math.floor(state.timeStatus.watchedSecondsToday / 60);
  const remMin =
    state.timeStatus.remainingSecondsToday < 0
      ? null
      : Math.ceil(state.timeStatus.remainingSecondsToday / 60);

  return (
    <div className="modal-backdrop">
      <div className="panel-card">
        <div className="panel-header">
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Controllo Parentale — AmbraTube</h2>
            <div className="muted">
              Visti oggi: {watchedMin} min
              {remMin !== null ? ` • Rimasti: ${remMin} min` : ' • Senza limite giornaliero'}
            </div>
          </div>
          <button className="btn" onClick={onClose}>
            Chiudi
          </button>
        </div>

        <div className="panel-tabs">
          <button className={`chip ${tab === 'profile' ? 'active' : ''}`} onClick={() => setTab('profile')}>
            Profilo & Filtri
          </button>
          <button className={`chip ${tab === 'channels' ? 'active' : ''}`} onClick={() => setTab('channels')}>
            Canali ({policy.approvedChannels.length} / {policy.blockedChannels.length})
          </button>
          <button className={`chip ${tab === 'keywords' ? 'active' : ''}`} onClick={() => setTab('keywords')}>
            Parole Chiave ({policy.blockedKeywords.length})
          </button>
          <button className={`chip ${tab === 'time' ? 'active' : ''}`} onClick={() => setTab('time')}>
            Tempo & Orari
          </button>
          <button className={`chip ${tab === 'sync' ? 'active' : ''}`} onClick={() => setTab('sync')}>
            Sync TV & JSON
          </button>
        </div>

        <div className="panel-body">
          {statusMsg && <div className="banner-notice" style={{ marginBottom: 0 }}>{statusMsg}</div>}

          {tab === 'profile' && (
            <>
              <div>
                <h4 style={{ margin: '0 0 10px' }}>Profilo di protezione</h4>
                <div className="profile-grid">
                  {PROFILE_CARDS.map((card) => (
                    <button
                      key={card.id}
                      className={`profile-option ${policy.profile === card.id ? 'active' : ''}`}
                      onClick={() =>
                        applyAction(window.ambratube.setProfile(activePin, card.id), `Profilo impostato: ${card.title}`)
                      }
                    >
                      <div style={{ fontWeight: 700, marginBottom: 4 }}>{card.title}</div>
                      <div className="muted">{card.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <h4 style={{ margin: '0 0 10px' }}>Filtri contenuti</h4>
                <div className="toggle-list">
                  <label className="toggle-row">
                    <span>Blocca video 18+ / con limiti di età</span>
                    <input
                      type="checkbox"
                      checked={policy.blockAgeRestricted}
                      onChange={(e) => updatePolicy((d) => { d.blockAgeRestricted = e.target.checked; })}
                    />
                  </label>
                  <label className="toggle-row">
                    <span>Blocca YouTube Shorts</span>
                    <input
                      type="checkbox"
                      checked={policy.blockShorts}
                      onChange={(e) => updatePolicy((d) => { d.blockShorts = e.target.checked; })}
                    />
                  </label>
                  <label className="toggle-row">
                    <span>Blocca Dirette Live</span>
                    <input
                      type="checkbox"
                      checked={policy.blockLive}
                      onChange={(e) => updatePolicy((d) => { d.blockLive = e.target.checked; })}
                    />
                  </label>
                  <label className="toggle-row">
                    <span>Disabilita Ricerca</span>
                    <input
                      type="checkbox"
                      checked={policy.disableSearch}
                      onChange={(e) => updatePolicy((d) => { d.disableSearch = e.target.checked; })}
                    />
                  </label>
                  <label className="toggle-row">
                    <span>Nascondi Video Suggeriti</span>
                    <input
                      type="checkbox"
                      checked={policy.disableSuggestions}
                      onChange={(e) => updatePolicy((d) => { d.disableSuggestions = e.target.checked; })}
                    />
                  </label>
                </div>
              </div>

              <div>
                <h4 style={{ margin: '0 0 10px' }}>
                  Sicurezza PIN Genitore {state.hasPin ? '(Attivo)' : '(Non impostato)'}
                </h4>
                <div className="field-row">
                  <input
                    className="input"
                    type="password"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    placeholder="Nuovo PIN (min 4 caratteri)"
                  />
                  <button className="btn btn-primary" onClick={handleSavePin}>
                    {state.hasPin ? 'Cambia PIN' : 'Imposta PIN'}
                  </button>
                  {state.hasPin && (
                    <button className="btn btn-danger" onClick={handleClearPin}>
                      Rimuovi PIN
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'channels' && (
            <>
              <div>
                <h4 style={{ margin: '0 0 8px' }}>Cerca canale YouTube da approvare o bloccare</h4>
                <form className="field-row" onSubmit={handleSearchChannels}>
                  <input
                    className="input"
                    style={{ flex: 1, minWidth: 220 }}
                    value={channelQuery}
                    onChange={(e) => setChannelQuery(e.target.value)}
                    placeholder="Nome del canale (es. Rai Yoyo, Kurzgesagt, Barbascura...)"
                  />
                  <button className="btn btn-primary" type="submit" disabled={searchingChannels}>
                    {searchingChannels ? 'Ricerca...' : 'Cerca canale'}
                  </button>
                </form>

                {channelResults.length > 0 && (
                  <div className="toggle-list" style={{ marginTop: 12 }}>
                    {channelResults.map((ch) => (
                      <div className="toggle-row" key={ch.channelId}>
                        <div>
                          <div style={{ fontWeight: 700 }}>{ch.name}</div>
                          <div className="muted" style={{ fontSize: 11 }}>
                            {ch.channelId} {ch.subscriberCount ? `• ${ch.subscriberCount}` : ''}
                          </div>
                        </div>
                        <div className="field-row">
                          <button
                            className="btn btn-sm"
                            onClick={() =>
                              updatePolicy((d) => {
                                addChannelUnique(d.approvedChannels, ch.channelId, ch.name);
                              }, `Approvato: ${ch.name}`)
                            }
                          >
                            + Approva
                          </button>
                          <button
                            className="btn btn-sm btn-danger"
                            onClick={() =>
                              updatePolicy((d) => {
                                addChannelUnique(d.blockedChannels, ch.channelId, ch.name);
                              }, `Bloccato: ${ch.name}`)
                            }
                          >
                            Blocca
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 style={{ margin: '0 0 8px' }}>
                  Canali Approvati — Whitelist ({policy.approvedChannels.length})
                </h4>
                <div className="field-row" style={{ marginBottom: 10 }}>
                  <input
                    className="input"
                    value={manualApproved}
                    onChange={(e) => setManualApproved(e.target.value)}
                    placeholder="Aggiungi nome o ID UC..."
                  />
                  <button className="btn" onClick={() => addManualChannel(true, manualApproved)}>
                    + Aggiungi
                  </button>
                </div>
                <div className="pill-list">
                  {policy.approvedChannels.length === 0 ? (
                    <span className="muted">Nessun canale approvato.</span>
                  ) : (
                    policy.approvedChannels.map((ch, idx) => (
                      <span className="pill-item" key={`${ch.id || ch.name || idx}`}>
                        <span>{ch.name || ch.id}</span>
                        <button
                          className="btn btn-sm btn-danger"
                          onClick={() =>
                            updatePolicy((d) => {
                              removeChannelMatching(d.approvedChannels, ch.id, ch.name);
                            })
                          }
                        >
                          ✕
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div>
                <h4 style={{ margin: '0 0 8px' }}>
                  Canali Bloccati — Blacklist ({policy.blockedChannels.length})
                </h4>
                <div className="field-row" style={{ marginBottom: 10 }}>
                  <input
                    className="input"
                    value={manualBlocked}
                    onChange={(e) => setManualBlocked(e.target.value)}
                    placeholder="Aggiungi nome o ID UC..."
                  />
                  <button className="btn btn-danger" onClick={() => addManualChannel(false, manualBlocked)}>
                    + Blocca
                  </button>
                </div>
                <div className="pill-list">
                  {policy.blockedChannels.length === 0 ? (
                    <span className="muted">Nessun canale bloccato.</span>
                  ) : (
                    policy.blockedChannels.map((ch, idx) => (
                      <span className="pill-item" key={`${ch.id || ch.name || idx}`}>
                        <span>{ch.name || ch.id}</span>
                        <button
                          className="btn btn-sm"
                          onClick={() =>
                            updatePolicy((d) => {
                              removeChannelMatching(d.blockedChannels, ch.id, ch.name);
                            })
                          }
                        >
                          ✕
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'keywords' && (
            <>
              <label className="toggle-row">
                <span>Attiva lista sicurezza predefinita IT/EN ({DEFAULT_BLOCKED_KEYWORDS.length} termini)</span>
                <input
                  type="checkbox"
                  checked={policy.useDefaultKeywordPresets}
                  onChange={(e) => updatePolicy((d) => { d.useDefaultKeywordPresets = e.target.checked; })}
                />
              </label>

              {policy.useDefaultKeywordPresets && (
                <div className="muted">Preset attivi: {DEFAULT_BLOCKED_KEYWORDS.join(', ')}</div>
              )}

              <div>
                <h4 style={{ margin: '0 0 8px' }}>Parole chiave personalizzate ({policy.blockedKeywords.length})</h4>
                <div className="field-row" style={{ marginBottom: 10 }}>
                  <input
                    className="input"
                    value={newKeyword}
                    onChange={(e) => setNewKeyword(e.target.value)}
                    placeholder="Parola o frase da bloccare..."
                  />
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      const clean = newKeyword.trim();
                      if (!clean) return;
                      void updatePolicy((d) => {
                        addBlockedKeyword(d, clean);
                      }, `Parola aggiunta: ${clean}`);
                      setNewKeyword('');
                    }}
                  >
                    + Aggiungi
                  </button>
                </div>
                <div className="pill-list">
                  {policy.blockedKeywords.length === 0 ? (
                    <span className="muted">Nessuna parola chiave personalizzata.</span>
                  ) : (
                    policy.blockedKeywords.map((kw) => (
                      <span className="pill-item" key={kw}>
                        <span>{kw}</span>
                        <button
                          className="btn btn-sm btn-danger"
                          onClick={() =>
                            updatePolicy((d) => {
                              removeBlockedKeyword(d, kw);
                            })
                          }
                        >
                          ✕
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'time' && (
            <>
              <div>
                <h4 style={{ margin: '0 0 8px' }}>Limite giornaliero</h4>
                <div className="chip-row">
                  {DAILY_LIMITS.map((m) => (
                    <button
                      key={m}
                      className={`chip ${policy.dailyLimitMinutes === m ? 'active' : ''}`}
                      onClick={() => updatePolicy((d) => { d.dailyLimitMinutes = m; })}
                    >
                      {m === 0 ? 'Illimitato' : `${m} min/giorno`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-row">
                <label>
                  <div className="muted">Ora inizio consentita</div>
                  <select
                    className="select"
                    value={policy.allowedStartHour}
                    onChange={(e) => updatePolicy((d) => { d.allowedStartHour = Number(e.target.value); })}
                  >
                    <option value={-1}>Disattivata</option>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <div className="muted">Ora fine consentita</div>
                  <select
                    className="select"
                    value={policy.allowedEndHour}
                    onChange={(e) => updatePolicy((d) => { d.allowedEndHour = Number(e.target.value); })}
                  >
                    <option value={-1}>Disattivata</option>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="field-row">
                <button
                  className="btn btn-primary"
                  onClick={() => applyAction(window.ambratube.grant15Min(activePin), 'Sbloccati +15 minuti oggi.')}
                >
                  Sblocca +15 min oggi
                </button>
                <button
                  className="btn"
                  onClick={() => applyAction(window.ambratube.resetToday(activePin), 'Contatore di oggi azzerato.')}
                >
                  Azzera contatore di oggi
                </button>
              </div>
            </>
          )}

          {tab === 'sync' && (
            <>
              <div>
                <h4 style={{ margin: '0 0 8px' }}>Esporta / Importa file condiviso (`ambratube-parental.json`)</h4>
                <div className="field-row">
                  <button
                    className="btn btn-primary"
                    onClick={() => applyAction(window.ambratube.exportJson(activePin))}
                  >
                    Esporta ambratube-parental.json
                  </button>
                  <button
                    className="btn"
                    onClick={() => applyAction(window.ambratube.importJson(activePin))}
                  >
                    Importa ambratube-parental.json
                  </button>
                </div>
              </div>

              <div>
                <h4 style={{ margin: '0 0 8px' }}>Mini Server HTTP LAN (per sincronizzare AmbraTube Android TV)</h4>
                <div className="field-row" style={{ marginBottom: 10 }}>
                  <label className="toggle-row" style={{ flex: 1 }}>
                    <span>Attiva Mini Server LAN in sola lettura (zero PIN esposto)</span>
                    <input
                      type="checkbox"
                      checked={state.lanServer.enabled}
                      onChange={(e) =>
                        applyAction(
                          window.ambratube.setLanServer(activePin, e.target.checked, Number(lanPort) || 8765)
                        )
                      }
                    />
                  </label>
                  <input
                    className="input"
                    style={{ width: 90 }}
                    type="number"
                    value={lanPort}
                    onChange={(e) => setLanPort(e.target.value)}
                    min={1024}
                    max={65535}
                  />
                  <button
                    className="btn"
                    onClick={() =>
                      applyAction(
                        window.ambratube.setLanServer(activePin, state.lanServer.enabled, Number(lanPort) || 8765),
                        'Impostazioni server LAN aggiornate.'
                      )
                    }
                  >
                    Applica porta
                  </button>
                </div>

                {state.lanServer.running && state.lanServer.urls.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="muted">
                      Incolla uno di questi URL in AmbraTube TV → Impostazioni → Controllo Parentale → Regole JSON → Imposta URL remoto:
                    </div>
                    {state.lanServer.urls.map((u) => (
                      <div className="field-row" key={u}>
                        <div className="code-box" style={{ flex: 1 }}>{u}</div>
                        <button
                          className="btn btn-sm"
                          onClick={() => {
                            void navigator.clipboard.writeText(u);
                            setStatusMsg(`URL copiato: ${u}`);
                          }}
                        >
                          Copia
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="muted">
                    {state.lanServer.error ? `Errore server LAN: ${state.lanServer.error}` : 'Server LAN non attivo.'}
                  </div>
                )}
              </div>

              <div>
                <h4 style={{ margin: '0 0 8px' }}>Sincronizza Desktop da URL remoto</h4>
                <div className="field-row" style={{ marginBottom: 8 }}>
                  <input
                    className="input"
                    style={{ flex: 1, minWidth: 240 }}
                    value={remoteUrl}
                    onChange={(e) => setRemoteUrl(e.target.value)}
                    placeholder="https://... oppure http://192.168.x.x/.../ambratube-parental.json"
                  />
                  <button
                    className="btn"
                    onClick={() =>
                      applyAction(
                        window.ambratube.setRemoteSync(activePin, remoteUrl, autoSync),
                        'URL remoto salvato.'
                      )
                    }
                  >
                    Salva URL
                  </button>
                  <button
                    className="btn btn-primary"
                    onClick={async () => {
                      await window.ambratube.setRemoteSync(activePin, remoteUrl, autoSync);
                      await applyAction(window.ambratube.syncRemoteNow(activePin), 'Regole sincronizzate da URL.');
                    }}
                  >
                    Sincronizza ora
                  </button>
                </div>
                <label className="toggle-row">
                  <span>Sincronizza automaticamente da URL all&apos;avvio</span>
                  <input
                    type="checkbox"
                    checked={autoSync}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAutoSync(next);
                      void applyAction(window.ambratube.setRemoteSync(activePin, remoteUrl, next));
                    }}
                  />
                </label>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
