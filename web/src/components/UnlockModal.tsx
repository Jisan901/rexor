import { useState, type FormEvent } from 'react';
import { api } from '../api';
import type { DiskInfo } from '../types';

interface UnlockModalProps {
  disk: DiskInfo;
  onClose: () => void;
  onUnlocked: (disk: DiskInfo) => void;
}

export function UnlockModal({ disk, onClose, onUnlocked }: UnlockModalProps) {
  const [secret, setSecret] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!secret) return;
    setLoading(true);
    setError(null);
    try {
      const updated = await api.unlockDisk(disk.id, secret);
      onUnlocked(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unlock disk');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="unlock-disk-title">
        <div className="modal-header">
          <h2 id="unlock-disk-title" className="modal-title">Unlock Disk</h2>
          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <p className="muted" style={{ margin: '0 0 14px', fontSize: 13 }}>
              Enter the secret passphrase for <strong style={{ color: 'var(--text)' }}>{disk.name}</strong>{' '}
              <span className="mono dim">({disk.id.slice(0, 8)})</span>.
            </p>

            {error && (
              <div className="notice red" role="alert">
                <span>{error}</span>
              </div>
            )}

            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="unlock-secret">Passphrase</label>
              <input
                id="unlock-secret"
                className="input mono"
                type="password"
                autoComplete="off"
                placeholder="Enter disk passphrase"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                autoFocus
                required
              />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading || !secret}>
              {loading ? 'Unlocking…' : 'Unlock'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
