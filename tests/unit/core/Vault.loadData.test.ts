import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Vault } from '../../../src/renderer/core/Vault';
import { Events } from '../../../src/renderer/core/Events';
import type { StorageAdapter } from '../../../src/renderer/core/StorageAdapter';
import { CURRENT_TREE_VERSION } from '../../../src/shared/tree-version';

function validTreeJson(): string {
  return JSON.stringify({
    root: {
      id: 'root-1',
      name: 'Root',
      content: '',
      children: [],
      parentId: null,
      createdAt: 1000,
      updatedAt: 2000,
      isExpanded: true,
    },
    metadata: {
      version: CURRENT_TREE_VERSION,
      createdAt: 1000,
      updatedAt: 2000,
    },
  });
}

describe('Vault.loadData integrity', () => {
  let storage: StorageAdapter;
  let vault: Vault;
  const confirmAutosave = vi.fn<(path: string) => Promise<boolean>>();
  let showError: ReturnType<typeof vi.fn>;
  let quarantineCorrupt: ReturnType<typeof vi.fn>;
  let save: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    showError = vi.fn().mockResolvedValue(undefined);
    quarantineCorrupt = vi.fn().mockResolvedValue('/tmp/notes.tnyml.corrupt-stamp');
    save = vi.fn().mockResolvedValue(undefined);

    storage = {
      load: vi.fn(),
      save,
      getPath: vi.fn().mockResolvedValue('/tmp/notes.tnyml'),
      quarantineCorrupt,
      showError,
    };

    const app = {
      events: new Events(),
      logger: {
        debug: vi.fn(),
        info: vi.fn(),
        error: vi.fn(),
      },
    };

    confirmAutosave.mockReset().mockResolvedValue(false);
    vault = new Vault(app as never, storage, confirmAutosave);
    vault.load();
  });

  afterEach(() => {
    vault.unload();
    vi.useRealTimers();
  });

  it('defers quarantine of an invalid file until a permitted save', async () => {
    (storage.load as ReturnType<typeof vi.fn>).mockResolvedValue('{"not":"tree"}');

    await vault.loadData();

    expect(quarantineCorrupt).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    vault.renameNote(vault.root!.id, 'edited');
    expect(await vault.prepareToLeave()).toBe(false);
    expect(quarantineCorrupt).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    await vault.saveNow();
    expect(quarantineCorrupt).toHaveBeenCalledTimes(1);
    expect(showError).toHaveBeenCalledWith('Invalid data file', expect.stringContaining('corrupt'));
    expect(save).toHaveBeenCalledTimes(1);
    expect(vault.root?.name).toBe('edited');
  });

  it('loads valid data without quarantining', async () => {
    (storage.load as ReturnType<typeof vi.fn>).mockResolvedValue(validTreeJson());

    await vault.loadData();

    expect(quarantineCorrupt).not.toHaveBeenCalled();
    expect(showError).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(vault.root?.id).toBe('root-1');
  });

  it('never writes welcome content just by opening or closing an empty file', async () => {
    vi.mocked(storage.load).mockResolvedValue(null);
    await vault.loadData();
    expect(await vault.prepareToLeave()).toBe(true);
    expect(confirmAutosave).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    await vault.saveNow();
    expect(save).toHaveBeenCalledTimes(1);
    expect(confirmAutosave).not.toHaveBeenCalled();
  });

  it('asks once before saving tree expansion and later edits', async () => {
    vi.useFakeTimers();
    vi.mocked(storage.load).mockResolvedValue(validTreeJson());
    confirmAutosave.mockResolvedValue(true);
    await vault.loadData();
    vault.setExpanded('root-1', false);
    await vi.advanceTimersByTimeAsync(1999);
    expect(confirmAutosave).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(confirmAutosave).toHaveBeenCalledWith('/tmp/notes.tnyml');
    expect(save).toHaveBeenCalledTimes(1);
    vault.renameNote('root-1', 'new title');
    await vi.advanceTimersByTimeAsync(2000);
    expect(confirmAutosave).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(2);
    expect(vault.isDirty).toBe(false);
  });

  it('cancel disables all automatic writes until another file is loaded', async () => {
    vi.useFakeTimers();
    vi.mocked(storage.load).mockResolvedValue(validTreeJson());
    await vault.loadData();
    vault.updateContent('root-1', 'one');
    await vi.advanceTimersByTimeAsync(2000);
    expect(vault.autosaveDisabled).toBe(true);
    vault.updateContent('root-1', 'two');
    await vi.advanceTimersByTimeAsync(3000);
    expect(await vault.prepareToLeave()).toBe(true);
    expect(save).not.toHaveBeenCalled();
    expect(vault.isDirty).toBe(true);
    await vault.saveNow();
    expect(save).toHaveBeenCalledTimes(1);
    vault.updateContent('root-1', 'three');
    await vi.advanceTimersByTimeAsync(3000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(confirmAutosave).toHaveBeenCalledTimes(1);
    await vault.loadData();
    expect(vault.isDirty).toBe(false);
    expect(vault.autosaveDisabled).toBe(false);
    vault.renameNote('root-1', 'different file');
    await vi.advanceTimersByTimeAsync(2000);
    expect(confirmAutosave).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('shares an unanswered prompt with quit and never writes after cancellation', async () => {
    vi.useFakeTimers();
    vi.mocked(storage.load).mockResolvedValue(validTreeJson());
    let finish!: (allowed: boolean) => void;
    confirmAutosave.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await vault.loadData();
    vault.renameNote('root-1', 'edit');
    await vi.advanceTimersByTimeAsync(2000);
    const leave = vault.prepareToLeave();
    await vi.advanceTimersByTimeAsync(10000);
    expect(save).not.toHaveBeenCalled();
    finish(false);
    expect(await leave).toBe(false);
    expect(confirmAutosave).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('treats a failed permission prompt as a refusal', async () => {
    vi.mocked(storage.load).mockResolvedValue(validTreeJson());
    confirmAutosave.mockRejectedValueOnce(new Error('no dialog'));
    await vault.loadData();
    vault.updateContent('root-1', 'edit');
    expect(await vault.prepareToLeave()).toBe(false);
    expect(vault.autosaveDisabled).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it('serializes overlapping saves and retains edits made during a write', async () => {
    vi.mocked(storage.load).mockResolvedValue(validTreeJson());
    await vault.loadData();
    let finish!: () => void;
    save.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    vault.updateContent('root-1', 'first');
    const first = vault.saveNow();
    vault.updateContent('root-1', 'second');
    const second = vault.saveNow();
    expect(save).toHaveBeenCalledTimes(1);
    finish();
    await Promise.all([first, second]);
    expect(save).toHaveBeenCalledTimes(2);
    expect(JSON.parse(save.mock.calls[1][0]).root.content).toBe('second');
    expect(vault.isDirty).toBe(false);
  });

  it('shows an error dialog after repeated save failures', async () => {
    (storage.load as ReturnType<typeof vi.fn>).mockResolvedValue(validTreeJson());
    await vault.loadData();
    save.mockRejectedValue(new Error('disk full'));

    vault.renameNote('root-1', 'Renamed');
    await vault.saveNow();
    await vault.saveNow();

    expect(showError).toHaveBeenCalledWith(
      'Save failed',
      expect.stringContaining('could not save'),
    );
  });
});
