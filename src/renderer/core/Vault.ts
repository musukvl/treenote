import { Component } from './Component';
import type { App } from './App';
import type { StorageAdapter } from './StorageAdapter';
import type { NoteNode, TreeData } from '../models/NoteNode';
import { createNoteNode, createWelcomeData } from '../models/NoteNode';
import { validateTreeData } from '../models/validate';
import { migrateTreeData } from '../../shared/migrate-tree-data';
import { removeNodeById, insertNode } from '../helpers/tree-utils';
import { debounce } from '../helpers/debounce';

const AUTO_SAVE_DELAY = 2000;
const SAVE_ERROR_DIALOG_THRESHOLD = 2;

/**
 * Data persistence layer.
 * Manages the note tree in memory and coordinates with the main process for file I/O.
 */
export class Vault extends Component {
  private app: App;
  private storage: StorageAdapter;
  private _data: TreeData | null = null;
  private _dirty = false;
  private autosave: 'ask' | 'enabled' | 'disabled' = 'ask';
  private needsInitialSave = false;
  private recoverOnSave = false;
  private pendingSave: Promise<void> | null = null;
  private revision = 0;
  private _debouncedSave: ReturnType<typeof debounce>;
  private _index: Map<string, NoteNode> = new Map();
  private _consecutiveSaveErrors = 0;

  constructor(
    app: App,
    storage: StorageAdapter,
    private readonly confirmAutosave: (filePath: string) => Promise<boolean>,
  ) {
    super();
    this.app = app;
    this.storage = storage;
    this._debouncedSave = debounce(() => this.save('automatic'), AUTO_SAVE_DELAY);
  }

  get root(): NoteNode | null {
    return this._data?.root ?? null;
  }

  get data(): TreeData | null {
    return this._data;
  }

  get isDirty(): boolean {
    return this._dirty;
  }

  get autosaveDisabled(): boolean {
    return this.autosave === 'disabled';
  }

  get hasSavedData(): boolean {
    return !this.needsInitialSave;
  }

  onload(): void {
    this.register(() => {
      this._debouncedSave.cancel();
    });
  }

  /** Load data from file via IPC. Creates welcome data if no file exists. */
  async loadData(): Promise<void> {
    this._debouncedSave.cancel();
    this.autosave = 'ask';
    this._dirty = false;
    this.needsInitialSave = false;
    this.recoverOnSave = false;
    this._consecutiveSaveErrors = 0;
    this.app.logger.debug('Vault', 'Loading data...');
    try {
      const raw = await this.storage.load();
      if (raw) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch (err) {
          await this.recoverFromCorruptFile('Data file is not valid JSON.', err);
          return;
        }

        const validated = validateTreeData(parsed);
        if (!validated) {
          await this.recoverFromCorruptFile('Data file has an invalid TreeNote structure.');
          return;
        }

        const { data, migrated } = migrateTreeData(validated);
        this._data = data;
        this.rebuildIndex();

        if (migrated) {
          this.app.logger.info('Vault', `Migrated data file to version ${data.metadata.version}.`);
          this.needsInitialSave = true;
        } else {
          this.app.logger.debug('Vault', `Loaded ${this.countNodes()} notes.`);
        }

        this.app.events.trigger('data-loaded', this._data);
        return;
      }

      this.createFreshWelcomeData('Created welcome note.');
    } catch (err) {
      this.app.logger.error('Vault', 'Failed to load data', err);
      await this.recoverFromCorruptFile('Failed to read the data file.', err);
    }
  }

  private async recoverFromCorruptFile(reason: string, err?: unknown): Promise<void> {
    if (err) {
      this.app.logger.error('Vault', reason, err);
    } else {
      this.app.logger.error('Vault', reason);
    }

    // Even recovery must leave the original in place until the user permits a write.
    this.recoverOnSave = true;
    try {
      await this.storage.showError(
        'Invalid data file',
        reason +
          '\n\nThe original is unchanged. Saving these new notes will move it to a .corrupt backup first.',
      );
    } catch (dialogErr) {
      this.app.logger.error('Vault', 'Failed to show corrupt-file dialog', dialogErr);
    }

    this.createFreshWelcomeData('Created welcome note after corrupt-file recovery.');
  }

  private createFreshWelcomeData(logMessage: string): void {
    this._data = createWelcomeData();
    this.needsInitialSave = true;
    this.rebuildIndex();
    this.app.logger.debug('Vault', logMessage);
    this.app.events.trigger('data-loaded', this._data);
  }

  // --- CRUD Operations ---

  createNote(parentId: string, name: string): NoteNode {
    const parent = this.findNode(parentId);
    if (!parent) throw new Error(`Parent node not found: ${parentId}`);
    const node = createNoteNode(name, parentId);
    parent.children.push(node);
    this.indexNode(node);
    this.markDirty();
    this.app.events.trigger('note-created', node);
    this.app.events.trigger('tree-changed');
    return node;
  }

  renameNote(nodeId: string, newName: string): void {
    const node = this.findNode(nodeId);
    if (!node) throw new Error(`Node not found: ${nodeId}`);
    node.name = newName;
    node.updatedAt = Date.now();
    this.markDirty();
    this.app.events.trigger('note-renamed', nodeId, newName);
    this.app.events.trigger('tree-changed');
  }

  updateContent(nodeId: string, content: string): void {
    const node = this.findNode(nodeId);
    if (!node) return;
    node.content = content;
    node.updatedAt = Date.now();
    this.markDirty();
    this.app.events.trigger('note-content-changed', nodeId, content);
  }

  deleteNote(nodeId: string): boolean {
    if (!this._data) return false;
    if (nodeId === this._data.root.id) return false;
    const node = this.findNode(nodeId);
    const removed = removeNodeById(this._data.root, nodeId);
    if (removed) {
      if (node) this.unindexNode(node);
      this.markDirty();
      this.app.events.trigger('note-deleted', nodeId);
      this.app.events.trigger('tree-changed');
    }
    return removed;
  }

  moveNote(nodeId: string, newParentId: string, newIndex?: number): boolean {
    if (!this._data) return false;
    const node = this.findNode(nodeId);
    if (!node) return false;
    if (this.isDescendant(nodeId, newParentId)) return false;

    const previousParentId = node.parentId;
    const previousParent = previousParentId ? this.findNode(previousParentId) : null;
    const originalIndex = previousParent
      ? previousParent.children.findIndex((child) => child.id === nodeId)
      : -1;

    const removed = removeNodeById(this._data.root, nodeId);
    if (!removed) return false;

    let targetIndex = newIndex;
    if (targetIndex !== undefined && previousParentId === newParentId && originalIndex >= 0) {
      if (targetIndex > originalIndex) {
        targetIndex -= 1;
      }
    }

    const success = insertNode(this._data.root, newParentId, node, targetIndex);
    if (success) {
      node.parentId = newParentId;
      const parent = this.findNode(newParentId);
      const finalIndex = parent
        ? parent.children.findIndex((child) => child.id === nodeId)
        : undefined;
      this.markDirty();
      this.app.events.trigger('note-moved', nodeId, newParentId, finalIndex);
      this.app.events.trigger('tree-changed');
      return true;
    }

    if (previousParentId) {
      insertNode(this._data.root, previousParentId, node);
    }
    return false;
  }

  findNode(nodeId: string): NoteNode | null {
    if (!this._data) return null;
    return this._index.get(nodeId) ?? null;
  }

  // --- Index ---

  private rebuildIndex(): void {
    this._index.clear();
    if (!this._data) return;
    const walk = (node: NoteNode): void => {
      this._index.set(node.id, node);
      for (const child of node.children) walk(child);
    };
    walk(this._data.root);
  }

  private indexNode(node: NoteNode): void {
    this._index.set(node.id, node);
    for (const child of node.children) this.indexNode(child);
  }

  private unindexNode(node: NoteNode): void {
    this._index.delete(node.id);
    for (const child of node.children) this.unindexNode(child);
  }

  // --- Persistence ---

  /** Update expansion state for a node and mark dirty for save. */
  setExpanded(nodeId: string, expanded: boolean): void {
    const node = this.findNode(nodeId);
    if (!node) return;
    node.isExpanded = expanded;
    this.markDirty();
  }

  private markDirty(): void {
    this.revision++;
    this._dirty = true;
    this.app.events.trigger('save-status-change', 'unsaved');
    if (!this.autosaveDisabled) this._debouncedSave();
  }

  /** File → Save and Ctrl/Cmd+S are explicit one-off writes. */
  async saveNow(): Promise<void> {
    this._debouncedSave.cancel();
    await this.save('manual');
  }

  /** A cancelled first prompt or a failed write must not close the file under the user. */
  async prepareToLeave(): Promise<boolean> {
    this._debouncedSave.cancel();
    const alreadyDisabled = this.autosaveDisabled;
    await this.save('automatic');
    return !this._dirty || alreadyDisabled;
  }

  private async save(mode: 'manual' | 'automatic'): Promise<void> {
    // Include the prompt in the queue, so a concurrent quit cannot bypass it.
    while (this.pendingSave) await this.pendingSave;
    if (!this._dirty && !(mode === 'manual' && this.needsInitialSave)) return;
    if (mode === 'automatic' && this.autosaveDisabled) return;
    this.pendingSave = this.writeSnapshot(mode).finally(() => {
      this.pendingSave = null;
    });
    await this.pendingSave;
  }

  private async writeSnapshot(mode: 'manual' | 'automatic'): Promise<void> {
    if (!this._data) return;
    if (mode === 'automatic' && this.autosave === 'ask') {
      let approved = false;
      try {
        approved = await this.confirmAutosave(await this.storage.getPath());
      } catch (err) {
        this.app.logger.error('Vault', 'Could not confirm autosave', err);
      }
      this.autosave = approved ? 'enabled' : 'disabled';
      if (!approved) {
        this._debouncedSave.cancel();
        this.app.events.trigger('save-status-change', 'unsaved');
        return;
      }
    }

    const revision = this.revision;
    this.app.events.trigger('save-status-change', 'saving');
    try {
      this._data.metadata.updatedAt = Date.now();
      const json = JSON.stringify(this._data);
      if (this.recoverOnSave) {
        await this.storage.quarantineCorrupt();
        this.recoverOnSave = false;
      }
      await this.storage.save(json);
      this.needsInitialSave = false;
      this._consecutiveSaveErrors = 0;
      if (revision !== this.revision) return;
      this._dirty = false;
      this.app.events.trigger('save-status-change', 'saved');
      this.app.events.trigger('data-saved');
      this.app.logger.debug('Vault', 'Data saved.');
    } catch (err) {
      this._consecutiveSaveErrors += 1;
      this.app.events.trigger('save-status-change', 'error');
      this.app.logger.error('Vault', 'Failed to save', err);

      if (this._consecutiveSaveErrors >= SAVE_ERROR_DIALOG_THRESHOLD) {
        try {
          await this.storage.showError(
            'Save failed',
            'TreeNote could not save your notes. Check disk space and file permissions, then try Ctrl+S again.',
          );
        } catch (dialogErr) {
          this.app.logger.error('Vault', 'Failed to show save-error dialog', dialogErr);
        }
      }
    }
  }

  private countNodes(): number {
    if (!this._data) return 0;
    let count = 0;
    const walk = (node: NoteNode): void => {
      count++;
      node.children.forEach(walk);
    };
    walk(this._data.root);
    return count;
  }

  isDescendant(ancestorId: string, nodeId: string): boolean {
    let current = this.findNode(nodeId);
    while (current) {
      if (current.id === ancestorId) return true;
      current = current.parentId ? this.findNode(current.parentId) : null;
    }
    return false;
  }
}
