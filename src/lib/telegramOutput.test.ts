import { describe, expect, it } from 'vitest';
import { mergeTelegramUpdates, type TelegramOutput } from './telegramOutput';

const output: TelegramOutput = {
  mode: 'live', profile: 'test', sourceId: '1', sourceTitle: 'Chat', search: '', filter: 'match', limit: 100,
  snapshot: 'Earlier result', messageCount: 1, fetchedAt: '2026-11-29T00:00:00Z', lastSeenId: 10, autoRefresh: true,
};

describe('Telegram incremental output', () => {
  it('appends only new matching messages and advances the cursor past nonmatches', () => {
    const updated = mergeTelegramUpdates(output, [
      { id: 10, date: '', author: 'A', text: 'match old' },
      { id: 11, date: '', author: 'A', text: 'match new' },
      { id: 11, date: '', author: 'A', text: 'match duplicate' },
      { id: 12, date: '', author: 'B', text: 'other' },
    ], '2026-11-30T00:00:00Z');
    expect(updated.messageCount).toBe(2);
    expect(updated.lastSeenId).toBe(12);
    expect(updated.snapshot).toContain('match new');
    expect(updated.snapshot).not.toContain('match duplicate');
    expect(updated.snapshot).not.toContain('match old');
    expect(updated.snapshot).not.toContain('other');
  });

  it('keeps a bounded snapshot', () => {
    const updated = mergeTelegramUpdates({ ...output, snapshot: 'x'.repeat(100_000) }, [{ id: 11, date: '', author: 'A', text: 'match' }], '2026-11-30T00:00:00Z');
    expect(updated.snapshot.length).toBeLessThanOrEqual(100_000);
    expect(updated.snapshot).toContain('match');
  });
});
