import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, formatDate } from '../api';
import {
  ALL_PERMISSIONS,
  type DiskInfo,
  type Permission,
  type PublicApiKey,
  type ToastMessage,
} from '../types';

interface ApiKeysViewProps {
  disks: DiskInfo[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function ApiKeysView({ disks, pushToast }: ApiKeysViewProps) {
  const [keys, setKeys] = useState<PublicApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const [name, setName] = useState('');
  const [diskId, setDiskId] = useState('*');
  const [permissions, setPermissions] = useState<Permission[]>(['read', 'write']);
  const [expiryDays, setExpiryDays] = useState('');

  const [createdKey, setCreatedKey] = useState<{ key: string; apiKey: PublicApiKey } | null>(null);
  const [copiedField, setCopiedField] = useState<'key' | 'snippet' | null>(null);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listKeys();
      setKeys(list);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to load API keys',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  function togglePermission(perm: Permission) {
    setPermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm],
    );
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (permissions.length === 0) {
      pushToast({ type: 'warning', title: 'Select at least one permission.' });
      return;
    }

    let expiresAt: string | undefined;
    const days = Number(expiryDays);
    if (expiryDays.trim() !== '' && Number.isFinite(days) && days > 0) {
      expiresAt = new Date(Date.now() + days * 86400 * 1000).toISOString();
    }

    setCreating(true);
    try {
      const res = await api.createKey({
        name: name.trim(),
        diskId,
        permissions,
        ...(expiresAt ? { expiresAt } : {}),
      });
      setCreatedKey(res);
      setName('');
      setExpiryDays('');
      await loadKeys();
      pushToast({ type: 'success', title: 'API key created' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to create API key',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(k: PublicApiKey) {
    if (!window.confirm(`Revoke API key "${k.name}" (${k.prefix}…)? This cannot be undone.`)) return;
    try {
      await api.revokeKey(k.id);
      pushToast({ type: 'success', title: `Revoked ${k.name}` });
      await loadKeys();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to revoke key',
        detail: err instanceof Error ? err.message : undefined,
      });
    }
  }

  async function copyText(text: string, field: 'key' | 'snippet') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1600);
    } catch {
      pushToast({ type: 'warning', title: 'Could not copy automatically' });
    }
  }

  function diskLabel(id: string): string {
    if (id === '*') return 'All Disks';
    return disks.find((d) => d.id === id)?.name || id.slice(0, 10);
  }

  const snippet = createdKey
    ? `import { RexorClient } from 'rexor/sdk';

const client = new RexorClient({
  baseUrl: '${window.location.origin}',
  apiKey: '${createdKey.key}',
});

const disks = await client.listDisks();
console.log(disks);`
    : '';

  return (
    <section>
      <div className="page-header">
        <div>
          <h1 className="page-title">API Keys</h1>
          <p className="page-subtitle">Issue scoped RBAC tokens for automated access and the Rexor TypeScript SDK.</p>
        </div>
      </div>

      {createdKey && (
        <div className="card" style={{ borderColor: 'var(--emerald-border)', marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div>
              <span className="badge emerald">Copy Once</span>
              <span style={{ marginLeft: 10, fontWeight: 600 }}>{createdKey.apiKey.name}</span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCreatedKey(null)}>
              Dismiss
            </button>
          </div>
          <p className="muted" style={{ fontSize: 12.5, margin: '0 0 10px' }}>
            Store this key securely now. It will not be shown again after you dismiss this banner.
          </p>

          <div className="key-display" style={{ marginBottom: 12 }}>
            <span style={{ flex: 1 }}>{createdKey.key}</span>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void copyText(createdKey.key, 'key')}>
              {copiedField === 'key' ? 'Copied!' : 'Copy Key'}
            </button>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span className="muted" style={{ fontSize: 12 }}>RexorClient TypeScript Snippet</span>
            <button type="button" className="btn btn-sm" onClick={() => void copyText(snippet, 'snippet')}>
              {copiedField === 'snippet' ? 'Copied!' : 'Copy Snippet'}
            </button>
          </div>
          <div className="code-box">{snippet}</div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 22 }}>
        <h3 style={{ margin: '0 0 14px', fontSize: 15, fontWeight: 600 }}>Create API Key</h3>
        <form onSubmit={handleCreate}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="key-name">Key Name</label>
              <input
                id="key-name"
                className="input"
                type="text"
                placeholder="ci-backup-bot"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="key-scope">Disk Scope</label>
              <select
                id="key-scope"
                className="select"
                value={diskId}
                onChange={(e) => setDiskId(e.target.value)}
              >
                <option value="*">All Disks (*)</option>
                {disks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.id.slice(0, 8)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-grid" style={{ alignItems: 'end' }}>
            <div className="field">
              <label>Permissions</label>
              <div className="checkbox-group">
                {ALL_PERMISSIONS.map((perm) => {
                  const checked = permissions.includes(perm);
                  return (
                    <label key={perm} className={`check-pill ${checked ? 'checked' : ''}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePermission(perm)}
                      />
                      {perm}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="field">
              <label htmlFor="key-expiry">Expiry (optional days)</label>
              <input
                id="key-expiry"
                className="input mono"
                type="number"
                min="1"
                placeholder="Never expires"
                value={expiryDays}
                onChange={(e) => setExpiryDays(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
            <button type="submit" className="btn btn-primary" disabled={creating}>
              {creating ? 'Generating…' : 'Generate Key'}
            </button>
          </div>
        </form>
      </div>

      {loading ? (
        <div className="empty-state">
          <div className="spinner" style={{ margin: '0 auto 10px' }} />
          <p style={{ margin: 0 }}>Loading API keys…</p>
        </div>
      ) : keys.length === 0 ? (
        <div className="empty-state">
          <h3>No API keys created</h3>
          <p style={{ marginBottom: 0 }}>Create a scoped key above to connect scripts or services.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Prefix</th>
                <th>Scope</th>
                <th>Permissions</th>
                <th>Last Used</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => {
                const revoked = Boolean(k.revokedAt);
                const expired = !revoked && k.expiresAt ? new Date(k.expiresAt).getTime() < Date.now() : false;

                return (
                  <tr key={k.id}>
                    <td style={{ fontWeight: 500 }}>{k.name}</td>
                    <td className="mono muted">{k.prefix}…</td>
                    <td>
                      <span className="badge">{diskLabel(k.diskId)}</span>
                    </td>
                    <td>
                      <div className="perm-list">
                        {k.permissions.map((p) => (
                          <span key={p} className={`pill-mini ${p}`}>{p}</span>
                        ))}
                      </div>
                    </td>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>{formatDate(k.lastUsedAt)}</td>
                    <td>
                      {revoked ? (
                        <span className="badge red">Revoked</span>
                      ) : expired ? (
                        <span className="badge amber">Expired</span>
                      ) : (
                        <span className="badge emerald">Active</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={revoked}
                        onClick={() => void handleRevoke(k)}
                      >
                        Revoke
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
