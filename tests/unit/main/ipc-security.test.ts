import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from 'electron';
import { isTrustedIpcSender } from '../../../src/main/ipc-security';

vi.mock('electron', () => ({ app: { isPackaged: false } }));

const frame = { origin: 'treenote://bundle', detached: false, parent: null };

describe('isTrustedIpcSender', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    Object.assign(app, { isPackaged: false });
  });

  it('only accepts the bundled main frame in production', () => {
    Object.assign(app, { isPackaged: true });
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173');
    expect(isTrustedIpcSender(frame as never)).toBe(true);
    expect(isTrustedIpcSender(null)).toBe(false);
    expect(isTrustedIpcSender({ ...frame, detached: true } as never)).toBe(false);
    expect(isTrustedIpcSender({ ...frame, parent: frame } as never)).toBe(false);
    for (const origin of [
      'null',
      'file://',
      'http://localhost:5173',
      'treenote://bundle.example',
    ]) {
      expect(isTrustedIpcSender({ ...frame, origin } as never)).toBe(false);
    }
  });

  it('only accepts the configured Vite origin in development', () => {
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173/');
    expect(isTrustedIpcSender({ ...frame, origin: 'http://localhost:5173' } as never)).toBe(true);
    expect(isTrustedIpcSender({ ...frame, origin: 'http://localhost:5174' } as never)).toBe(false);
    expect(isTrustedIpcSender(frame as never)).toBe(false);
  });

  it('never grants IPC access to a remote dev server', () => {
    vi.stubEnv('ELECTRON_RENDERER_URL', 'https://remote.example');
    expect(isTrustedIpcSender({ ...frame, origin: 'https://remote.example' } as never)).toBe(false);
  });
});
