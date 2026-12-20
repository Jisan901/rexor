import { useState } from 'react';

interface LandingPageProps {
  onOpenDashboard: () => void;
  isAuthenticated: boolean;
}

const CLI_SNIPPET = `npm i -g github:<your-org>/rexor
rexor init --user xyz9087 --password admin
rexor start daemon -p 1122`;

const SDK_SNIPPET = `import { RexorClient } from 'rexor/sdk';

const client = new RexorClient({
  baseUrl: 'http://localhost:1122',
  apiKey: 'rxr_your_scoped_api_key',
});

const disks = await client.listDisks();
await client.uploadFile(disks[0].id, '/notes/secret.txt', 'hello', 'text/plain');
const { data } = await client.downloadFile(disks[0].id, '/notes/secret.txt');`;

const FEATURES = [
  {
    title: '2 GiB Binary Disks (.rxr)',
    desc: 'ZIP-like sparse containers with encrypted local records, optional zlib compression, and an AES-256-GCM central index.',
    accent: 'emerald',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="12" cy="5" rx="9" ry="3" />
        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
        <path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3" />
      </svg>
    ),
  },
  {
    title: 'Zero-Knowledge RAM Vault',
    desc: 'Disk passphrases are never persisted to SQLite or disk. Derived scrypt keys live only in memory and are zeroed on lock.',
    accent: 'cyan',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <circle cx="12" cy="11" r="2" />
      </svg>
    ),
  },
  {
    title: 'Worker-Thread Engine',
    desc: 'Heavy scrypt derivation, AES-256-GCM encryption, compression, and disk I/O run inside a managed worker_threads pool.',
    accent: 'emerald',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <rect x="9" y="9" width="6" height="6" />
        <path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3" />
      </svg>
    ),
  },
  {
    title: 'Zero Native SQLite Deps',
    desc: 'Automatically binds node:sqlite on Node 22.5+ and bun:sqlite on Bun — instant installs with zero node-gyp builds.',
    accent: 'cyan',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="16 18 22 12 16 6" />
        <polyline points="8 6 2 12 8 18" />
      </svg>
    ),
  },
  {
    title: 'Scoped RBAC API Keys',
    desc: 'Mint rxr_ keys locked to a disk with granular read, write, delete, or admin permissions. Stored strictly as SHA-256 hashes.',
    accent: 'amber',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="7.5" cy="15.5" r="4.5" />
        <path d="m21 2-9.6 9.6" />
        <path d="m15.5 7.5 3 3L22 7l-3-3" />
      </svg>
    ),
  },
  {
    title: 'Single CLI + Swagger Docs',
    desc: 'NestJS serves both the REST API, interactive OpenAPI docs at /docs, and this static React dashboard from one daemon.',
    accent: 'emerald',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6M8 13h8M8 17h5" />
      </svg>
    ),
  },
];

export function LandingPage({ onOpenDashboard, isAuthenticated }: LandingPageProps) {
  const [copiedId, setCopiedId] = useState<'cli' | 'sdk' | null>(null);

  function handleCopy(id: 'cli' | 'sdk', text: string) {
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    });
  }

  return (
    <div className="landing-page">
      <div className="landing-bg-grid" aria-hidden="true" />

      <header className="landing-nav">
        <div className="landing-container landing-nav-inner">
          <div className="landing-brand">
            <div className="brand-mark">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <circle cx="12" cy="11" r="2" />
              </svg>
            </div>
            <span className="brand-name">Rexor</span>
          </div>

          <nav className="landing-links">
            <a href="#features">Features</a>
            <a href="#format">Disk Format</a>
            <a href="#sdk">SDK</a>
            <a href="/docs" target="_blank" rel="noreferrer">
              API Docs ↗
            </a>
          </nav>

          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenDashboard}>
            {isAuthenticated ? 'Open Dashboard →' : 'Sign In →'}
          </button>
        </div>
      </header>

      <main className="landing-container">
        {/* Hero */}
        <section className="landing-hero">
          <div className="landing-pill">
            <span className="badge-dot" />
            <span>Open Source • MIT • v1.0.0</span>
          </div>

          <h1 className="landing-title">
            Your encrypted filesystem,
            <span className="landing-gradient"> served over the internet.</span>
          </h1>

          <p className="landing-subtitle">
            Rexor packs files into zero-knowledge 2 GiB binary disks secured with AES-256-GCM and
            scrypt — managed by a worker-based CLI, NestJS API, Swagger docs, and RBAC SDK.
          </p>

          <div className="landing-cta">
            <button type="button" className="btn btn-primary landing-btn-lg" onClick={onOpenDashboard}>
              {isAuthenticated ? 'Go to Dashboard' : 'Launch Dashboard'}
            </button>
            <a href="/docs" target="_blank" rel="noreferrer" className="btn landing-btn-lg">
              Explore Swagger (/docs) ↗
            </a>
          </div>

          {/* Terminal Quickstart */}
          <div className="terminal-card">
            <div className="terminal-bar">
              <div className="terminal-dots">
                <span />
                <span />
                <span />
              </div>
              <span className="terminal-label mono">Quick Start</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => handleCopy('cli', CLI_SNIPPET)}
              >
                {copiedId === 'cli' ? 'Copied ✓' : 'Copy'}
              </button>
            </div>
            <pre className="terminal-body mono">
              <code>
                <span className="t-dim">$</span> npm i -g github:&lt;your-org&gt;/rexor{'\n'}
                <span className="t-dim">$</span> rexor init <span className="t-cyan">--user</span> xyz9087 <span className="t-cyan">--password</span> admin{'\n'}
                <span className="t-dim">$</span> rexor start daemon <span className="t-cyan">-p</span> 1122{'\n'}
                <span className="t-emerald">✓ Rexor daemon running → http://localhost:1122</span>
              </code>
            </pre>
          </div>
        </section>

        {/* Stats Strip */}
        <section className="landing-stats">
          <div className="landing-stat">
            <div className="landing-stat-val">AES-256-GCM</div>
            <div className="landing-stat-lbl">Per-file random IV + auth tag</div>
          </div>
          <div className="landing-stat">
            <div className="landing-stat-val">2 GiB .rxr</div>
            <div className="landing-stat-lbl">Sparse ZIP-like binary volumes</div>
          </div>
          <div className="landing-stat">
            <div className="landing-stat-val">0 Native Deps</div>
            <div className="landing-stat-lbl">Built-in node:sqlite &amp; bun:sqlite</div>
          </div>
          <div className="landing-stat">
            <div className="landing-stat-val">RBAC Keys</div>
            <div className="landing-stat-lbl">Scoped read / write / delete / admin</div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="landing-section">
          <div className="landing-section-head">
            <span className="landing-eyebrow">Architecture</span>
            <h2>Built lean, fast, and zero-knowledge by default.</h2>
            <p className="muted">
              No bloated containers or external databases — one lightweight CLI runs your API,
              encrypted worker pool, SQLite metadata store, and static dashboard.
            </p>
          </div>

          <div className="landing-feature-grid">
            {FEATURES.map((feat) => (
              <div key={feat.title} className="landing-feature-card">
                <div className={`landing-feature-icon ${feat.accent}`}>{feat.icon}</div>
                <h3>{feat.title}</h3>
                <p>{feat.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Binary Format Breakdown */}
        <section id="format" className="landing-section">
          <div className="landing-section-head">
            <span className="landing-eyebrow">Container Format</span>
            <h2>Inside a <span className="mono">.rxr</span> binary disk</h2>
            <p className="muted">
              Inspired by ZIP central directories — files append encrypted payloads, while the
              encrypted index updates atomically with <span className="mono">fsync</span>.
            </p>
          </div>

          <div className="rxr-diagram">
            <div className="rxr-block header">
              <div className="rxr-tag mono">HEADER • 256 B</div>
              <div className="rxr-title">REXORFS\0</div>
              <div className="rxr-desc">Salt, scrypt params, encrypted key verifier &amp; offsets</div>
            </div>
            <div className="rxr-block data">
              <div className="rxr-tag mono">DATA REGION</div>
              <div className="rxr-title">RXLF [ ] Encrypted Entries</div>
              <div className="rxr-desc">Optional zlib deflate + fresh 12B IV + AES-256-GCM ciphertext</div>
            </div>
            <div className="rxr-block index">
              <div className="rxr-tag mono">CENTRAL INDEX</div>
              <div className="rxr-title">Encrypted Directory</div>
              <div className="rxr-desc">Compressed JSON file table encrypted with the derived disk key</div>
            </div>
            <div className="rxr-block footer">
              <div className="rxr-tag mono">FOOTER • 13 B</div>
              <div className="rxr-title">RXEND</div>
              <div className="rxr-desc">Magic marker + uint64 index offset for integrity checks</div>
            </div>
          </div>
        </section>

        {/* SDK Section */}
        <section id="sdk" className="landing-section">
          <div className="landing-sdk-grid">
            <div>
              <span className="landing-eyebrow">Client SDK</span>
              <h2>Manage encrypted files in a few lines of TypeScript.</h2>
              <p className="muted">
                Zero-dependency <span className="mono">RexorClient</span> runs natively in Node
                22+, Bun, and modern browsers using standard <span className="mono">fetch</span>.
              </p>
              <div className="landing-sdk-actions">
                <button type="button" className="btn btn-primary" onClick={onOpenDashboard}>
                  Create an API Key →
                </button>
                <a href="/docs" target="_blank" rel="noreferrer" className="btn">
                  OpenAPI Spec ↗
                </a>
              </div>
            </div>

            <div className="terminal-card" style={{ margin: 0 }}>
              <div className="terminal-bar">
                <span className="terminal-label mono">example.ts</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => handleCopy('sdk', SDK_SNIPPET)}
                >
                  {copiedId === 'sdk' ? 'Copied ✓' : 'Copy'}
                </button>
              </div>
              <pre className="terminal-body mono">
                <code>{SDK_SNIPPET}</code>
              </pre>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container landing-footer-inner">
          <span className="muted">
            Rexor — Open Source Encrypted Filesystem (<span className="mono">MIT</span>)
          </span>
          <div className="landing-footer-links">
            <button type="button" className="landing-link-btn" onClick={onOpenDashboard}>
              Dashboard
            </button>
            <a href="/docs" target="_blank" rel="noreferrer">
              Swagger
            </a>
            <a href="/api/health" target="_blank" rel="noreferrer">
              Health
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

