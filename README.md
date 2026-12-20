# Rexor

**Rexor** is a lightweight, open-source, zero-knowledge encrypted filesystem over the internet.

Each disk is a **2 GiB sparse ZIP-like binary container (`.rxr`)** where both file payloads and the encrypted central directory index are protected with **AES-256-GCM** and **scrypt** key derivation. Disk passphrases are never persisted to SQLite or disk — keys live only in memory while a disk is unlocked and are zeroed on lock or shutdown.

## Features

- **2 GiB Binary Disk Containers (`.rxr`)** — Header (`REXORFS\0`), append-only encrypted local entries (`RXLF`), optional zlib compression, AES-256-GCM encrypted index (central directory), and footer (`RXEND`).
- **Worker-Thread Engine** — Offloads scrypt, AES-256-GCM, compression, and disk I/O to a managed `worker_threads` pool so the HTTP server stays responsive.
- **Zero-Dependency SQLite Adapter** — Automatically uses `node:sqlite` on Node 22.5+ and `bun:sqlite` on Bun. Zero native compilation (`node-gyp`) required.
- **NestJS REST API + Swagger UI** — Full OpenAPI documentation served at `/docs`.
- **Lightweight Static React Dashboard** — Sleek dark UI served directly by NestJS at `/` for managing disks, files, and RBAC API keys.
- **RBAC API Keys & Client SDK** — Zero-dependency `RexorClient` (Node, Bun, browser) using scoped `read`, `write`, `delete`, `admin` API keys (`rxr_...`).
- **Single CLI (`rexor`)** — Initialize users, run/stop the background daemon, and inspect disks from one binary.

## Installation

From GitHub:

```bash
npm i -g github:Jisan901/rexor
```

Or locally from source:

```bash
git clone https://github.com/Jisan901/rexor.git
cd rexor
npm install
npm run build
npm link
```

Requires Node.js `>= 22.5.0` (or Bun).

## Quick Start

### 1. Initialize admin user & SQLite store

```bash
rexor init --user xyz9087 --password admin

# Create additional isolated users (each user can only access their own disks)
rexor create-user jisan 123456
```

### 2. Start the daemon

```bash
rexor start daemon -p 1122
# alias also supported: rexor start demon -p 1122
```

- **Dashboard**: `http://localhost:1122`
- **Swagger Docs**: `http://localhost:1122/docs`
- **Health Check**: `http://localhost:1122/api/health`

### 3. Manage daemon & disks

```bash
rexor status
rexor stop

# Update global CLI (preserves ~/.rexor/ data & restarts daemon if running)
rexor update
rexor update --from github:Jisan901/rexor

# Uninstall global CLI
rexor uninstall --keep-data   # preserve DB & encrypted .rxr disks
rexor uninstall --clean       # delete ALL data in ~/.rexor/

# Direct CLI worker disk commands (no running server required)
rexor disk create vault-1 --secret "my-strong-passphrase" --size 2G
rexor disk list
rexor disk info vault-1
rexor disk verify vault-1 --secret "my-strong-passphrase"

# Offline decrypt & extract a .rxr file (no server or SQLite required)
rexor --dec some.rxr --secret "my-strong-passphrase"
rexor --dec some.rxr --secret "my-strong-passphrase" --out ./extracted
```

## Client SDK

```ts
import { RexorClient } from 'rexor';

const client = new RexorClient({
  baseUrl: 'http://localhost:1122',
  apiKey: 'rxr_your_scoped_api_key',
});

const files = await client.listFiles('<disk-id>');
await client.uploadFile('<disk-id>', '/notes/hello.txt', 'Encrypted hello!', 'text/plain');
const { data } = await client.downloadFile('<disk-id>', '/notes/hello.txt');
console.log(new TextDecoder().decode(data));
```

## Security Model

- **Passwords**: `scrypt` with random 16-byte salt, compared with `crypto.timingSafeEqual`.
- **API Keys**: Stored only as SHA-256 hashes; raw `rxr_...` key is shown once on creation.
- **Disk Encryption**: Per-disk 32-byte random salt, `scrypt` (`N=16384, r=8, p=1`), `AES-256-GCM` with fresh 12-byte IV per file and index write.
- **In-Memory Vault**: Derived disk keys are held only in RAM while unlocked and zeroed (`Buffer.fill(0)`) on lock or process shutdown.

## Development

```bash
npm run build        # Build server, CLI, SDK (tsc) + React dashboard (vite)
npm run build:server # Build TypeScript backend/CLI/SDK only
npm run build:web    # Build React dashboard only
npm run dev:web      # Vite dev server proxying /api and /docs to :1122
```

## Storage Layout

By default Rexor stores runtime state in `~/.rexor/` (override with `REXOR_HOME`):

```
~/.rexor/
├── rexor.db         # SQLite database (users, sessions, disks, api_keys)
├── disks/*.rxr      # Encrypted binary disk images
├── rexor.pid.json   # Daemon PID metadata
└── rexor.log        # Daemon logs
```

## License

MIT

