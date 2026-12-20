import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { ensureRexorDirs, getLogPath, getPidPath, getRexorHome } from '../server/config';
import { startServer } from '../server/main';

export interface PidFileData {
  pid: number;
  port?: number;
  host?: string;
  startedAt?: string;
}

export interface DaemonStatus {
  running: boolean;
  pid?: number;
  port?: number;
  host?: string;
  logPath: string;
}

function readPidFile(): PidFileData | null {
  const pidPath = getPidPath();
  if (!fs.existsSync(pidPath)) {
    return null;
  }

  try {
    const raw = fs.readFileSync(pidPath, 'utf8').trim();
    if (!raw) {
      return null;
    }

    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw) as Partial<PidFileData>;
      if (typeof parsed.pid === 'number' && Number.isInteger(parsed.pid) && parsed.pid > 0) {
        return {
          pid: parsed.pid,
          port: typeof parsed.port === 'number' ? parsed.port : undefined,
          host: typeof parsed.host === 'string' ? parsed.host : undefined,
          startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : undefined,
        };
      }
      return null;
    }

    const numericPid = Number.parseInt(raw, 10);
    if (Number.isInteger(numericPid) && numericPid > 0) {
      return { pid: numericPid };
    }
    return null;
  } catch {
    return null;
  }
}

function removePidFile(): void {
  const pidPath = getPidPath();
  try {
    if (fs.existsSync(pidPath)) {
      fs.unlinkSync(pidPath);
    }
  } catch {
    // Ignore cleanup errors
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    // EPERM means the process exists, we just lack permission to signal it
    return code === 'EPERM';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getDaemonStatus(): DaemonStatus {
  const logPath = getLogPath();
  const data = readPidFile();
  if (!data) {
    return { running: false, logPath };
  }

  if (!isProcessAlive(data.pid)) {
    return { running: false, logPath };
  }

  return {
    running: true,
    pid: data.pid,
    port: data.port,
    host: data.host,
    logPath,
  };
}

export async function startDaemon(
  port: number,
  host: string,
  foreground: boolean,
): Promise<void> {
  ensureRexorDirs();

  if (foreground) {
    await startServer(port, host);
    return;
  }

  const existing = getDaemonStatus();
  if (existing.running && existing.pid) {
    const activePort = existing.port ?? port;
    throw new Error(
      `Rexor daemon is already running (PID ${existing.pid}, http://localhost:${activePort}). Run "rexor stop" first.`,
    );
  }

  // Clean up any stale PID file before spawning
  removePidFile();

  const logPath = getLogPath();
  const pidPath = getPidPath();
  const scriptPath = path.join(__dirname, 'index.js');

  const logFd = fs.openSync(logPath, 'a');
  const child = spawn(
    process.execPath,
    [scriptPath, 'start', 'daemon', '--foreground', '-p', String(port), '--host', host],
    {
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: { ...process.env },
    },
  );

  if (!child.pid) {
    fs.closeSync(logFd);
    throw new Error('Failed to spawn Rexor daemon process.');
  }

  const pidData: PidFileData = {
    pid: child.pid,
    port,
    host,
    startedAt: new Date().toISOString(),
  };

  fs.writeFileSync(pidPath, JSON.stringify(pidData, null, 2), { mode: 0o600 });
  fs.closeSync(logFd);
  child.unref();

  const displayHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
  const baseUrl = `http://${displayHost}:${port}`;

  console.log('');
  console.log('Rexor daemon started');
  console.log(`  PID:        ${child.pid}`);
  console.log(`  Home:       ${getRexorHome()}`);
  console.log(`  Dashboard:  ${baseUrl}`);
  console.log(`  Swagger:    ${baseUrl}/docs`);
  console.log(`  Logs:       ${logPath}`);
  console.log('');
}

export async function stopDaemon(): Promise<{ stopped: boolean; pid?: number; message: string }> {
  const data = readPidFile();
  if (!data) {
    return { stopped: false, message: 'Rexor daemon is not running (no PID file found).' };
  }

  if (!isProcessAlive(data.pid)) {
    removePidFile();
    return {
      stopped: false,
      pid: data.pid,
      message: `Removed stale PID file for process ${data.pid}. Daemon was not running.`,
    };
  }

  try {
    process.kill(data.pid, 'SIGTERM');
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ESRCH') {
      removePidFile();
      return { stopped: true, pid: data.pid, message: `Rexor daemon (PID ${data.pid}) already exited.` };
    }
    throw err;
  }

  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (!isProcessAlive(data.pid)) {
      removePidFile();
      return { stopped: true, pid: data.pid, message: `Rexor daemon (PID ${data.pid}) stopped.` };
    }
    await sleep(100);
  }

  try {
    process.kill(data.pid, 'SIGKILL');
    await sleep(100);
  } catch {
    // Ignore if already gone
  }

  removePidFile();
  return { stopped: true, pid: data.pid, message: `Rexor daemon (PID ${data.pid}) stopped (SIGKILL).` };
}

