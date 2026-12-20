import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { api, formatBytes, formatDate, shortHash } from '../api';
import type { DiskInfo, PublicFileEntry, ToastMessage } from '../types';

interface FileBrowserProps {
  disk: DiskInfo;
  onBack: () => void;
  onLockDisk: (disk: DiskInfo) => void;
  onDiskUpdated: (disk: DiskInfo) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function FileBrowser({
  disk,
  onBack,
  onLockDisk,
  onDiskUpdated,
  pushToast,
}: FileBrowserProps) {
  const [files, setFiles] = useState<PublicFileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [query, setQuery] = useState('');
  const [busyFileId, setBusyFileId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listFiles(disk.id);
      setFiles(list);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to list files',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [disk.id, pushToast]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  async function refreshDiskInfo() {
    try {
      const list = await api.listDisks();
      const updated = list.find((d) => d.id === disk.id);
      if (updated) onDiskUpdated(updated);
    } catch {
      // ignore
    }
  }

  async function handleUploadFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    let ok = 0;
    for (const file of Array.from(fileList)) {
      try {
        await api.uploadFile(disk.id, file);
        ok++;
      } catch (err) {
        pushToast({
          type: 'error',
          title: `Upload failed: ${file.name}`,
          detail: err instanceof Error ? err.message : undefined,
        });
      }
    }
    setUploading(false);
    if (ok > 0) {
      pushToast({
        type: 'success',
        title: ok === 1 ? 'File encrypted & uploaded' : `${ok} files encrypted & uploaded`,
      });
      await Promise.all([loadFiles(), refreshDiskInfo()]);
    }
    if (inputRef.current) inputRef.current.value = '';
  }

  async function handleDownload(entry: PublicFileEntry) {
    setBusyFileId(entry.id);
    try {
      await api.downloadFile(disk.id, entry);
      pushToast({ type: 'success', title: `Downloaded ${entry.name}` });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Download failed',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyFileId(null);
    }
  }

  async function handleDelete(entry: PublicFileEntry) {
    if (!window.confirm(`Delete "${entry.name}" from ${disk.name}?`)) return;
    setBusyFileId(entry.id);
    try {
      await api.deleteFile(disk.id, entry.id);
      pushToast({ type: 'success', title: `Deleted ${entry.name}` });
      await Promise.all([loadFiles(), refreshDiskInfo()]);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Delete failed',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyFileId(null);
    }
  }

  async function handleCompact() {
    setCompacting(true);
    try {
      const updated = await api.compactDisk(disk.id);
      onDiskUpdated(updated);
      pushToast({
        type: 'success',
        title: 'Disk compacted',
        detail: `Physical size: ${formatBytes(updated.physicalBytes)}`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Compaction failed',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setCompacting(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    void handleUploadFiles(e.dataTransfer.files);
  }

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? files.filter(
        (f) =>
          f.name.toLowerCase().includes(normalizedQuery) ||
          f.path.toLowerCase().includes(normalizedQuery) ||
          f.mimeType.toLowerCase().includes(normalizedQuery) ||
          f.sha256.toLowerCase().includes(normalizedQuery),
      )
    : files;

  const pct = disk.maxSizeBytes > 0
    ? Math.min(100, (disk.usedBytes / disk.maxSizeBytes) * 100)
    : 0;

  return (
    <section>
      <div className="breadcrumb">
        <button type="button" className="breadcrumb-btn" onClick={onBack}>
          ← Disks
        </button>
        <span className="dim">/</span>
        <span style={{ color: 'var(--text)' }}>{disk.name}</span>
      </div>

      <div className="page-header">
        <div style={{ minWidth: 260 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 className="page-title">{disk.name}</h1>
            <span className="badge emerald">
              <span className="badge-dot" />
              Unlocked
            </span>
          </div>
          <div style={{ marginTop: 10, maxWidth: 360 }}>
            <div className="disk-metrics">
              <span>{formatBytes(disk.usedBytes)} / {formatBytes(disk.maxSizeBytes)}</span>
              <span>{disk.fileCount} {disk.fileCount === 1 ? 'file' : 'files'}</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={handleCompact} disabled={compacting}>
            {compacting ? 'Compacting…' : 'Compact'}
          </button>
          <button type="button" className="btn btn-amber" onClick={() => onLockDisk(disk)}>
            Lock Disk
          </button>
        </div>
      </div>

      <div
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
        }}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => void handleUploadFiles(e.target.files)}
        />
        <div className="dropzone-icon">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
        </div>
        <div className="dropzone-title">
          {uploading ? 'Encrypting and uploading…' : 'Drop files here or click to upload'}
        </div>
        <div className="dropzone-hint">Files are encrypted with AES-256-GCM before being written to the volume.</div>
      </div>

      <div className="toolbar">
        <div className="search-wrap">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="search"
            className="input"
            placeholder="Filter by name, path, MIME, or hash…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button type="button" className="btn btn-sm" onClick={() => void loadFiles()} disabled={loading}>
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="empty-state">
          <div className="spinner" style={{ margin: '0 auto 10px' }} />
          <p style={{ margin: 0 }}>Loading encrypted index…</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
            <polyline points="13 2 13 9 20 9" />
          </svg>
          <h3>{normalizedQuery ? 'No matching files' : 'This disk is empty'}</h3>
          <p style={{ marginBottom: 0 }}>
            {normalizedQuery ? 'Try adjusting your search filter.' : 'Upload files above to encrypt and store them.'}
          </p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name / Path</th>
                <th>Type</th>
                <th>Plain Size</th>
                <th>Encrypted</th>
                <th>SHA-256</th>
                <th>Created</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((entry) => {
                const busy = busyFileId === entry.id;
                return (
                  <tr key={entry.id}>
                    <td>
                      <div className="file-name">{entry.name}</div>
                      {entry.path && entry.path !== entry.name && (
                        <div className="file-path">{entry.path}</div>
                      )}
                    </td>
                    <td>
                      <span className="badge cyan" style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5 }}>
                        {entry.mimeType || 'application/octet-stream'}
                      </span>
                    </td>
                    <td className="mono">{formatBytes(entry.size)}</td>
                    <td className="mono muted">{formatBytes(entry.encryptedSize)}</td>
                    <td className="mono muted" title={entry.sha256}>{shortHash(entry.sha256, 12)}</td>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>{formatDate(entry.createdAt)}</td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleDownload(entry)}
                          disabled={busy}
                        >
                          Download
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => void handleDelete(entry)}
                          disabled={busy}
                        >
                          Delete
                        </button>
                      </div>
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
