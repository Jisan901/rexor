import { formatBytes } from '../api';
import type { DiskInfo } from '../types';

interface DiskGridProps {
  disks: DiskInfo[];
  busyDiskId: string | null;
  onCreateDisk: () => void;
  onOpenDisk: (disk: DiskInfo) => void;
  onUnlockDisk: (disk: DiskInfo) => void;
  onLockDisk: (disk: DiskInfo) => void;
  onVerifyDisk: (disk: DiskInfo) => void;
  onDeleteDisk: (disk: DiskInfo) => void;
}

export function DiskGrid({
  disks,
  busyDiskId,
  onCreateDisk,
  onOpenDisk,
  onUnlockDisk,
  onLockDisk,
  onVerifyDisk,
  onDeleteDisk,
}: DiskGridProps) {
  const unlockedCount = disks.filter((d) => d.unlocked).length;
  const totalEncrypted = disks.reduce((sum, d) => sum + (d.usedBytes || 0), 0);

  return (
    <section>
      <div className="page-header">
        <div>
          <h1 className="page-title">Encrypted Disks</h1>
          <p className="page-subtitle">Manage zero-knowledge binary volumes, integrity checks, and quotas.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={onCreateDisk}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
            <path d="M12 5v14M5 12h14" />
          </svg>
          New Disk
        </button>
      </div>

      <div className="summary-bar">
        <div className="stat-card">
          <div className="stat-label">
            <span>Total Disks</span>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="dim">
              <ellipse cx="12" cy="5" rx="9" ry="3" />
              <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
            </svg>
          </div>
          <div className="stat-value">{disks.length}</div>
        </div>

        <div className="stat-card">
          <div className="stat-label">
            <span>Unlocked</span>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="dim">
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0 1 9.9-1" />
            </svg>
          </div>
          <div className="stat-value emerald">{unlockedCount}</div>
        </div>

        <div className="stat-card">
          <div className="stat-label">
            <span>Total Encrypted Data</span>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="dim">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </div>
          <div className="stat-value cyan">{formatBytes(totalEncrypted)}</div>
        </div>
      </div>

      {disks.length === 0 ? (
        <div className="empty-state">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <ellipse cx="12" cy="5" rx="9" ry="3" />
            <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
            <path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3" />
          </svg>
          <h3>No encrypted disks yet</h3>
          <p>Create your first 2 GB encrypted binary volume to start storing files securely.</p>
          <button type="button" className="btn btn-primary" onClick={onCreateDisk}>
            + Create First Disk
          </button>
        </div>
      ) : (
        <div className="disk-grid">
          {disks.map((disk) => {
            const pct = disk.maxSizeBytes > 0
              ? Math.min(100, (disk.usedBytes / disk.maxSizeBytes) * 100)
              : 0;
            const barClass = pct >= 90 ? 'red' : pct >= 70 ? 'amber' : '';
            const busy = busyDiskId === disk.id;

            return (
              <div key={disk.id} className="card disk-card">
                <div className="disk-card-head">
                  <div style={{ minWidth: 0 }}>
                    <h3 className="disk-name">{disk.name}</h3>
                    <div className="disk-id" title={disk.id}>
                      ID: {disk.id.slice(0, 12)}
                    </div>
                  </div>
                  <span className={`badge ${disk.unlocked ? 'emerald' : 'amber'}`}>
                    <span className="badge-dot" />
                    {disk.unlocked ? 'Unlocked' : 'Locked'}
                  </span>
                </div>

                <div className="disk-metrics">
                  <span>{formatBytes(disk.usedBytes)} / {formatBytes(disk.maxSizeBytes)}</span>
                  <span>{pct.toFixed(1)}%</span>
                </div>
                <div className="progress-track">
                  <div className={`progress-fill ${barClass}`} style={{ width: `${pct}%` }} />
                </div>

                <div className="disk-submetrics">
                  <span>Physical: <span className="mono">{formatBytes(disk.physicalBytes)}</span></span>
                  <span><span className="mono">{disk.fileCount}</span> {disk.fileCount === 1 ? 'file' : 'files'}</span>
                </div>

                <div className="disk-actions">
                  {disk.unlocked ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onOpenDisk(disk)}
                        disabled={busy}
                      >
                        Open Files
                      </button>
                      <button
                        type="button"
                        className="btn btn-amber btn-sm"
                        onClick={() => onLockDisk(disk)}
                        disabled={busy}
                      >
                        Lock
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onUnlockDisk(disk)}
                      disabled={busy}
                    >
                      Unlock
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onVerifyDisk(disk)}
                    disabled={busy}
                  >
                    Verify
                  </button>

                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    style={{ marginLeft: 'auto' }}
                    onClick={() => onDeleteDisk(disk)}
                    disabled={busy}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
