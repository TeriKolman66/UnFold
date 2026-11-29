import { invoke } from '@tauri-apps/api/core';
import type { TelegramMessage } from './telegramExport';

export interface TelegramProfile { name: string; phone: string; authorized: boolean }
export interface TelegramChat { id: string; title: string; kind: string }
export interface TelegramReply { ok: boolean; error?: string; stage?: 'code' | 'password' | 'ready'; profiles?: TelegramProfile[]; chats?: TelegramChat[]; messages?: TelegramMessage[] }

export async function telegramRequest(request: Record<string, unknown>): Promise<TelegramReply> {
  const reply = '__TAURI_INTERNALS__' in window
    ? await invoke<TelegramReply>('telegram_request', { request })
    : await fetch('/__unfold/telegram', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) }).then((response) => response.json() as Promise<TelegramReply>);
  if (!reply.ok) throw new Error(reply.error || 'Telegram request failed');
  return reply;
}
