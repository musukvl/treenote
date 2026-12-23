import { app } from 'electron';

export const APP_SCHEME = 'treenote';
export const APP_HOST = 'bundle';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

/** Packaged builds must never load a dev server from the launch environment. */
export function devServer(): URL | null {
  if (app.isPackaged || !process.env.ELECTRON_RENDERER_URL) return null;
  try {
    const url = new URL(process.env.ELECTRON_RENDERER_URL);
    if (
      ['http:', 'https:'].includes(url.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    )
      return url;
  } catch {
    // Fall back to the bundled renderer.
  }
  return null;
}
