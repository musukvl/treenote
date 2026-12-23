# TreeNote v1.0.10

## Editing and saving

- Switching notes or quitting immediately after typing now keeps the last edit on the correct note.
- Saves run in order, so an earlier write cannot mark newer changes as saved.
- If opening a file fails, subsequent saves still go to the previous file.

Existing `.tnyml` files work without conversion.

## Runtime and security

TreeNote now uses Electron 45.8.2 and js-yaml 5.6.1. The app loads its interface from a dedicated local origin, limits privileged requests to the main frame and denies unnecessary browser permissions.

## Downloads

| File                        | Platform                       |
| --------------------------- | ------------------------------ |
| `TreeNote-Setup-1.0.10.exe` | Windows installer              |
| `TreeNote-1.0.10.exe`       | Windows portable               |
| `TreeNote-1.0.10.dmg`       | macOS, Intel and Apple silicon |
| `TreeNote-1.0.10.AppImage`  | Linux x86-64                   |

The Windows and macOS builds are unsigned. On Linux, make the AppImage executable before launching it.
