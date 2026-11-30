// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TelegramWorkspace } from './TelegramWorkspace';
import { telegramRequest } from '../lib/telegramClient';

vi.mock('../lib/telegramClient', () => ({ telegramRequest: vi.fn() }));

afterEach(() => { cleanup(); vi.clearAllMocks(); localStorage.clear(); });

describe('Telegram source selection', () => {
  it('loads another dialog page and filters the loaded chats by name', async () => {
    vi.mocked(telegramRequest).mockImplementation(async (request) => {
      if (request.action === 'profiles') return { ok: true, profiles: [{ name: 'test', phone: '', authorized: true }] };
      if (request.action === 'presets') return { ok: true, presets: [] };
      if (request.action === 'chats' && !request.cursor) return { ok: true, chats: [{ id: '1', title: 'First group', kind: 'group' }], nextCursor: { peerId: '1', messageId: 1, date: '' }, hasMore: true };
      if (request.action === 'chats') return { ok: true, chats: [{ id: '2', title: 'Research channel', kind: 'channel' }], nextCursor: null, hasMore: false };
      return { ok: true };
    });
    render(<TelegramWorkspace onClose={() => {}} onCreate={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sources & output' }));
    await waitFor(() => expect(screen.getByRole('option', { name: 'test' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Load my chats' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Load more' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getByRole('option', { name: 'Research channel (channel)' })).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText('Name or @username'), { target: { value: 'Research' } });
    expect(screen.queryByRole('option', { name: 'First group (group)' })).toBeNull();
  });
});
