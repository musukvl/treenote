# TreeNote v1.0.11

## Choose whether to autosave

TreeNote now asks before writing the first automatic change each time you open a file. The prompt shows the file path and appears even if the only change was expanding or collapsing a branch.

- **Enable autosave** saves the current changes and keeps saving as you edit.
- **Cancel** or **Escape** leaves the file untouched and shows **Autosave off** in the status bar.
- **File → Save** (Ctrl+S or Cmd+S) saves once without enabling autosave.

With autosave off, unsaved edits stay in memory and are lost when you close the file or switch to another one. If the first prompt appears during a close or file switch, Cancel keeps the current file open.

Opening an empty file leaves it unchanged. TreeNote creates a missing file only on the first permitted save. Existing `.tnyml` files need no conversion.

## Downloads

| File                        | Platform                       |
| --------------------------- | ------------------------------ |
| `TreeNote-Setup-1.0.11.exe` | Windows installer              |
| `TreeNote-1.0.11.exe`       | Windows portable               |
| `TreeNote-1.0.11.dmg`       | macOS, Intel and Apple silicon |
| `TreeNote-1.0.11.AppImage`  | Linux x86-64                   |

The Windows and macOS builds are unsigned. On Linux, make the AppImage executable before launching it.
