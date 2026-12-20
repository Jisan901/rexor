import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export function getRexorHome(): string {
  return process.env.REXOR_HOME || path.join(os.homedir(), '.rexor');
}

export function getDbPath(): string {
  return path.join(getRexorHome(), 'rexor.db');
}

export function getDisksDir(): string {
  return path.join(getRexorHome(), 'disks');
}

export function getPidPath(): string {
  return path.join(getRexorHome(), 'rexor.pid');
}

export function getLogPath(): string {
  return path.join(getRexorHome(), 'rexor.log');
}

export function getWebDistDir(): string {
  return path.join(__dirname, '..', 'web');
}

export function ensureRexorDirs(): void {
  const home = getRexorHome();
  const disksDir = getDisksDir();
  if (!fs.existsSync(home)) {
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  }
  if (!fs.existsSync(disksDir)) {
    fs.mkdirSync(disksDir, { recursive: true, mode: 0o700 });
  }
}
