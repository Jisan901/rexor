#!/usr/bin/env node

import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { generateId, hashPassword } from '../core/crypto';
import { RexorDatabase } from '../core/sqlite';
import { UserRole } from '../core/types';
import { ensureRexorDirs, getDbPath, getRexorHome } from '../server/config';
import { getDaemonStatus, startDaemon, stopDaemon } from './daemon';
import {
  ensureCliSchema,
  handleDecryptExtract,
  handleDiskCreate,
  handleDiskInfo,
  handleDiskList,
  handleDiskVerify,
} from './worker-commands';

const useColor = Boolean(process.stdout.isTTY && !process.env.NO_COLOR);

const c = {
  reset: useColor ? '\x1b[0m' : '',
  bold: useColor ? '\x1b[1m' : '',
  dim: useColor ? '\x1b[2m' : '',
  cyan: useColor ? '\x1b[36m' : '',
  green: useColor ? '\x1b[32m' : '',
  yellow: useColor ? '\x1b[33m' : '',
  red: useColor ? '\x1b[31m' : '',
};

interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

const VALUE_FLAGS = new Set([
  'user',
  'u',
  'password',
  'p',
  'port',
  'host',
  'role',
  'secret',
  'size',
  'from',
  'dec',
  'out',
  'o',
]);

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        const key = arg.slice(2, eqIdx);
        const value = arg.slice(eqIdx + 1);
        flags[key] = value;
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (VALUE_FLAGS.has(key) && next !== undefined && !next.startsWith('-')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
      continue;
    }

    if (arg.startsWith('-') && arg.length > 1) {
      const short = arg.slice(1);
      if (short.includes('=')) {
        const eqIdx = short.indexOf('=');
        flags[short.slice(0, eqIdx)] = short.slice(eqIdx + 1);
      } else if (VALUE_FLAGS.has(short) && argv[i + 1] !== undefined) {
        flags[short] = argv[i + 1];
        i += 1;
      } else {
        flags[short] = true;
      }
      continue;
    }

    positionals.push(arg);
  }

  return { positionals, flags };
}

function getStringFlag(flags: Record<string, string | boolean>, ...names: string[]): string | undefined {
  for (const name of names) {
    const val = flags[name];
    if (typeof val === 'string') {
      return val;
    }
  }
  return undefined;
}

function getBoolFlag(flags: Record<string, string | boolean>, ...names: string[]): boolean {
  return names.some((name) => flags[name] === true);
}

function getVersion(): string {
  try {
    const pkgPath = path.join(__dirname, '..', '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
    return pkg.version ?? '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function printHelp(): void {
  console.log(`
${c.bold}${c.cyan}Rexor${c.reset} ${c.dim}v${getVersion()}${c.reset} — Encrypted binary filesystem over HTTP

${c.bold}Usage:${c.reset}
  rexor <command> [options]

${c.bold}Commands:${c.reset}
  ${c.green}init${c.reset} --user <username> --password <pw> [--role admin|user]
      Initialize ~/.rexor/ and create or update a user account.

  ${c.green}create-user${c.reset} <username> <password> [--role user|admin]
      Create a new isolated user account (cannot access other users' disks).

  ${c.green}start daemon${c.reset} [-p|--port <port>] [--host <host>] [-f|--foreground]
      Start the Rexor API server and web dashboard (default port: 1122).
      Alias: ${c.dim}start demon${c.reset}

  ${c.green}stop${c.reset}
      Stop the running Rexor daemon.

  ${c.green}status${c.reset}
      Check whether the Rexor daemon is running.

  ${c.green}disk create${c.reset} <name> --secret <secret> [--size 2G]
      Create a new encrypted .rxr binary disk directly via worker pool.

  ${c.green}disk list${c.reset}
      List all encrypted disks registered in SQLite.

  ${c.green}disk info${c.reset} <id-or-name>
      Inspect binary container stats for a disk.

  ${c.green}disk verify${c.reset} <id-or-name> [--secret <secret>]
      Verify header, footer, and (optionally) encrypted index integrity.

  ${c.green}--dec${c.reset} <file.rxr> --secret <secret> [-o|--out <dir>]
      Offline decrypt & extract all files from a .rxr disk (no server required).

  ${c.green}update${c.reset} [--from <pkg-or-github-url>] [--dry-run]
      Update the global rexor CLI package (preserves ~/.rexor/ data).
      Restarts the daemon automatically if it was running.

  ${c.green}uninstall${c.reset} --keep-data | --clean [--dry-run]
      Stop daemon and remove the global rexor CLI package.
      ${c.dim}--keep-data${c.reset}  Preserve ~/.rexor/ (SQLite DB and encrypted .rxr disks)
      ${c.dim}--clean${c.reset}      Delete ~/.rexor/ (ALL users, keys, and encrypted disks)
      ${c.dim}--dry-run${c.reset}    Show what would be removed without making changes

${c.bold}Options:${c.reset}
  -h, --help       Show this help message
  -v, --version    Show version number

${c.bold}Environment:${c.reset}
  REXOR_HOME       Override data directory (default: ~/.rexor)
  REXOR_WORKERS    Number of worker threads for server (default: 2)
  NO_COLOR         Disable ANSI colors
`);
}

function handleInit(flags: Record<string, string | boolean>): void {
  const username = getStringFlag(flags, 'user', 'u');
  const password = getStringFlag(flags, 'password', 'p');
  const roleInput = getStringFlag(flags, 'role') ?? 'admin';

  if (!username || !username.trim()) {
    throw new Error('Missing required flag: --user <username> (or -u)');
  }
  if (!password || password.length < 4) {
    throw new Error('Missing or too short --password <pw> (minimum 4 characters)');
  }
  if (roleInput !== 'admin' && roleInput !== 'user') {
    throw new Error(`Invalid role "${roleInput}". Must be "admin" or "user".`);
  }

  const role: UserRole = roleInput;
  const cleanUsername = username.trim();

  ensureRexorDirs();
  const dbPath = getDbPath();
  const db = new RexorDatabase(dbPath);

  try {
    ensureCliSchema(db);
    const passwordHash = hashPassword(password);
    const now = new Date().toISOString();

    const existing = db.get<{ id: string }>(
      'SELECT id FROM users WHERE username = ?',
      [cleanUsername],
    );

    if (existing) {
      db.run(
        'UPDATE users SET password_hash = ?, role = ?, updated_at = ? WHERE id = ?',
        [passwordHash, role, now, existing.id],
      );
      console.log('');
      console.log(`${c.green}${c.bold}Updated user${c.reset} ${c.cyan}${cleanUsername}${c.reset}`);
      console.log(`  ID:   ${existing.id}`);
      console.log(`  Role: ${role}`);
      console.log(`  Home: ${getRexorHome()}`);
      console.log(`  DB:   ${dbPath}`);
      console.log('');
    } else {
      const id = generateId('usr');
      db.run(
        `INSERT INTO users (id, username, password_hash, role, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [id, cleanUsername, passwordHash, role, now, now],
      );
      console.log('');
      console.log(`${c.green}${c.bold}Initialized Rexor${c.reset}`);
      console.log(`  User: ${c.cyan}${cleanUsername}${c.reset} (${id})`);
      console.log(`  Role: ${role}`);
      console.log(`  Home: ${getRexorHome()}`);
      console.log(`  DB:   ${dbPath}`);
      console.log('');
    }
  } finally {
    db.close();
  }
}

function handleCreateUser(
  username: string | undefined,
  password: string | undefined,
  flags: Record<string, string | boolean>,
): void {
  const roleInput = getStringFlag(flags, 'role') ?? 'user';
  const cleanUsername = username?.trim();

  if (!cleanUsername) {
    throw new Error('Usage: rexor create-user <username> <password> [--role user|admin]');
  }
  if (!password || password.length < 4) {
    throw new Error('Password must be at least 4 characters.');
  }
  if (roleInput !== 'admin' && roleInput !== 'user') {
    throw new Error(`Invalid role "${roleInput}". Must be "admin" or "user".`);
  }

  ensureRexorDirs();
  const dbPath = getDbPath();
  const db = new RexorDatabase(dbPath);

  try {
    ensureCliSchema(db);
    const existing = db.get<{ id: string }>(
      'SELECT id FROM users WHERE username = ?',
      [cleanUsername],
    );
    if (existing) {
      throw new Error(
        `User "${cleanUsername}" already exists (ID: ${existing.id}). Use "rexor init --user ${cleanUsername} --password <new>" to reset its password.`,
      );
    }

    const id = generateId('usr');
    const passwordHash = hashPassword(password);
    const now = new Date().toISOString();
    const role: UserRole = roleInput;

    db.run(
      `INSERT INTO users (id, username, password_hash, role, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, cleanUsername, passwordHash, role, now, now],
    );

    console.log('');
    console.log(`${c.green}${c.bold}Created user${c.reset} ${c.cyan}${cleanUsername}${c.reset}`);
    console.log(`  ID:   ${id}`);
    console.log(`  Role: ${role}`);
    console.log(`  DB:   ${dbPath}`);
    console.log('');
  } finally {
    db.close();
  }
}

function getDefaultUpdateSource(): string {
  if (process.env.REXOR_UPDATE_SOURCE) {
    return process.env.REXOR_UPDATE_SOURCE;
  }
  try {
    const pkgPath = path.join(__dirname, '..', '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      repository?: string | { url?: string };
    };
    const repoUrl =
      typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
    if (repoUrl) {
      return repoUrl.replace(/^git\+/, '');
    }
  } catch {
    // Fallback to npm package name
  }
  return 'rexor@latest';
}

function getLinkedRepoRoot(): string | null {
  try {
    const pkgRoot = path.resolve(__dirname, '..', '..');
    const globalRootRes = spawnSync('npm', ['root', '-g'], { encoding: 'utf8' });
    if (globalRootRes.status !== 0) {
      return null;
    }
    const globalPkgPath = path.join(globalRootRes.stdout.trim(), 'rexor');
    if (fs.existsSync(globalPkgPath) && fs.lstatSync(globalPkgPath).isSymbolicLink()) {
      const target = fs.realpathSync(globalPkgPath);
      if (fs.existsSync(path.join(target, '.git'))) {
        return target;
      }
      return pkgRoot;
    }
  } catch {
    // Ignore inspection errors
  }
  return null;
}

function isGlobalRexorSymlink(): boolean {
  try {
    const globalRootRes = spawnSync('npm', ['root', '-g'], { encoding: 'utf8' });
    if (globalRootRes.status !== 0) {
      return false;
    }
    const globalPkgPath = path.join(globalRootRes.stdout.trim(), 'rexor');
    return fs.existsSync(globalPkgPath) && fs.lstatSync(globalPkgPath).isSymbolicLink();
  } catch {
    return false;
  }
}

async function handleUpdate(flags: Record<string, string | boolean>): Promise<void> {
  const fromFlag = getStringFlag(flags, 'from');
  const source = fromFlag ?? getDefaultUpdateSource();
  const dryRun = getBoolFlag(flags, 'dry-run');
  const status = getDaemonStatus();
  const wasRunning = status.running;
  const prevPort = status.port ?? 1122;
  const prevHost = status.host ?? '0.0.0.0';
  const linkedRepo = !fromFlag ? getLinkedRepoRoot() : null;
  const isSymlink = isGlobalRexorSymlink();

  console.log('');
  console.log(`${c.bold}Rexor Update${c.reset} ${dryRun ? `${c.yellow}(dry-run)${c.reset}` : ''}`);
  console.log(`  Current: v${getVersion()}`);
  console.log(`  Mode:    ${linkedRepo ? `linked repo (${linkedRepo})` : 'global npm package'}`);
  console.log(`  Source:  ${linkedRepo ? 'git pull --ff-only && npm run build' : source}`);
  console.log(`  Data:    preserved (${getRexorHome()})`);
  console.log('');

  if (wasRunning) {
    if (dryRun) {
      console.log(`  ${c.dim}[dry-run]${c.reset} Would stop daemon (PID ${status.pid})`);
    } else {
      const stopResult = await stopDaemon();
      console.log(`  ${c.green}✓${c.reset} ${stopResult.message}`);
    }
  }

  if (dryRun) {
    if (linkedRepo) {
      console.log(`  ${c.dim}[dry-run]${c.reset} Would run: git pull --ff-only && npm run build (in ${linkedRepo})`);
    } else {
      if (isSymlink) {
        console.log(`  ${c.dim}[dry-run]${c.reset} Would run: npm unlink -g rexor (removing existing symlink)`);
      }
      console.log(`  ${c.dim}[dry-run]${c.reset} Would run: npm install -g ${source}`);
    }
    if (wasRunning) {
      console.log(`  ${c.dim}[dry-run]${c.reset} Would restart daemon on ${prevHost}:${prevPort}`);
    }
    console.log('');
    console.log(`${c.yellow}Dry run complete. No changes were made.${c.reset}`);
    console.log('');
    return;
  }

  if (linkedRepo) {
    const pullRes = spawnSync('git', ['pull', '--ff-only'], {
      cwd: linkedRepo,
      stdio: 'inherit',
    });
    if (pullRes.status !== 0) {
      throw new Error(`git pull failed (exit code ${pullRes.status ?? 1}).`);
    }
    const buildRes = spawnSync('npm', ['run', 'build'], {
      cwd: linkedRepo,
      stdio: 'inherit',
    });
    if (buildRes.status !== 0) {
      throw new Error(`npm run build failed (exit code ${buildRes.status ?? 1}).`);
    }
    console.log(`  ${c.green}✓${c.reset} Updated and rebuilt linked repo at ${linkedRepo}`);
  } else {
    if (isSymlink) {
      // npm install -g throws ENOTDIR when overwriting an npm-link symlink
      spawnSync('npm', ['unlink', '-g', 'rexor'], { stdio: 'inherit' });
    }
    const res = spawnSync('npm', ['install', '-g', source], { stdio: 'inherit' });
    if (res.status !== 0) {
      throw new Error(`Update failed (npm exited with code ${res.status ?? 1}).`);
    }
    console.log(`  ${c.green}✓${c.reset} Updated global rexor package from ${source}`);
  }

  if (wasRunning) {
    await startDaemon(prevPort, prevHost, false);
  } else {
    console.log('');
    console.log(`${c.green}${c.bold}Rexor update complete.${c.reset}`);
    console.log('');
  }
}

async function handleUninstall(flags: Record<string, string | boolean>): Promise<void> {
  const keepData = getBoolFlag(flags, 'keep-data');
  const clean = getBoolFlag(flags, 'clean');
  const dryRun = getBoolFlag(flags, 'dry-run');

  if (keepData && clean) {
    throw new Error('Flags --keep-data and --clean are mutually exclusive. Choose one.');
  }
  if (!keepData && !clean) {
    throw new Error('Specify either --keep-data (preserve disks & DB) or --clean (delete all data).');
  }

  const rexorHome = getRexorHome();
  const status = getDaemonStatus();

  console.log('');
  console.log(`${c.bold}Rexor Uninstall${c.reset} ${dryRun ? `${c.yellow}(dry-run)${c.reset}` : ''}`);
  console.log(`  Mode: ${clean ? `${c.red}--clean (delete all data)${c.reset}` : `${c.green}--keep-data (preserve data)${c.reset}`}`);
  console.log(`  Home: ${rexorHome}`);
  console.log('');

  // 1. Stop daemon if running
  if (status.running) {
    if (dryRun) {
      console.log(`  ${c.dim}[dry-run]${c.reset} Would stop daemon (PID ${status.pid})`);
    } else {
      const stopResult = await stopDaemon();
      console.log(`  ${c.green}✓${c.reset} ${stopResult.message}`);
    }
  } else {
    console.log(`  ${c.dim}-${c.reset} Daemon is not running`);
  }

  // 2. Delete or preserve data directory
  if (clean) {
    if (fs.existsSync(rexorHome)) {
      if (dryRun) {
        console.log(`  ${c.dim}[dry-run]${c.reset} Would delete ${rexorHome}`);
      } else {
        fs.rmSync(rexorHome, { recursive: true, force: true });
        console.log(`  ${c.green}✓${c.reset} Deleted data directory: ${rexorHome}`);
      }
    } else {
      console.log(`  ${c.dim}-${c.reset} Data directory not found: ${rexorHome}`);
    }
  } else {
    console.log(`  ${c.cyan}•${c.reset} Preserved data directory: ${rexorHome}`);
  }

  // 3. Uninstall global npm package
  if (dryRun) {
    console.log(`  ${c.dim}[dry-run]${c.reset} Would run: npm uninstall -g rexor`);
  } else {
    const res = spawnSync('npm', ['uninstall', '-g', 'rexor'], { stdio: 'inherit' });
    if (res.status === 0) {
      console.log(`  ${c.green}✓${c.reset} Removed global rexor CLI package`);
    } else {
      console.log(`  ${c.yellow}!${c.reset} Global npm uninstall skipped or failed (run "npm uninstall -g rexor" manually if needed).`);
    }
  }

  console.log('');
  console.log(
    dryRun
      ? `${c.yellow}Dry run complete. No changes were made.${c.reset}`
      : `${c.green}${c.bold}Rexor uninstall complete.${c.reset}`,
  );
  console.log('');
}

async function main(): Promise<void> {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0];

  if (getBoolFlag(flags, 'version', 'v')) {
    console.log(getVersion());
    return;
  }

  const decFile = getStringFlag(flags, 'dec');
  if (decFile) {
    const secret = getStringFlag(flags, 'secret');
    if (!secret) {
      throw new Error('Missing required flag: --secret <secret>');
    }
    const outDir = getStringFlag(flags, 'out', 'o');
    await handleDecryptExtract(decFile, secret, outDir);
    return;
  }

  if (!cmd || cmd === 'help' || getBoolFlag(flags, 'help', 'h')) {
    printHelp();
    return;
  }

  switch (cmd) {
    case 'init': {
      handleInit(flags);
      return;
    }

    case 'create-user': {
      handleCreateUser(positionals[1], positionals[2], flags);
      return;
    }

    case 'start': {
      const sub = positionals[1];
      if (sub && sub !== 'daemon' && sub !== 'demon') {
        throw new Error(`Unknown start target "${sub}". Use: rexor start daemon -p 1122`);
      }

      const portRaw = getStringFlag(flags, 'port', 'p') ?? '1122';
      const port = Number.parseInt(portRaw, 10);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`Invalid port "${portRaw}". Must be an integer between 1 and 65535.`);
      }

      const host = getStringFlag(flags, 'host') ?? '0.0.0.0';
      const foreground = getBoolFlag(flags, 'foreground', 'f');
      await startDaemon(port, host, foreground);
      return;
    }

    case 'stop': {
      const result = await stopDaemon();
      console.log(result.stopped ? `${c.green}${result.message}${c.reset}` : `${c.yellow}${result.message}${c.reset}`);
      return;
    }

    case 'status': {
      const status = getDaemonStatus();
      console.log('');
      if (status.running) {
        const displayHost =
          status.host === '0.0.0.0' || status.host === '::' || !status.host
            ? 'localhost'
            : status.host;
        const portPart = status.port ? `:${status.port}` : '';
        console.log(`${c.green}${c.bold}Rexor daemon is running${c.reset}`);
        console.log(`  PID:  ${status.pid}`);
        if (status.port) {
          console.log(`  URL:  http://${displayHost}${portPart}`);
          console.log(`  Docs: http://${displayHost}${portPart}/docs`);
        }
        console.log(`  Logs: ${status.logPath}`);
      } else {
        console.log(`${c.yellow}Rexor daemon is not running${c.reset}`);
        console.log(`  Logs: ${status.logPath}`);
      }
      console.log('');
      return;
    }

    case 'disk': {
      const sub = positionals[1];
      switch (sub) {
        case 'create': {
          const name = positionals[2];
          const secret = getStringFlag(flags, 'secret');
          const sizeArg = getStringFlag(flags, 'size');
          if (!name) {
            throw new Error('Usage: rexor disk create <name> --secret <secret> [--size 2G]');
          }
          if (!secret) {
            throw new Error('Missing required flag: --secret <secret>');
          }
          await handleDiskCreate(name, secret, sizeArg);
          return;
        }

        case 'list': {
          handleDiskList();
          return;
        }

        case 'info': {
          const idOrName = positionals[2];
          if (!idOrName) {
            throw new Error('Usage: rexor disk info <id-or-name>');
          }
          await handleDiskInfo(idOrName);
          return;
        }

        case 'verify': {
          const idOrName = positionals[2];
          if (!idOrName) {
            throw new Error('Usage: rexor disk verify <id-or-name> [--secret <secret>]');
          }
          const secret = getStringFlag(flags, 'secret');
          const valid = await handleDiskVerify(idOrName, secret);
          if (!valid) {
            process.exitCode = 1;
          }
          return;
        }

        case 'update': {
      await handleUpdate(flags);
      return;
    }

    case 'uninstall': {
      await handleUninstall(flags);
      return;
    }

    default: {
          throw new Error(
            `Unknown disk subcommand "${sub ?? ''}". Available: create, list, info, verify`,
          );
        }
      }
    }

    case 'update': {
      await handleUpdate(flags);
      return;
    }

    case 'uninstall': {
      await handleUninstall(flags);
      return;
    }

    default: {
      throw new Error(`Unknown command "${cmd}". Run "rexor --help" for usage.`);
    }
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`${c.red}${c.bold}Error:${c.reset} ${message}`);
  process.exit(1);
});

