import { describe, expect, it } from 'vitest';
import { formatTelegramOutput, parseTelegramExport } from './telegramExport';

describe('Telegram Desktop JSON import', () => {
  it('parses profile, chats and rich text without inventing messages', () => {
    const result = parseTelegramExport({
      personal_information: { first_name: 'Alex', last_name: 'K' },
      chats: { list: [{ id: 7, name: 'Ideas', type: 'private_group', messages: [
        { id: 1, type: 'service', text: 'joined' },
        { id: 2, type: 'message', date: '2026-11-29', from: 'Alex', text: ['Hi ', { type: 'bold', text: 'there' }] },
      ] }] },
    });
    expect(result.profile).toBe('Alex K');
    expect(result.sources[0].messages).toHaveLength(1);
    expect(formatTelegramOutput(result.sources[0])).toContain('Alex: Hi there');
  });

  it('rejects unrelated JSON', () => {
    expect(() => parseTelegramExport({ hello: 'world' })).toThrow('No chat list');
  });

  it('keeps a media-only message as a labeled item', () => {
    const parsed = parseTelegramExport({ chats: { list: [{ id: 1, name: 'Photos', messages: [{ id: 5, type: 'message', date: '2026-11-30', from: 'Alex', text: '', media_type: 'photo' }] }] } });
    expect(formatTelegramOutput(parsed.sources[0])).toContain('[photo]');
  });
});
