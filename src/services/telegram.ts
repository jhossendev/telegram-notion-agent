import { NotionPageItem } from '../types';

export interface TelegramMessage {
  chatId: number;
  userId: number;
  username?: string;
  text: string;
  messageId: number;
}

export interface TelegramCallbackQuery {
  id: string;
  userId: number;
  chatId: number;
  messageId: number;
  messageText: string;
  data: string;
}

/**
 * Sends a message via Telegram Bot API with optional inline keyboard buttons.
 */
export async function sendTelegramMessage(
  botToken: string,
  chatId: number,
  text: string,
  parseMode: 'HTML' | 'Markdown' = 'HTML',
  inlineKeyboard?: Array<Array<{ text: string; callback_data: string }>>
): Promise<boolean> {
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const body: any = {
    chat_id: chatId,
    text,
    parse_mode: parseMode,
    disable_web_page_preview: false,
  };

  if (inlineKeyboard && inlineKeyboard.length > 0) {
    body.reply_markup = { inline_keyboard: inlineKeyboard };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error(`Telegram API error (HTTP ${res.status}):`, errText);

      // Fallback: If Telegram returned 400 Bad Request due to parse_mode syntax errors, retry sending plain text
      if (res.status === 400) {
        console.warn('Retrying Telegram message without formatting parse_mode...');
        const retryRes = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: stripHtmlTags(text),
            reply_markup: body.reply_markup,
          }),
        });
        return retryRes.ok;
      }
      return false;
    }

    return true;
  } catch (err) {
    console.error('Failed to send Telegram message:', err);
    return false;
  }
}

/**
 * Edits an existing message text and updates/removes its inline keyboard.
 */
export async function editTelegramMessage(
  botToken: string,
  chatId: number,
  messageId: number,
  text: string,
  parseMode: 'HTML' | 'Markdown' = 'HTML',
  inlineKeyboard?: Array<Array<{ text: string; callback_data: string }>>
): Promise<boolean> {
  const url = `https://api.telegram.org/bot${botToken}/editMessageText`;
  const body: any = {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: parseMode,
    disable_web_page_preview: false,
  };

  if (inlineKeyboard) {
    body.reply_markup = { inline_keyboard: inlineKeyboard };
  } else {
    body.reply_markup = { inline_keyboard: [] };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch (err) {
    console.error('Failed to edit Telegram message:', err);
    return false;
  }
}

/**
 * Acknowledges a Telegram callback query to stop loading spinner on user's client.
 */
export async function answerCallbackQuery(
  botToken: string,
  callbackQueryId: string,
  text?: string
): Promise<boolean> {
  const url = `https://api.telegram.org/bot${botToken}/answerCallbackQuery`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        text,
      }),
    });
    return res.ok;
  } catch (err) {
    return false;
  }
}

/**
 * Extract message information from Telegram Webhook Update payload.
 */
export function parseTelegramUpdate(update: any): TelegramMessage | null {
  const msg = update?.message || update?.edited_message;
  if (!msg || !msg.text) return null;

  return {
    chatId: msg.chat.id,
    userId: msg.from.id,
    username: msg.from.username || msg.from.first_name || 'User',
    text: msg.text.trim(),
    messageId: msg.message_id,
  };
}

/**
 * Extract callback query information from Telegram Webhook Update payload.
 */
export function parseTelegramCallbackQuery(update: any): TelegramCallbackQuery | null {
  const cb = update?.callback_query;
  if (!cb || !cb.data) return null;

  return {
    id: cb.id,
    userId: cb.from.id,
    chatId: cb.message.chat.id,
    messageId: cb.message.message_id,
    messageText: cb.message.text || '',
    data: cb.data,
  };
}

/**
 * Format confirmation Telegram card after saving an item to Notion.
 */
export function formatSummaryCard(
  title: string,
  notionUrl: string,
  summary: string,
  tags: string[],
  itemType: string,
  originalUrl?: string
): string {
  const typeEmoji =
    itemType === 'YouTube'
      ? '📹'
      : itemType === 'Website'
      ? '🌐'
      : itemType === 'Document'
      ? '📄'
      : '📝';

  const formattedTags = tags.map((t) => `#${escapeHtml(t)}`).join(' ');
  const cleanSummary = cleanSummaryText(summary);

  let card = `${typeEmoji} <b>Saved to Notion!</b>\n\n`;
  card += `📌 <b>Title:</b> <a href="${escapeHtml(notionUrl)}">${escapeHtml(title)}</a>\n`;

  if (originalUrl) {
    card += `🔗 <b>Source:</b> <a href="${escapeHtml(originalUrl)}">Original Link</a>\n`;
  }

  card += `\n📝 <b>Summary & Key Details:</b>\n${cleanSummary}\n\n`;
  if (formattedTags) {
    card += `🏷️ <b>Tags:</b> ${formattedTags}\n\n`;
  }
  card += `📂 <a href="${escapeHtml(notionUrl)}">Open Entry in Notion</a>`;

  return card;
}

/**
 * Format a list of recent items for Telegram display.
 */
export function formatRecentItemsCard(items: NotionPageItem[]): string {
  if (items.length === 0) {
    return '📭 Your Notion Knowledge Base is currently empty.';
  }

  let text = `📚 <b>Recent Knowledge Base Items (${items.length})</b>\n\n`;
  items.forEach((item, index) => {
    const emoji =
      item.type === 'YouTube'
        ? '📹'
        : item.type === 'Website'
        ? '🌐'
        : item.type === 'Document'
        ? '📄'
        : '📝';

    const tags = item.tags.map((t) => `#${escapeHtml(t)}`).join(' ');
    const cleanSummary = cleanSummaryText(item.summary);

    text += `${index + 1}. ${emoji} <a href="${escapeHtml(item.notionUrl)}"><b>${escapeHtml(
      item.title
    )}</b></a>\n`;
    if (cleanSummary) {
      text += `   <i>${escapeHtml(cleanSummary.slice(0, 120))}...</i>\n`;
    }
    if (tags) {
      text += `   🏷️ ${tags}\n`;
    }
    text += `\n`;
  });

  return text;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanSummaryText(str: string): string {
  if (!str) return '';
  return str
    .replace(/<\/?b>/gi, '')
    .replace(/<\/?strong>/gi, '')
    .replace(/<\/?p>/gi, '')
    .trim();
}

function stripHtmlTags(str: string): string {
  return str.replace(/<[^>]+>/g, '');
}

/**
 * Detects an explicit delete command. A question about deleting or a sentence
 * that negates it is not a command, so it must not start a destructive flow.
 */
export function isExplicitDeleteRequest(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return false;
  if (normalized.includes('?')) return false;
  if (/\b(don't|dont|do not|never|not|nothing)\b/.test(normalized)) return false;

  return (
    /^(please\s+)?(delete|remove|archive|trash)\b/.test(normalized) ||
    /^(please\s+)?(can|could|would|will)\s+you\s+(delete|remove|archive|trash)\b/.test(normalized)
  );
}
