import { useState, type FormEvent } from 'react';
import { api } from '../api';
import type { DiskInfo } from '../types';

const SIZE_OPTIONS = [
  { label: '256 MB', bytes: 256 * 1024 * 1024 },
  { label: '1 GB', bytes: 1 * 1024 * 1024 * 1024 },
  { label: '2 GB', bytes: 2 * 1024 * 1024 * 1024 },
];

interface CreateDiskModalProps {
  onClose: () => void;
  onCreated: (disk: DiskInfo) => void;
}

export function CreateDiskModal({ onClose, onCreated }: CreateDiskModalProps) {
  const [name, setName] = useState('');
  const [maxSizeBytes, setMaxSizeBytes] = useState(SIZE_OPTIONS[2].bytes);
  const [secret, setSecret] = useState('');
  const [confirmSecret, setConfirmSecret] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Disk name is required.');
      return;
    }
    if (secret.length < 6) {
      setError('Secret passphrase must be at least 6 characters.');
      return;
    }
    if (secret !== confirmSecret) {
      setError('Passphrases do not match.');
      return;
    }

    setLoading(true);
    try {
      const disk = await api.createDisk({
        name: name.trim(),
        secret,
        maxSizeBytes,
      });
      onCreated(disk);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create disk');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="create-disk-title">
        <div className="modal-header">
          <h2 id="create-disk-title" className="modal-title">Create Encrypted Disk</h2>
          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="notice amber">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ flexShrink: 0, marginTop: 1 }}>
                <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              <span>
                <strong>Zero-knowledge encryption:</strong> your passphrase derives the disk key in memory and is never stored on the server. If lost, data cannot be recovered.
              </span>
            </div>

            {error && (
              <div className="notice red" role="alert">
                <span>{error}</span>
              </div>
            )}

            <div className="field">
              <label htmlFor="disk-name">Disk Name</label>
              <input
                id="disk-name"
                className="input"
                type="text"
                placeholder="vault-prod"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
                required
              />
            </div>

            <div className="field">
              <label>Quota Size</label>
              <div className="segmented">
                {SIZE_OPTIONS.map((opt) => (
                  <button
                    key={opt.bytes}
                    type="button"
                    className={`seg-btn ${maxSizeBytes === opt.bytes ? 'active' : ''}`}
                    onClick={() => setMaxSizeBytes(opt.bytes)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label htmlFor="disk-secret">Secret Passphrase</label>
              <input
                id="disk-secret"
                className="input mono"
                type="password"
                autoComplete="new-password"
                placeholder="Minimum 6 characters"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                required
              />
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="disk-secret-confirm">Confirm Passphrase</label>
              <input
                id="disk-secret-confirm"
                className="input mono"
                type="password"
                autoComplete="new-password"
                placeholder="Re-enter passphrase"
                value={confirmSecret}
                onChange={(e) => setConfirmSecret(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Creating…' : 'Create Disk'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
