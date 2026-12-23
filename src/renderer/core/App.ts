import { Component } from './Component';
import { Events } from './Events';
import { Vault } from './Vault';
import { Workspace } from './Workspace';
import { HotkeyManager } from './HotkeyManager';
import { Logger } from './Logger';
import { ElectronStorageAdapter } from './ElectronStorageAdapter';
import type { StorageAdapter } from './StorageAdapter';

/**
 * Root object that orchestrates all subsystems.
 * Mirrors Obsidian's App class.
 */
export class App extends Component {
  readonly events: Events;
  readonly vault: Vault;
  readonly workspace: Workspace;
  readonly hotkeys: HotkeyManager;
  readonly logger: Logger;
  readonly rootEl: HTMLElement;

  constructor(rootEl: HTMLElement, storage?: StorageAdapter) {
    super();
    this.rootEl = rootEl;

    // Create subsystems (order matters)
    this.events = new Events();
    this.logger = new Logger();
    this.vault = this.addChild(new Vault(this, storage ?? new ElectronStorageAdapter()));
    this.hotkeys = this.addChild(new HotkeyManager(this));
    this.workspace = this.addChild(new Workspace(this));
  }

  async onload(): Promise<void> {
    this.logger.debug('App', 'Loading...');
    await this.vault.loadData();
    this.registerGlobalHotkeys();
    this.registerMenuActions();
    this.registerExternalOpen();
    this.registerQuitFlush();
    this.logger.debug('App', 'Loaded successfully.');
  }

  onunload(): void {
    this.logger.debug('App', 'Unloading...');
  }

  private registerQuitFlush(): void {
    if (!window.api?.onPrepareQuit) return;

    const unsubscribe = window.api.onPrepareQuit(async () => {
      try {
        await this.vault.saveNow();
      } catch (err) {
        this.logger.error('App', 'Failed to flush saves before quit', err);
      } finally {
        window.api.readyToQuit();
      }
    });

    this.register(unsubscribe);
  }

  private registerGlobalHotkeys(): void {
    this.hotkeys.registerHotkey('Ctrl+S', 'Save', () => this.vault.saveNow());
    this.hotkeys.registerHotkey('Ctrl+N', 'New Note', () => this.workspace.createNote());
    this.hotkeys.registerHotkey('Ctrl+Shift+N', 'New Child Note', () =>
      this.workspace.createChildNote(),
    );
    this.hotkeys.registerHotkey('F2', 'Rename Note', () => this.workspace.renameActiveNote());
    this.hotkeys.registerHotkey('Delete', 'Delete Note', () => this.workspace.deleteActiveNote(), {
      when: 'tree',
    });
    this.hotkeys.registerHotkey('Ctrl+F', 'Search', () => this.workspace.focusSearch());
    this.hotkeys.registerHotkey('Ctrl+1', 'Focus Tree', () => this.workspace.focusView('tree'));
    this.hotkeys.registerHotkey('Ctrl+2', 'Focus Editor', () => this.workspace.focusView('editor'));
    this.hotkeys.registerHotkey('Ctrl+3', 'Focus Search', () => this.workspace.focusView('search'));
    this.hotkeys.registerHotkey('Escape', 'Focus Tree', () => this.workspace.focusView('tree'));
  }

  private registerMenuActions(): void {
    if (!window.api?.onMenuAction) return;

    const unsubscribe = window.api.onMenuAction((action: string) => {
      switch (action) {
        case 'new-note':
          this.workspace.createNote();
          break;
        case 'new-child-note':
          this.workspace.createChildNote();
          break;
        case 'open-file':
          void this.openFile();
          break;
        case 'save':
          this.vault.saveNow();
          break;
        case 'find':
          this.workspace.focusSearch();
          break;
        case 'focus-tree':
          this.workspace.focusView('tree');
          break;
        case 'focus-editor':
          this.workspace.focusView('editor');
          break;
        case 'focus-search':
          this.workspace.focusView('search');
          break;
      }
    });

    this.register(unsubscribe);
  }

  private registerExternalOpen(): void {
    if (!window.api?.onExternalOpen) return;

    const unsubscribe = window.api.onExternalOpen((filePath: string) => {
      void this.openExternalFile(filePath);
    });

    this.register(unsubscribe);
  }

  /** Open a file requested by the OS (double-click / "Open with"). */
  private async openExternalFile(filePath: string): Promise<void> {
    await this.vault.saveNow();
    try {
      await window.api.openPath(filePath);
      await this.vault.loadData();
      this.events.trigger('active-note-change', null);
    } catch (err) {
      this.logger.error('App', 'Failed to open file from OS', err);
    }
  }

  private async openFile(): Promise<void> {
    await this.vault.saveNow();
    try {
      const filePath = await window.api.openFile();
      if (!filePath) return;

      await this.vault.loadData();
      this.events.trigger('active-note-change', null);
    } catch (err) {
      this.logger.error('App', 'Failed to open file', err);
    }
  }
}
