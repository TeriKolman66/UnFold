import { invoke } from '@tauri-apps/api/core';
import type { TelegramMessage } from './telegramExport';

export interface TelegramProfile { name: string; phone: string; authorized: boolean; pending?: boolean; delivery?: string; next_delivery?: string; resend_after?: number }
export interface TelegramChat { id: string; title: string; kind: string; username?: string }
export interface TelegramChatCursor { peerId: string; messageId: number; date: string }
export interface TelegramReply { ok: boolean; error?: string; retryAfter?: number; stage?: 'starting' | 'waiting' | 'expired' | 'error' | 'code' | 'password' | 'ready'; url?: string; expires?: number; delivery?: string; nextDelivery?: string; resendAfter?: number; profiles?: TelegramProfile[]; authorized?: boolean; chats?: TelegramChat[]; chat?: TelegramChat; messages?: TelegramMessage[]; nextCursor?: TelegramChatCursor | number | null; hasMore?: boolean; presets?: unknown[]; worker?: string; telethonVersion?: string }

export async function telegramRequest(request: Record<string, unknown>): Promise<TelegramReply> {
  const reply = '__TAURI_INTERNALS__' in window
    ? await invoke<TelegramReply>('telegram_request', { request })
    : await fetch('/__unfold/telegram', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) }).then((response) => response.json() as Promise<TelegramReply>);
  if (!reply.ok) throw Object.assign(new Error(reply.error || 'Telegram request failed'), { retryAfter: reply.retryAfter });
  return reply;
}
