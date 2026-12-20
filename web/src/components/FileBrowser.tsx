import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { api, formatBytes, formatDate, shortHash } from '../api';
import type { DiskInfo, PublicFileEntry, ToastMessage } from '../types';

interface FileBrowserProps {
  disk: DiskInfo;
  onBack: () => void;
  onLockDisk: (disk: DiskInfo) => void;
  onDiskUpdated: (disk: DiskInfo) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

const FOLDER_MARKER_NAME = '.keep';
const FOLDER_MARKER_MIME = 'application/x-rexor-folder';

function normalizeDirPath(raw: string): string {
  const cleaned = raw.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
  if (!cleaned || cleaned === '/') return '/';
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

function joinPath(dir: string, name: string): string {
  const cleanName = name.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!cleanName) return normalizeDirPath(dir);
  const base = normalizeDirPath(dir);
  return base === '/' ? `/${cleanName}` : `${base}/${cleanName}`;
}

function isFolderMarker(entry: PublicFileEntry): boolean {
  return entry.mimeType === FOLDER_MARKER_MIME || entry.name === FOLDER_MARKER_NAME;
}

interface FolderItem {
  name: string;
  fullPath: string;
  fileCount: number;
}

export function FileBrowser({
  disk,
  onBack,
  onLockDisk,
  onDiskUpdated,
  pushToast,
}: FileBrowserProps) {
  const [files, setFiles] = useState<PublicFileEntry[]>([]);
  const [currentPath, setCurrentPath] = useState('/');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [showFolderModal, setShowFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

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
    setCurrentPath('/');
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
        const targetPath = joinPath(currentPath, file.name);
        await api.uploadFile(disk.id, file, targetPath);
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
        detail: currentPath === '/' ? undefined : `Saved to ${currentPath}`,
      });
      await Promise.all([loadFiles(), refreshDiskInfo()]);
    }
    if (inputRef.current) inputRef.current.value = '';
  }

  async function handleCreateFolder(e: FormEvent) {
    e.preventDefault();
    const cleaned = newFolderName
      .replace(/\\/g, '/')
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s && s !== '.' && s !== '..')
      .join('/');

    if (!cleaned) {
      pushToast({ type: 'warning', title: 'Enter a valid folder name' });
      return;
    }

    const folderPath = joinPath(currentPath, cleaned);
    const markerPath = joinPath(folderPath, FOLDER_MARKER_NAME);

    setCreatingFolder(true);
    try {
      const markerFile = new File([''], FOLDER_MARKER_NAME, {
        type: FOLDER_MARKER_MIME,
      });
      await api.uploadFile(disk.id, markerFile, markerPath);
      setNewFolderName('');
      setShowFolderModal(false);
      pushToast({
        type: 'success',
        title: `Created folder ${cleaned}`,
        detail: folderPath,
      });
      await Promise.all([loadFiles(), refreshDiskInfo()]);
      setCurrentPath(folderPath);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to create folder',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setCreatingFolder(false);
    }
  }

  async function handleDownload(entry: PublicFileEntry) {
    setBusyId(entry.id);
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
      setBusyId(null);
    }
  }

  async function handleDelete(entry: PublicFileEntry) {
    if (!window.confirm(`Delete "${entry.name}" from ${disk.name}?`)) return;
    setBusyId(entry.id);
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
      setBusyId(null);
    }
  }

  async function handleDeleteFolder(folder: FolderItem) {
    const prefix = `${folder.fullPath}/`;
    const inside = files.filter((f) => {
      const p = f.path.startsWith('/') ? f.path : `/${f.path}`;
      return p.startsWith(prefix);
    });
    const realCount = inside.filter((f) => !isFolderMarker(f)).length;
    const msg =
      realCount > 0
        ? `Delete folder "${folder.name}" and ${realCount} ${realCount === 1 ? 'file' : 'files'} inside it?`
        : `Delete empty folder "${folder.name}"?`;
    if (!window.confirm(msg)) return;

    setBusyId(folder.fullPath);
    try {
      for (const entry of inside) {
        await api.deleteFile(disk.id, entry.id);
      }
      pushToast({ type: 'success', title: `Deleted folder ${folder.name}` });
      await Promise.all([loadFiles(), refreshDiskInfo()]);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to delete folder',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyId(null);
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

  // Compute immediate folders + files in currentPath (or flat search across disk)
  const { visibleFolders, visibleFiles, totalRealFiles } = useMemo(() => {
    const realFiles = files.filter((f) => !isFolderMarker(f));

    if (normalizedQuery) {
      return {
        visibleFolders: [] as FolderItem[],
        visibleFiles: realFiles.filter(
          (f) =>
            f.name.toLowerCase().includes(normalizedQuery) ||
            f.path.toLowerCase().includes(normalizedQuery) ||
            f.mimeType.toLowerCase().includes(normalizedQuery) ||
            f.sha256.toLowerCase().includes(normalizedQuery),
        ),
        totalRealFiles: realFiles.length,
      };
    }

    const prefix = currentPath === '/' ? '/' : `${currentPath}/`;
    const folderMap = new Map<string, FolderItem>();
    const directFiles: PublicFileEntry[] = [];

    for (const entry of files) {
      const entryPath = entry.path.startsWith('/') ? entry.path : `/${entry.path}`;
      if (!entryPath.startsWith(prefix)) continue;

      const rest = entryPath.slice(prefix.length);
      if (!rest) continue;

      const slashIdx = rest.indexOf('/');
      if (slashIdx === -1) {
        if (!isFolderMarker(entry)) {
          directFiles.push(entry);
        }
      } else {
        const folderName = rest.slice(0, slashIdx);
        const fullPath = joinPath(currentPath, folderName);
        const existing = folderMap.get(folderName) ?? {
          name: folderName,
          fullPath,
          fileCount: 0,
        };
        if (!isFolderMarker(entry)) {
          existing.fileCount += 1;
        }
        folderMap.set(folderName, existing);
      }
    }

    const sortedFolders = Array.from(folderMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    return {
      visibleFolders: sortedFolders,
      visibleFiles: directFiles,
      totalRealFiles: realFiles.length,
    };
  }, [files, currentPath, normalizedQuery]);

  const pathSegments = currentPath === '/' ? [] : currentPath.slice(1).split('/');
  const pct =
    disk.maxSizeBytes > 0 ? Math.min(100, (disk.usedBytes / disk.maxSizeBytes) * 100) : 0;

  return (
    <section>
      <div className="breadcrumb" style={{ flexWrap: 'wrap' }}>
        <button type="button" className="breadcrumb-btn" onClick={onBack}>
          ← Disks
        </button>
        <span className="dim">/</span>
        {pathSegments.length === 0 ? (
          <span style={{ color: 'var(--text)' }}>{disk.name}</span>
        ) : (
          <button
            type="button"
            className="breadcrumb-btn"
            onClick={() => setCurrentPath('/')}
          >
            {disk.name}
          </button>
        )}
        {pathSegments.map((seg, idx) => {
          const segPath = `/${pathSegments.slice(0, idx + 1).join('/')}`;
          const isLast = idx === pathSegments.length - 1;
          return (
            <span key={segPath} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span className="dim">/</span>
              {isLast ? (
                <span style={{ color: 'var(--text)' }}>{seg}</span>
              ) : (
                <button
                  type="button"
                  className="breadcrumb-btn"
                  onClick={() => setCurrentPath(segPath)}
                >
                  {seg}
                </button>
              )}
            </span>
          );
        })}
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
              <span>
                {formatBytes(disk.usedBytes)} / {formatBytes(disk.maxSizeBytes)}
              </span>
              <span>
                {totalRealFiles} {totalRealFiles === 1 ? 'file' : 'files'}
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setNewFolderName('');
              setShowFolderModal(true);
            }}
          >
            + New Folder
          </button>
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
          {uploading
            ? 'Encrypting and uploading…'
            : currentPath === '/'
              ? 'Drop files here or click to upload'
              : `Upload files into ${currentPath}`}
        </div>
        <div className="dropzone-hint">
          Files are encrypted with AES-256-GCM before being written to the volume.
        </div>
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
        <div style={{ display: 'flex', gap: 8 }}>
          {currentPath !== '/' && !normalizedQuery && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                const parent = currentPath.split('/').slice(0, -1).join('/') || '/';
                setCurrentPath(parent);
              }}
            >
              ↑ Up
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={() => void loadFiles()} disabled={loading}>
            Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <div className="empty-state">
          <div className="spinner" style={{ margin: '0 auto 10px' }} />
          <p style={{ margin: 0 }}>Loading encrypted index…</p>
        </div>
      ) : visibleFolders.length === 0 && visibleFiles.length === 0 ? (
        <div className="empty-state">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
          </svg>
          <h3>
            {normalizedQuery
              ? 'No matching files'
              : currentPath === '/'
                ? 'This disk is empty'
                : 'This folder is empty'}
          </h3>
          <p style={{ marginBottom: 0 }}>
            {normalizedQuery
              ? 'Try adjusting your search filter.'
              : 'Create a folder or upload files above to encrypt and store them.'}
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
              {visibleFolders.map((folder) => {
                const busy = busyId === folder.fullPath;
                return (
                  <tr key={folder.fullPath}>
                    <td>
                      <button
                        type="button"
                        className="breadcrumb-btn"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 9,
                          color: 'var(--text)',
                          fontWeight: 550,
                          fontSize: 13.5,
                        }}
                        onClick={() => setCurrentPath(folder.fullPath)}
                      >
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="rgba(245, 158, 11, 0.18)" stroke="var(--amber)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                        </svg>
                        <span>{folder.name}</span>
                      </button>
                      <div className="file-path" style={{ paddingLeft: 26 }}>
                        {folder.fullPath}
                      </div>
                    </td>
                    <td>
                      <span className="badge amber" style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5 }}>
                        folder
                      </span>
                    </td>
                    <td className="mono muted">
                      {folder.fileCount} {folder.fileCount === 1 ? 'item' : 'items'}
                    </td>
                    <td className="mono dim">—</td>
                    <td className="mono dim">—</td>
                    <td className="dim">—</td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setCurrentPath(folder.fullPath)}
                          disabled={busy}
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => void handleDeleteFolder(folder)}
                          disabled={busy}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {visibleFiles.map((entry) => {
                const busy = busyId === entry.id;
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
                    <td className="mono muted" title={entry.sha256}>
                      {shortHash(entry.sha256, 12)}
                    </td>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                      {formatDate(entry.createdAt)}
                    </td>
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

      {showFolderModal && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!creatingFolder) setShowFolderModal(false);
          }}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">New Folder</h2>
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm"
                onClick={() => setShowFolderModal(false)}
                aria-label="Close"
                disabled={creatingFolder}
              >
                ✕
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateFolder(e)}>
              <div className="modal-body">
                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="folder-name-input">
                    Folder name inside <span className="mono">{currentPath}</span>
                  </label>
                  <input
                    id="folder-name-input"
                    className="input mono"
                    type="text"
                    placeholder="e.g. docs or photos/2026"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    autoFocus
                    required
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setShowFolderModal(false)}
                  disabled={creatingFolder}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creatingFolder}>
                  {creatingFolder ? 'Creating…' : 'Create Folder'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
