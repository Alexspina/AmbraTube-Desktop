import React, { useState } from 'react';

interface PinModalProps {
  title: string;
  subtitle?: string;
  onCancel: () => void;
  onConfirm: (pin: string) => Promise<string | null>;
}

export const PinModal: React.FC<PinModalProps> = ({ title, subtitle, onCancel, onConfirm }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await onConfirm(pin);
    setBusy(false);
    if (err) {
      setError(err);
    }
  };

  return (
    <div className="modal-backdrop">
      <form className="modal-card" onSubmit={handleSubmit}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        {subtitle && <div className="muted">{subtitle}</div>}
        <input
          className="input"
          type="password"
          autoFocus
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="Inserisci PIN Genitore"
        />
        {error && <div className="badge badge-danger">{error}</div>}
        <div className="field-row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            Annulla
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Verifica...' : 'Conferma'}
          </button>
        </div>
      </form>
    </div>
  );
};
