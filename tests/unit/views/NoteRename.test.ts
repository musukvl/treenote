import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../src/renderer/core/App';
import { installDomExtensions } from '../../../src/renderer/helpers/dom';

installDomExtensions();

describe('Note renaming', () => {
  let app: App;
  let root: HTMLElement;
  let noteId: string;

  beforeEach(async () => {
    vi.useFakeTimers();
    root = document.createElement('div');
    document.body.appendChild(root);
    app = new App(root, {
      load: vi.fn().mockResolvedValue(null),
      save: vi.fn(),
      getPath: vi.fn(),
      quarantineCorrupt: vi.fn(),
      showError: vi.fn(),
    });
    app.vault.load();
    app.workspace.load();
    await app.vault.loadData();
    noteId = app.vault.root!.children[0].id;
    app.workspace.treeView.selectNode(noteId);
  });

  afterEach(() => {
    app.workspace.unload();
    app.vault.unload();
    root.remove();
    vi.useRealTimers();
  });

  function inlineEdit(text: string): HTMLInputElement {
    app.workspace.renameActiveNote();
    const input = root.querySelector<HTMLInputElement>('.tree-view__rename-input')!;
    input.value = text;
    return input;
  }

  it.each(['Enter', 'blur', 'Escape'])('restores the same label after %s', (action) => {
    const label = root.querySelector('.tree-view__label');
    const renamed = vi.fn();
    app.events.on('note-renamed', renamed);
    const input = inlineEdit('  Updated  ');
    if (action === 'blur') input.blur();
    else input.dispatchEvent(new KeyboardEvent('keydown', { key: action, bubbles: true }));

    const expected = action === 'Escape' ? 'Welcome' : 'Updated';
    expect(root.querySelector('.tree-view__label')).toBe(label);
    expect(label?.textContent).toBe(expected);
    expect(root.querySelector<HTMLInputElement>('.editor-view__title')?.value).toBe(expected);
    expect(renamed).toHaveBeenCalledTimes(action === 'Escape' ? 0 : 1);
    expect(app.vault.isDirty).toBe(action !== 'Escape');
  });

  it('updates active search results when a title starts and stops matching', () => {
    const search = root.querySelector<HTMLInputElement>('.search-view__input')!;
    search.value = 'unicorn';
    search.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(200);
    expect(root.querySelector('.search-view__result')).toBeNull();

    app.vault.renameNote(noteId, 'Unicorn');
    vi.advanceTimersByTime(200);
    expect(root.querySelector('.search-view__result-name')?.textContent).toBe('Unicorn');
    app.vault.renameNote(noteId, 'Horse');
    vi.advanceTimersByTime(200);
    expect(root.querySelector('.search-view__result')).toBeNull();
  });

  it('renders structural edits and uses the latest title when expanding a branch', () => {
    const child = app.vault.createNote(app.vault.root!.id, 'New');
    const labels = () =>
      Array.from(root.querySelectorAll('.tree-view__label'), (el) => el.textContent);
    expect(labels()).toEqual(['Welcome', 'New']);
    app.vault.moveNote(child.id, noteId);
    expect(labels()).toEqual(['Welcome']);
    app.vault.renameNote(child.id, 'Moved');
    root.querySelector<HTMLElement>('.tree-view__chevron--collapsed')!.click();
    expect(labels()).toEqual(['Welcome', 'Moved']);
    app.vault.deleteNote(child.id);
    expect(labels()).toEqual(['Welcome']);
  });
});
