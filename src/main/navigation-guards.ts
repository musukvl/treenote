import { app, type WebContents } from 'electron';
import { devServer } from './renderer-origin';

/** Production never needs renderer-initiated navigation. */
export function isAllowedNavigation(navigationUrl: string): boolean {
  const server = devServer();
  if (!server) return false;
  try {
    const target = new URL(navigationUrl);
    return target.protocol === server.protocol && target.origin === server.origin;
  } catch {
    return false;
  }
}

function attachNavigationGuards(contents: WebContents): void {
  contents.on('will-frame-navigate', (event) => {
    if (!event.isMainFrame || !isAllowedNavigation(event.url)) event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

export function registerNavigationGuards(): void {
  app.on('web-contents-created', (_event, contents) => {
    attachNavigationGuards(contents);
  });
}
