export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const MEMORY_TTL = 604800; // 7 days in seconds
const MAX_HISTORY = 10;

/**
 * Retrieves the recent chat conversation memory for a Telegram user.
 */
export async function getChatMemory(kv: KVNamespace, chatId: number): Promise<ChatMessage[]> {
  try {
    const raw = await kv.get(`chat_memory_${chatId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.error('Error reading chat memory from KV:', err);
  }
  return [];
}

/**
 * Appends a new message to the chat memory and persists it to Cloudflare KV.
 */
export async function addMessageToMemory(
  kv: KVNamespace,
  chatId: number,
  role: 'user' | 'assistant',
  content: string
): Promise<void> {
  try {
    const history = await getChatMemory(kv, chatId);
    history.push({ role, content: content.slice(0, 1000) });

    // Keep only the last MAX_HISTORY messages
    const trimmed = history.slice(-MAX_HISTORY);
    await kv.put(`chat_memory_${chatId}`, JSON.stringify(trimmed), { expirationTtl: MEMORY_TTL });
  } catch (err) {
    console.error('Error saving chat memory to KV:', err);
  }
}

/**
 * Clears chat memory for a Telegram user.
 */
export async function clearChatMemory(kv: KVNamespace, chatId: number): Promise<void> {
  try {
    await kv.delete(`chat_memory_${chatId}`);
  } catch (err) {
    console.error('Error clearing memory in KV:', err);
  }
}
