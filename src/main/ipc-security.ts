import type { WebFrameMain } from 'electron';
import { APP_ORIGIN, devServer } from './renderer-origin';

/** Only the top-level renderer may use the preload bridge. */
export function isTrustedIpcSender(frame: WebFrameMain | null): boolean {
  if (!frame || frame.detached || frame.parent !== null) return false;
  return frame.origin === (devServer()?.origin ?? APP_ORIGIN);
}
