import type { DiskInfo, PublicUser } from '../types';

export type ActiveTab = 'disks' | 'keys';

interface SidebarProps {
  user: PublicUser;
  activeTab: ActiveTab;
  selectedDiskId: string | null;
  disks: DiskInfo[];
  onSelectTab: (tab: ActiveTab) => void;
  onSelectDisk: (diskId: string) => void;
  onOpenLanding?: () => void;
  onLogout: () => void;
}

export function Sidebar({
  user,
  activeTab,
  selectedDiskId,
  disks,
  onSelectTab,
  onSelectDisk,
  onOpenLanding,
  onLogout,
}: SidebarProps) {
  const unlockedDisks = disks.filter((d) => d.unlocked);

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            <circle cx="12" cy="11" r="2" />
          </svg>
        </div>
        <div>
          <span className="brand-name">Rexor</span>
          <span className="brand-tag">Encrypted Volumes</span>
        </div>
      </div>

      <div className="nav-section">
        <div className="nav-label">Workspace</div>
        <button
          type="button"
          className={`nav-item ${activeTab === 'disks' && !selectedDiskId ? 'active' : ''}`}
          onClick={() => onSelectTab('disks')}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <ellipse cx="12" cy="5" rx="9" ry="3" />
            <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
            <path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3" />
          </svg>
          <span className="nav-item-text">Disks</span>
          <span className="nav-count">{disks.length}</span>
        </button>

        <button
          type="button"
          className={`nav-item ${activeTab === 'keys' ? 'active' : ''}`}
          onClick={() => onSelectTab('keys')}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="7.5" cy="15.5" r="4.5" />
            <path d="m21 2-9.6 9.6" />
            <path d="m15.5 7.5 3 3L22 7l-3-3" />
          </svg>
          <span className="nav-item-text">API Keys</span>
        </button>
      </div>

      {unlockedDisks.length > 0 && (
        <div className="nav-section">
          <div className="nav-label">Unlocked</div>
          {unlockedDisks.map((disk) => (
            <button
              key={disk.id}
              type="button"
              className={`nav-item ${activeTab === 'disks' && selectedDiskId === disk.id ? 'active' : ''}`}
              onClick={() => onSelectDisk(disk.id)}
              title={disk.name}
            >
              <span className="dot" />
              <span className="nav-item-text">{disk.name}</span>
              <span className="nav-count">{disk.fileCount}</span>
            </button>
          ))}
        </div>
      )}

      <div className="sidebar-footer">
        {onOpenLanding && (
          <button type="button" className="nav-item" onClick={onOpenLanding}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <path d="M2 12h20" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
            <span className="nav-item-text">Landing Page</span>
          </button>
        )}

        <a className="nav-item" href="/docs" target="_blank" rel="noreferrer">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6M8 13h8M8 17h5" />
          </svg>
          <span className="nav-item-text">Swagger Docs</span>
          <span className="dim" style={{ fontSize: 11 }}>↗</span>
        </a>

        <div className="user-card">
          <div className="user-avatar">{user.username.slice(0, 1)}</div>
          <div className="user-meta">
            <div className="user-name">{user.username}</div>
            <div className="user-role">{user.role}</div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-sm"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </button>
        </div>
      </div>
    </aside>
  );
}
