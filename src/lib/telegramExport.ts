export interface TelegramMessage {
  id: number;
  date: string;
  author: string;
  text: string;
  media?: string | null;
}

export interface TelegramSource {
  id: string;
  title: string;
  type: string;
  messages: TelegramMessage[];
}

export interface TelegramExport {
  profile: string;
  sources: TelegramSource[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function messageText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value.map((part) => typeof part === 'string' ? part : isRecord(part) && typeof part.text === 'string' ? part.text : '').join('');
}

function parseChat(value: unknown, fallbackId: number): TelegramSource | null {
  if (!isRecord(value) || !Array.isArray(value.messages)) return null;
  const messages = value.messages.flatMap((item): TelegramMessage[] => {
    if (!isRecord(item) || item.type !== 'message') return [];
    const text = messageText(item.text).trim();
    const media = typeof item.media_type === 'string' ? item.media_type : typeof item.photo === 'string' ? 'photo' : typeof item.file === 'string' ? 'file' : null;
    if (!text && !media) return [];
    return [{
      id: typeof item.id === 'number' ? item.id : 0,
      date: typeof item.date === 'string' ? item.date : '',
      author: typeof item.from === 'string' ? item.from : 'Unknown',
      text,
      media,
    }];
  });
  return {
    id: String(value.id ?? fallbackId),
    title: typeof value.name === 'string' && value.name.trim() ? value.name : 'Telegram chat',
    type: typeof value.type === 'string' ? value.type : 'chat',
    messages,
  };
}

export function parseTelegramExport(input: unknown): TelegramExport {
  if (!isRecord(input)) throw new Error('This is not a Telegram Desktop JSON export.');
  const personal = isRecord(input.personal_information) ? input.personal_information : null;
  const profile = [personal?.first_name, personal?.last_name].filter((value): value is string => typeof value === 'string' && !!value.trim()).join(' ') || 'Telegram export';
  const chatList = isRecord(input.chats) && Array.isArray(input.chats.list) ? input.chats.list : null;
  const rawChats = chatList ?? (Array.isArray(input.messages) ? [input] : null);
  if (!rawChats) throw new Error('No chat list found. Export chats as JSON in Telegram Desktop.');
  const sources = rawChats.map(parseChat).filter((value): value is TelegramSource => value !== null);
  if (!sources.length) throw new Error('No readable chats found in this export.');
  return { profile, sources };
}

export function formatTelegramOutput(source: TelegramSource, limit = 200): string {
  const output = source.messages.slice(-limit).map((message) => `[${message.date || 'Unknown date'}] ${message.author}: ${message.text || (message.media ? `[${message.media}]` : '[Empty message]')}`).join('\n\n');
  return output.length > 100_000 ? `${output.slice(0, 100_000)}\n\n[Output truncated at 100,000 characters]` : output;
}
