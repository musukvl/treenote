import { Component } from '../core/Component';
import { View } from '../core/View';
import type { App } from '../core/App';
import type { NoteNode } from '../models/NoteNode';
import { createDiv, createSpan, createEl } from '../helpers/dom';
import { countDescendants } from '../helpers/tree-utils';
import { TreeDragDropController } from './tree/TreeDragDropController';
import { DeleteConfirmationModal } from './tree/DeleteConfirmationModal';

/**
 * Hierarchical tree panel with expand/collapse, keyboard navigation,
 * inline rename, and context menu.
 */
export class TreeView extends View {
  private readonly itemEvents = this.addChild(new Component());
  private treeContainerEl!: HTMLElement;
  private selectedNodeId: string | null = null;
  private nodeElements: Map<string, HTMLElement> = new Map();
  private readonly dragDropController: TreeDragDropController;
  private readonly deleteConfirmationModal = new DeleteConfirmationModal();
  private autosaveDialog?: HTMLDialogElement;

  constructor(app: App, parentEl: HTMLElement) {
    super(app, parentEl);
    this.dragDropController = new TreeDragDropController({
      app: this.app,
      nodeElements: this.nodeElements,
      toggleExpand: (nodeId: string): void => this.toggleExpand(nodeId),
      selectNode: (nodeId: string): void => this.selectNode(nodeId),
    });
  }

  getViewType(): string {
    return 'tree';
  }

  getDisplayText(): string {
    return 'Notes';
  }

  async onOpen(): Promise<void> {
    const headerEl = createDiv({ cls: 'tree-view__header', parent: this.contentEl });
    createSpan({ cls: 'tree-view__title', text: 'Notes', parent: headerEl });

    this.treeContainerEl = createDiv({ cls: 'tree-view__container', parent: this.contentEl });
    this.treeContainerEl.setAttribute('tabindex', '0');
    this.treeContainerEl.setAttribute('role', 'tree');

    this.renderTree();

    this.registerEvent(this.app.events.on('tree-changed', () => this.renderTree()));
    this.registerEvent(
      this.app.events.on('note-renamed', (nodeId, name) => {
        const label = this.nodeElements.get(nodeId)?.querySelector('.tree-view__label');
        if (label) label.textContent = name;
      }),
    );
    this.registerEvent(
      this.app.events.on('data-loaded', () => {
        this.selectedNodeId = null;
        this.renderTree();
      }),
    );
    this.registerDomEvent(this.treeContainerEl, 'keydown', this.handleKeydown.bind(this));
    this.registerDomEvent(this.treeContainerEl, 'contextmenu', this.handleContextMenu.bind(this));
  }

  focus(): void {
    this.treeContainerEl?.focus();
  }

  confirmAutosave(filePath: string): Promise<boolean> {
    const dialog = createEl('dialog', {
      cls: 'tree-view__modal tree-view__autosave',
      attr: { 'aria-labelledby': 'autosave-title', 'aria-describedby': 'autosave-detail' },
      parent: document.body,
    });
    this.autosaveDialog = dialog;
    createDiv({
      cls: 'tree-view__modal-title',
      attr: { id: 'autosave-title' },
      text: 'Enable autosave for this file?',
      parent: dialog,
    });
    createDiv({ cls: 'tree-view__autosave-path', text: filePath, parent: dialog });
    createDiv({
      cls: 'tree-view__modal-message',
      attr: { id: 'autosave-detail' },
      text: 'Enable autosave to write your changes now and as you edit. Cancel keeps changes in memory only. Use File → Save before closing or switching files to keep them.',
      parent: dialog,
    });
    const actions = createDiv({ cls: 'tree-view__modal-actions', parent: dialog });
    const cancel = createEl('button', {
      cls: 'tree-view__modal-btn',
      text: 'Cancel',
      parent: actions,
    });
    const enable = createEl('button', {
      cls: 'tree-view__modal-btn tree-view__modal-btn--primary',
      text: 'Enable autosave',
      parent: actions,
    });
    cancel.autofocus = true;
    cancel.onclick = (): void => dialog.close();
    enable.onclick = (): void => dialog.close('enable');
    dialog.onkeydown = (event): void => event.stopPropagation();
    return new Promise((resolve) => {
      dialog.onclose = (): void => {
        this.autosaveDialog = undefined;
        dialog.remove();
        resolve(dialog.returnValue === 'enable');
      };
      dialog.showModal();
    });
  }

  private renderTree(): void {
    // Release handlers and references to nodes from the previous render.
    this.itemEvents.unload();
    this.itemEvents.load();
    this.treeContainerEl.empty();
    this.nodeElements.clear();
    const root = this.app.vault.root;
    if (!root) return;

    for (const child of root.children) {
      this.renderNode(child, this.treeContainerEl, 0);
    }

    if (this.selectedNodeId) {
      this.highlightNode(this.selectedNodeId);
    }
  }

  private renderNode(node: NoteNode, parentEl: HTMLElement, depth: number): void {
    const itemEl = createDiv({ cls: 'tree-view__item', parent: parentEl });
    itemEl.dataset.nodeId = node.id;
    itemEl.setAttribute('role', 'treeitem');
    itemEl.setAttribute('aria-level', String(depth + 1));
    itemEl.setAttribute('aria-expanded', String(node.isExpanded));
    itemEl.style.paddingLeft = `${depth * 16 + 4}px`;

    // Expand/collapse chevron
    const chevronEl = createSpan({ cls: 'tree-view__chevron', parent: itemEl });
    if (node.children.length > 0) {
      chevronEl.addClass(
        node.isExpanded ? 'tree-view__chevron--expanded' : 'tree-view__chevron--collapsed',
      );
      this.itemEvents.registerDomEvent(chevronEl, 'click', (e) => {
        e.stopPropagation();
        this.toggleExpand(node.id);
      });
    } else {
      chevronEl.addClass('tree-view__chevron--leaf');
    }

    // Node label
    const labelEl = createSpan({ cls: 'tree-view__label', text: node.name, parent: itemEl });

    // Click to select
    this.itemEvents.registerDomEvent(itemEl, 'click', () => this.selectNode(node.id));

    // Double click to rename
    this.itemEvents.registerDomEvent(itemEl, 'dblclick', () =>
      this.startInlineRename(node.id, labelEl),
    );

    this.dragDropController.registerItem(itemEl, node, (type, handler) => {
      this.itemEvents.registerDomEvent(itemEl, type as keyof HTMLElementEventMap, handler);
    });

    this.nodeElements.set(node.id, itemEl);

    // Render children if expanded
    if (node.isExpanded && node.children.length > 0) {
      const childrenEl = createDiv({ cls: 'tree-view__children', parent: parentEl });
      childrenEl.setAttribute('role', 'group');
      for (const child of node.children) {
        this.renderNode(child, childrenEl, depth + 1);
      }
    }
  }

  selectNode(nodeId: string): void {
    this.selectedNodeId = nodeId;
    this.highlightNode(nodeId);
    const node = this.app.vault.findNode(nodeId);
    this.app.events.trigger('active-note-change', node);
  }

  private highlightNode(nodeId: string): void {
    for (const el of this.nodeElements.values()) {
      el.removeClass('tree-view__item--selected');
    }
    const el = this.nodeElements.get(nodeId);
    if (el) {
      el.addClass('tree-view__item--selected');
    }
  }

  private toggleExpand(nodeId: string): void {
    const node = this.app.vault.findNode(nodeId);
    if (node) {
      this.app.vault.setExpanded(nodeId, !node.isExpanded);
      this.renderTree();
    }
  }

  private startInlineRename(nodeId: string, labelEl: HTMLElement): void {
    const node = this.app.vault.findNode(nodeId);
    if (!node) return;

    const input = createEl('input', { cls: 'tree-view__rename-input' }) as HTMLInputElement;
    input.type = 'text';
    input.value = node.name;
    labelEl.replaceWith(input);
    input.focus();
    input.select();

    let finished = false;
    const finish = (commit: boolean): void => {
      if (finished) return;
      finished = true;
      // Restore the label before the synchronous note-renamed event.
      input.replaceWith(labelEl);
      const newName = input.value.trim();
      if (commit && newName && newName !== node.name) {
        this.app.vault.renameNote(nodeId, newName);
      }
    };

    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
      e.preventDefault();
      e.stopPropagation();
      finish(e.key === 'Enter');
      this.app.workspace.focusView(e.key === 'Enter' ? 'editor' : 'tree');
    });
  }

  private handleKeydown(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement) return;
    const items = Array.from(this.nodeElements.entries());
    const currentIndex = items.findIndex(([id]) => id === this.selectedNodeId);

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (currentIndex < items.length - 1) {
          this.selectNode(items[currentIndex + 1][0]);
        }
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (currentIndex > 0) {
          this.selectNode(items[currentIndex - 1][0]);
        }
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (this.selectedNodeId) {
          const node = this.app.vault.findNode(this.selectedNodeId);
          if (node && node.children.length > 0 && !node.isExpanded) {
            this.toggleExpand(this.selectedNodeId);
          }
        }
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (this.selectedNodeId) {
          const node = this.app.vault.findNode(this.selectedNodeId);
          if (node && node.isExpanded) {
            this.toggleExpand(this.selectedNodeId);
          } else if (node?.parentId) {
            this.selectNode(node.parentId);
          }
        }
        break;
      case 'Enter':
        e.preventDefault();
        if (this.selectedNodeId) {
          this.app.workspace.focusView('editor');
        }
        break;
    }
  }

  private handleContextMenu(e: MouseEvent): void {
    e.preventDefault();
    const target = (e.target as HTMLElement).closest('.tree-view__item') as HTMLElement;
    if (!target) return;
    const nodeId = target.dataset.nodeId;
    if (!nodeId) return;
    this.selectNode(nodeId);
    this.showContextMenu(e.clientX, e.clientY);
  }

  private showContextMenu(x: number, y: number): void {
    document.querySelector('.context-menu')?.remove();

    const menu = createDiv({ cls: 'context-menu' });
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;

    const items = [
      { label: 'New Note', action: (): void => this.createSiblingNote() },
      { label: 'New Child Note', action: (): void => this.createChildNote() },
      { label: 'Rename', action: (): void => this.renameSelectedNote() },
      { label: 'Delete', action: (): void => void this.deleteSelectedNote() },
    ];

    for (const item of items) {
      const itemEl = createDiv({ cls: 'context-menu__item', text: item.label, parent: menu });
      itemEl.addEventListener('click', () => {
        item.action();
        menu.remove();
      });
    }

    document.body.appendChild(menu);

    const closeHandler = (ev: MouseEvent): void => {
      if (!menu.contains(ev.target as Node)) {
        menu.remove();
        document.removeEventListener('click', closeHandler);
      }
    };
    requestAnimationFrame(() => document.addEventListener('click', closeHandler));
  }

  // --- Public action methods ---

  createSiblingNote(): void {
    const root = this.app.vault.root;
    if (!root) return;
    const parentId = this.selectedNodeId
      ? (this.app.vault.findNode(this.selectedNodeId)?.parentId ?? root.id)
      : root.id;
    const node = this.app.vault.createNote(parentId, 'New Note');
    this.selectNode(node.id);
    const el = this.nodeElements.get(node.id);
    const label = el?.querySelector('.tree-view__label') as HTMLElement;
    if (label) this.startInlineRename(node.id, label);
  }

  createChildNote(): void {
    const root = this.app.vault.root;
    if (!root) return;
    const parentId = this.selectedNodeId ?? root.id;
    const parent = this.app.vault.findNode(parentId);
    if (parent) parent.isExpanded = true;
    const node = this.app.vault.createNote(parentId, 'New Note');
    this.selectNode(node.id);
    const el = this.nodeElements.get(node.id);
    const label = el?.querySelector('.tree-view__label') as HTMLElement;
    if (label) this.startInlineRename(node.id, label);
  }

  renameSelectedNote(): void {
    if (!this.selectedNodeId) return;
    const el = this.nodeElements.get(this.selectedNodeId);
    const label = el?.querySelector('.tree-view__label') as HTMLElement;
    if (label) this.startInlineRename(this.selectedNodeId, label);
  }

  async deleteSelectedNote(): Promise<void> {
    if (!this.selectedNodeId) return;
    const node = this.app.vault.findNode(this.selectedNodeId);
    if (!node) return;

    const childCount = countDescendants(node);
    const msg =
      childCount > 0
        ? `Delete "${node.name}" and ${childCount} child note(s)?`
        : `Delete "${node.name}"?`;

    const shouldDelete = await this.deleteConfirmationModal.show(msg);
    if (shouldDelete) {
      this.app.vault.deleteNote(this.selectedNodeId);
      this.selectedNodeId = null;
      this.app.events.trigger('active-note-change', null);
    }
  }

  override onunload(): void {
    this.autosaveDialog?.close();
    this.dragDropController.dispose();
    this.deleteConfirmationModal.dispose();
    super.onunload();
  }
}
