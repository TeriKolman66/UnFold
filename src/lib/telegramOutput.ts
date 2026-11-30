import type { ThoughtNode } from '../types';
import { formatTelegramOutput, type TelegramMessage } from './telegramExport';

export type TelegramOutput = NonNullable<ThoughtNode['telegramOutput']>;

export function mergeTelegramUpdates(output: TelegramOutput, incoming: TelegramMessage[], at: string): TelegramOutput {
  const seen = new Set<number>();
  const newMessages = incoming.filter((message) => {
    if (message.id <= (output.lastSeenId ?? 0) || seen.has(message.id)) return false;
    seen.add(message.id);
    return true;
  });
  const lastSeenId = Math.max(output.lastSeenId ?? 0, ...newMessages.map((message) => message.id));
  const needle = output.filter.toLocaleLowerCase().trim();
  const matches = newMessages.filter((message) => `${message.author} ${message.text}`.toLocaleLowerCase().includes(needle));
  const addedText = matches.length ? formatTelegramOutput({ id: output.sourceId, title: output.sourceTitle, type: 'chat', messages: matches }, matches.length) : '';
  const combined = addedText ? `${output.snapshot}${output.snapshot ? '\n\n' : ''}${addedText}` : output.snapshot;
  return {
    ...output,
    snapshot: combined.length > 100_000 ? `[Older output trimmed]\n${combined.slice(-99_970)}` : combined,
    messageCount: output.messageCount + matches.length,
    lastSeenId,
    fetchedAt: at,
    lastError: undefined,
    retryAt: undefined,
  };
}
