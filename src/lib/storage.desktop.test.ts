// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkspace } from './workspace';

const files = new Map<string, string>();
let rejectExternalWrite = false;

vi.mock('@tauri-apps/plugin-fs', () => ({
  BaseDirectory: { AppData: 1 },
  exists: vi.fn(async (path: string) => files.has(path)),
  mkdir: vi.fn(async () => undefined),
  readTextFile: vi.fn(async (path: string) => {
    const content = files.get(path);
    if (content === undefined) throw new Error('File not found');
    return content;
  }),
  remove: vi.fn(async (path: string) => { files.delete(path); }),
  rename: vi.fn(async (from: string, to: string) => {
    const content = files.get(from);
    if (content === undefined) throw new Error('File not found');
    files.set(to, content);
    files.delete(from);
  }),
  writeTextFile: vi.fn(async (path: string, content: string) => {
    if (rejectExternalWrite && /^[A-Z]:\\/.test(path)) throw new Error('forbidden path');
    files.set(path, content);
  }),
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: vi.fn(),
  save: vi.fn(async () => 'C:\\Users\\admin\\Desktop\\Recovered.unfold'),
}));

import { ExternalWorkspaceSaveError, loadIndex, loadWorkspace, saveToKnownPath, saveWorkspaceAs } from './storage';

beforeEach(() => {
  files.clear();
  rejectExternalWrite = false;
  localStorage.clear();
  Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
});

describe('desktop workspace recovery', () => {
  it('keeps a current local copy when a previously selected file loses access', async () => {
    const workspace = createWorkspace('InstaPrinter', '');
    workspace.objective = 'Current unsaved changes';
    rejectExternalWrite = true;

    await expect(saveToKnownPath(workspace, 'C:\\Users\\admin\\Desktop\\InstaPrinter.unfold'))
      .rejects.toBeInstanceOf(ExternalWorkspaceSaveError);

    const entry = (await loadIndex())[0];
    expect(entry.filePath).toBe('C:\\Users\\admin\\Desktop\\InstaPrinter.unfold');
    expect((await loadWorkspace(entry))?.objective).toBe('Current unsaved changes');
    expect(files.has('C:\\Users\\admin\\Desktop\\InstaPrinter.unfold')).toBe(false);
  });

  it('can save to a file selected again after local recovery', async () => {
    const workspace = createWorkspace('InstaPrinter', '');
    await saveToKnownPath(workspace);
    const path = await saveWorkspaceAs(workspace, 'C:\\Users\\admin\\Desktop\\Recovered.unfold');

    expect(path).toBe('C:\\Users\\admin\\Desktop\\Recovered.unfold');
    expect(JSON.parse(files.get(path!) ?? '{}').id).toBe(workspace.id);
    expect((await loadIndex())[0].filePath).toBe(path);
  });
});
