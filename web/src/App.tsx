import { useCallback, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';
import { ApiKeysView } from './components/ApiKeysView';
import { CreateDiskModal } from './components/CreateDiskModal';
import { DiskGrid } from './components/DiskGrid';
import { FileBrowser } from './components/FileBrowser';
import { LandingPage } from './components/LandingPage';
import { LoginView } from './components/LoginView';
import { Sidebar, type ActiveTab } from './components/Sidebar';
import { Toast } from './components/Toast';
import { UnlockModal } from './components/UnlockModal';
import type { DiskInfo, PublicUser, ToastMessage } from './types';

function isLandingRoute(pathname: string): boolean {
  return pathname === '/landing' || pathname === '/landing/';
}

export function App() {
  const [route, setRoute] = useState<'app' | 'landing'>(() =>
    isLandingRoute(window.location.pathname) ? 'landing' : 'app',
  );
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('disks');
  const [selectedDiskId, setSelectedDiskId] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [unlockTarget, setUnlockTarget] = useState<DiskInfo | null>(null);
  const [busyDiskId, setBusyDiskId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { ...toast, id }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    [],
  );

  const loadDisks = useCallback(async () => {
    try {
      const list = await api.listDisks();
      setDisks(list);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to load disks',
        detail: err instanceof Error ? err.message : undefined,
      });
    }
  }, [pushToast]);

  useEffect(() => {
    let active = true;
    async function checkAuth() {
      if (!getToken()) {
        if (active) setAuthChecking(false);
        return;
      }
      try {
        const me = await api.me();
        if (active) setUser(me);
      } catch {
        setToken(null);
      } finally {
        if (active) setAuthChecking(false);
      }
    }
    void checkAuth();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (user) {
      void loadDisks();
    }
  }, [user, loadDisks]);

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setDisks([]);
    setSelectedDiskId(null);
    setActiveTab('disks');
  }

  function handleDiskUpdated(updated: DiskInfo) {
    setDisks((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
  }

  async function handleLockDisk(disk: DiskInfo) {
    setBusyDiskId(disk.id);
    try {
      const updated = await api.lockDisk(disk.id);
      handleDiskUpdated(updated);
      if (selectedDiskId === disk.id) setSelectedDiskId(null);
      pushToast({ type: 'info', title: `Locked ${disk.name}` });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to lock disk',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyDiskId(null);
    }
  }

  async function handleVerifyDisk(disk: DiskInfo) {
    setBusyDiskId(disk.id);
    try {
      const res = await api.verifyDisk(disk.id);
      if (res.valid) {
        pushToast({
          type: 'success',
          title: `${disk.name} verified`,
          detail: `Header, index & footer valid (${res.fileCount} files).`,
        });
      } else {
        pushToast({
          type: 'error',
          title: `${disk.name} integrity check failed`,
          detail: res.error || 'One or more checksums did not match.',
        });
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Verification failed',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyDiskId(null);
    }
  }

  async function handleDeleteDisk(disk: DiskInfo) {
    if (!window.confirm(`Permanently delete disk "${disk.name}" and all encrypted data inside it?`)) {
      return;
    }
    setBusyDiskId(disk.id);
    try {
      await api.deleteDisk(disk.id);
      setDisks((prev) => prev.filter((d) => d.id !== disk.id));
      if (selectedDiskId === disk.id) setSelectedDiskId(null);
      pushToast({ type: 'success', title: `Deleted ${disk.name}` });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to delete disk',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyDiskId(null);
    }
  }

  const navigate = useCallback((next: 'app' | 'landing') => {
    const targetPath = next === 'landing' ? '/landing' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute(next);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(isLandingRoute(window.location.pathname) ? 'landing' : 'app');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (route === 'landing') {
    return (
      <>
        <LandingPage
          isAuthenticated={Boolean(user)}
          onOpenDashboard={() => navigate('app')}
        />
        <Toast toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (authChecking) {
    return (
      <div className="loading-screen">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="spinner" />
          <span>Connecting to Rexor…</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginView
          onOpenLanding={() => navigate('landing')}
          onSuccess={(u) => {
            setUser(u);
            pushToast({ type: 'success', title: `Welcome back, ${u.username}` });
          }}
        />
        <Toast toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const selectedDisk = selectedDiskId
    ? disks.find((d) => d.id === selectedDiskId && d.unlocked) ?? null
    : null;

  return (
    <div className="app-shell">
      <Sidebar
        user={user}
        activeTab={activeTab}
        selectedDiskId={selectedDisk?.id ?? null}
        disks={disks}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setSelectedDiskId(null);
        }}
        onSelectDisk={(diskId) => {
          setActiveTab('disks');
          setSelectedDiskId(diskId);
        }}
        onOpenLanding={() => navigate('landing')}
        onLogout={() => void handleLogout()}
      />

      <main className="main-content">
        {activeTab === 'keys' ? (
          <ApiKeysView disks={disks} pushToast={pushToast} />
        ) : selectedDisk ? (
          <FileBrowser
            disk={selectedDisk}
            onBack={() => setSelectedDiskId(null)}
            onLockDisk={(d) => void handleLockDisk(d)}
            onDiskUpdated={handleDiskUpdated}
            pushToast={pushToast}
          />
        ) : (
          <DiskGrid
            disks={disks}
            busyDiskId={busyDiskId}
            onCreateDisk={() => setShowCreateModal(true)}
            onOpenDisk={(d) => setSelectedDiskId(d.id)}
            onUnlockDisk={(d) => setUnlockTarget(d)}
            onLockDisk={(d) => void handleLockDisk(d)}
            onVerifyDisk={(d) => void handleVerifyDisk(d)}
            onDeleteDisk={(d) => void handleDeleteDisk(d)}
          />
        )}
      </main>

      {showCreateModal && (
        <CreateDiskModal
          onClose={() => setShowCreateModal(false)}
          onCreated={(disk) => {
            setShowCreateModal(false);
            setDisks((prev) => [disk, ...prev]);
            pushToast({ type: 'success', title: `Created disk ${disk.name}` });
          }}
        />
      )}

      {unlockTarget && (
        <UnlockModal
          disk={unlockTarget}
          onClose={() => setUnlockTarget(null)}
          onUnlocked={(updated) => {
            setUnlockTarget(null);
            handleDiskUpdated(updated);
            pushToast({ type: 'success', title: `Unlocked ${updated.name}` });
          }}
        />
      )}

      <Toast toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
