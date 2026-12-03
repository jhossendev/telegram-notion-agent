import { Hono } from 'hono';
import { Env } from './types';
import {
  parseTelegramUpdate,
  parseTelegramCallbackQuery,
  sendTelegramMessage,
  editTelegramMessage,
  answerCallbackQuery,
  formatSummaryCard,
  formatRecentItemsCard,
  isExplicitDeleteRequest,
} from './services/telegram';
import { scrapeUrl } from './services/scraper';
import { generateSummaryAndTags, answerQueryWithContext } from './services/ai';
import {
  createKnowledgeEntry,
  searchNotionKnowledge,
  getRecentNotionKnowledge,
  archiveNotionPage,
} from './services/notion';
import { getChatMemory, addMessageToMemory } from './services/memory';

const app = new Hono<{ Bindings: Env }>();

const PENDING_DELETE_TTL = 900;

// Health Check Endpoint
app.get('/', (c) => {
  return c.json({ status: 'ok', service: 'Telegram Notion Agent', version: '2.2.0', memory: 'enabled' });
});

// Telegram Webhook Handler
app.post('/webhook', async (c) => {
  const env = c.env;

  // 1. Verify Secret Header Token if configured
  if (env.TELEGRAM_WEBHOOK_SECRET) {
    const headerSecret = c.req.header('X-Telegram-Bot-Api-Secret-Token');
    if (headerSecret !== env.TELEGRAM_WEBHOOK_SECRET) {
      return c.text('Unauthorized', 401);
    }
  }

  const body = await c.req.json();

  // 2. Handle Inline Button Clicks (Callback Queries)
  const cb = parseTelegramCallbackQuery(body);
  if (cb) {
    if (env.ALLOWED_TELEGRAM_USER_ID && String(cb.userId) !== String(env.ALLOWED_TELEGRAM_USER_ID)) {
      c.executionCtx.waitUntil(answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, cb.id, '⛔ Access Denied'));
      return c.text('OK');
    }

    c.executionCtx.waitUntil(
      (async () => {
        if (cb.data === 'cmd_recent') {
          await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, cb.id, 'Loading recent items...');
          try {
            const items = await getRecentNotionKnowledge(env.NOTION_API_KEY, env.NOTION_DATABASE_ID, 5);
            const card = formatRecentItemsCard(items);
            await sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, cb.chatId, card);
          } catch (err: any) {
            await sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, cb.chatId, `⚠️ Error: ${err.message || String(err)}`);
          }
          return;
        }

        if (cb.data === 'cmd_help') {
          await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, cb.id);
          const helpMsg = `🤖 <b>AI Knowledge Assistant Guide</b>

• 🔗 <b>Send Links:</b> Paste any URL to scrape & save automatically to Notion.
• 🔍 <b>Search Notion:</b> Type <code>/search</code> to search your Notion database.
• 💬 <b>Plain Text:</b> Send any message to discuss conversationally with AI.
• 📝 <b>Save Notes:</b> Type <code>note: &lt;text&gt;</code> or <code>/save &lt;text&gt;</code> to confirm & save to Notion.
• 🗑️ <b>Delete Notes:</b> Tell me to <i>"Delete recent note"</i> or <i>"Delete the YouTube note"</i>. I show the target page and wait for your confirmation.
• 📚 <b>View Recent:</b> Type <code>/recent</code>`;
          await sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, cb.chatId, helpMsg);
          return;
        }

        if (cb.data === 'cancel_save') {
          await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, cb.id, 'Cancelled');
          await editTelegramMessage(
            env.TELEGRAM_BOT_TOKEN,
            cb.chatId,
            cb.messageId,
            '❌ <b>Note saving cancelled.</b>'
          );
          return;
        }

        if (cb.data.startsWith('cancel_delete')) {
          const cancelledId = cb.data.split(':')[1] || '';
          await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, cb.id, 'Cancelled');
          if (cancelledId) {
            await env.MEMORY.delete(`pending_delete_${cb.chatId}_${cancelledId}`);
          }
          await editTelegramMessage(
            env.TELEGRAM_BOT_TOKEN,
            cb.chatId,
            cb.messageId,
            '❌ <b>Delete cancelled.</b> Nothing was removed from Notion.'
          );
          return;
        }

        if (cb.data.startsWith('confirm_delete')) {
          await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, cb.id, 'Archiving in Notion...');

          // The page id travels in the button, so a card that a newer request superseded
          // still archives the page that it names.
          const targetId = cb.data.split(':')[1] || '';
          const pendingKey = targetId ? `pending_delete_${cb.chatId}_${targetId}` : '';
          const pendingRaw = pendingKey ? await env.MEMORY.get(pendingKey) : null;
          let pending: { title?: string; notionUrl?: string } | null = null;
          try {
            pending = pendingRaw ? JSON.parse(pendingRaw) : null;
          } catch {
            pending = null;
          }

          if (!pendingKey || !pending) {
            await editTelegramMessage(
              env.TELEGRAM_BOT_TOKEN,
              cb.chatId,
              cb.messageId,
              '⚠️ <b>This delete request expired.</b> Send the delete command again.'
            );
            return;
          }

          await env.MEMORY.delete(pendingKey);

          const archived = await archiveNotionPage(env.NOTION_API_KEY, targetId);
          const title = pending.title || 'Untitled Note';
          const deleteResp = archived
            ? `🗑️ <b>Deleted from Notion!</b>\n\nArchived note: <a href="${escapeHtml(
                pending.notionUrl || ''
              )}">${escapeHtml(title)}</a>`
            : '⚠️ Failed to delete note from Notion. Please try again.';

          await editTelegramMessage(env.TELEGRAM_BOT_TOKEN, cb.chatId, cb.messageId, deleteResp);
          await addMessageToMemory(env.MEMORY, cb.chatId, 'assistant', deleteResp);
          return;
        }

        if (cb.data === 'confirm_save' || cb.data === 'save_convo_note') {
          await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, cb.id, 'Processing Notion save...');

          await editTelegramMessage(
            env.TELEGRAM_BOT_TOKEN,
            cb.chatId,
            cb.messageId,
            '⏳ <b>Summarizing note & saving to Notion...</b>'
          );

          let noteText = cb.messageText
            .replace(/^📝\s*Confirm Note to Save:[\s\S]*?"([\s\S]*?)"[\s\S]*/i, '$1')
            .replace(/⏳\s*Summarizing note & saving to Notion\.\.\./i, '')
            .trim();

          if (!noteText || noteText.length < 3) {
            noteText = cb.messageText;
          }

          const title = noteText.slice(0, 50) + (noteText.length > 50 ? '...' : '');
          const aiResult = await generateSummaryAndTags(env.AI, title, noteText, 'Note');

          const notionEntry = await createKnowledgeEntry(env.NOTION_API_KEY, env.NOTION_DATABASE_ID, {
            title: aiResult.suggestedTitle || title,
            type: 'Note',
            summary: aiResult.summary,
            tags: aiResult.tags,
            fullContent: noteText,
          });

          const card = formatSummaryCard(
            aiResult.suggestedTitle || title,
            notionEntry.notionUrl,
            aiResult.summary,
            aiResult.tags,
            'Note'
          );

          await editTelegramMessage(env.TELEGRAM_BOT_TOKEN, cb.chatId, cb.messageId, card);
        }
      })()
    );

    return c.text('OK');
  }

  // 3. Handle Message Updates
  const msg = parseTelegramUpdate(body);
  if (!msg) {
    return c.text('OK');
  }

  // Security Check: Restrict to allowed Telegram User ID
  if (env.ALLOWED_TELEGRAM_USER_ID && String(msg.userId) !== String(env.ALLOWED_TELEGRAM_USER_ID)) {
    console.warn(`Unauthorized access attempt from User ID: ${msg.userId}`);
    c.executionCtx.waitUntil(
      sendTelegramMessage(
        env.TELEGRAM_BOT_TOKEN,
        msg.chatId,
        '⛔ <b>Access Denied:</b> This bot is configured for private use only.'
      )
    );
    return c.text('OK');
  }

  const text = msg.text;

  // 4. Command Routing (/start, /help, /recent, /search)
  if (text.startsWith('/start') || text.startsWith('/help')) {
    const welcomeMsg = `🤖 <b>Welcome to your AI Knowledge Assistant!</b>

I remember our conversations and am linked directly to your Notion database.

<b>Commands & Usage:</b>
• 🔍 <b>Search Notion:</b> <code>/search</code> or <code>/search &lt;query&gt;</code>
• 📚 <b>View Recent:</b> <code>/recent</code> to see 5 latest saved items
• 🔗 <b>Send Links:</b> Automatically scraped, summarized, and saved to Notion
• 💬 <b>Plain Text:</b> Conversational AI with Supermemory
• 📝 <b>Save Notes:</b> <code>note: &lt;text&gt;</code> or <code>/save &lt;text&gt;</code>
• 🗑️ <b>Delete Notes:</b> Ask me to delete/archive any saved note`;

    const commandButtons = [
      [{ text: '📚 View 5 Recent Saved Items (/recent)', callback_data: 'cmd_recent' }],
      [{ text: '❓ How to Use & Commands (/help)', callback_data: 'cmd_help' }],
    ];

    c.executionCtx.waitUntil(
      sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, msg.chatId, welcomeMsg, 'HTML', commandButtons)
    );
    return c.text('OK');
  }

  if (text.startsWith('/recent')) {
    c.executionCtx.waitUntil(
      (async () => {
        try {
          const items = await getRecentNotionKnowledge(env.NOTION_API_KEY, env.NOTION_DATABASE_ID, 5);
          const card = formatRecentItemsCard(items);
          await sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, msg.chatId, card);
        } catch (err: any) {
          await sendTelegramMessage(
            env.TELEGRAM_BOT_TOKEN,
            msg.chatId,
            `⚠️ Error fetching recent Notion entries: ${err.message || String(err)}`
          );
        }
      })()
    );
    return c.text('OK');
  }

  // Interactive `/search` Command Handler
  if (text.startsWith('/search')) {
    const searchQuery = text.replace(/^\/search\s*/i, '').trim();

    if (!searchQuery) {
      // Set state in KV: awaiting search query from user
      c.executionCtx.waitUntil(
        (async () => {
          await env.MEMORY.put(`awaiting_search_${msg.chatId}`, 'true', { expirationTtl: 300 });
          await sendTelegramMessage(
            env.TELEGRAM_BOT_TOKEN,
            msg.chatId,
            '🔍 <b>What would you like to search in your Notion database?</b>\n\nPlease type your search term (e.g. <code>Cloudflare</code>, <code>YouTube</code>, <code>AI</code>)...'
          );
        })()
      );
      return c.text('OK');
    }

    // Direct search if query provided in /search command
    c.executionCtx.waitUntil(
      (async () => {
        try {
          const matchingItems = await searchNotionKnowledge(env.NOTION_API_KEY, env.NOTION_DATABASE_ID, searchQuery);

          if (matchingItems.length === 0) {
            await sendTelegramMessage(
              env.TELEGRAM_BOT_TOKEN,
              msg.chatId,
              `🔍 No matching items found in Notion for: "<b>${escapeHtml(searchQuery)}</b>".`
            );
            return;
          }

          const searchCard = formatRecentItemsCard(matchingItems);
          const finalCard =
            `🔍 <b>Search Results for "${escapeHtml(searchQuery)}":</b>\n\n` +
            searchCard.replace(/^📚 <b>Recent Saved Items:<\/b>\n\n/i, '');
          await sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, msg.chatId, finalCard);
        } catch (err: any) {
          await sendTelegramMessage(
            env.TELEGRAM_BOT_TOKEN,
            msg.chatId,
            `⚠️ Search error: ${err.message || String(err)}`
          );
        }
      })()
    );
    return c.text('OK');
  }

  // 5. Automatic Link Ingestion
  const urlRegex = /(https?:\/\/[^\s]+)/gi;
  const urlMatches = text.match(urlRegex);

  if (urlMatches && urlMatches.length > 0) {
    const targetUrl = urlMatches[0];
    c.executionCtx.waitUntil(
      (async () => {
        try {
          await sendTelegramMessage(
            env.TELEGRAM_BOT_TOKEN,
            msg.chatId,
            `⏳ Extracting web page content & generating AI summary...`
          );

          const scraped = await scrapeUrl(targetUrl);
          const itemType = scraped.isYouTube ? 'YouTube' : 'Website';

          const aiResult = await generateSummaryAndTags(
            env.AI,
            scraped.title,
            scraped.content || scraped.description,
            itemType
          );

          const notionEntry = await createKnowledgeEntry(env.NOTION_API_KEY, env.NOTION_DATABASE_ID, {
            title: aiResult.suggestedTitle || scraped.title,
            url: targetUrl,
            type: itemType,
            summary: aiResult.summary,
            tags: aiResult.tags,
            fullContent: scraped.content,
          });

          const card = formatSummaryCard(
            aiResult.suggestedTitle || scraped.title,
            notionEntry.notionUrl,
            aiResult.summary,
            aiResult.tags,
            itemType,
            targetUrl
          );
          await sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, msg.chatId, card);

          // Add to memory
          await addMessageToMemory(env.MEMORY, msg.chatId, 'user', text);
          await addMessageToMemory(
            env.MEMORY,
            msg.chatId,
            'assistant',
            `Saved link to Notion: ${aiResult.suggestedTitle || scraped.title}`
          );
        } catch (err: any) {
          console.error('URL ingestion error:', err);
          await sendTelegramMessage(
            env.TELEGRAM_BOT_TOKEN,
            msg.chatId,
            `❌ Failed to save URL to Notion: ${err.message || String(err)}`
          );
        }
      })()
    );
    return c.text('OK');
  }

  // 6. Explicit Note Confirmation via `/save` or `note:`
  if (/^(\/save|note:|save:)\s*/i.test(text)) {
    const noteContent = text.replace(/^(\/save|note:|save:)\s*/i, '').trim();

    if (!noteContent) {
      c.executionCtx.waitUntil(
        sendTelegramMessage(
          env.TELEGRAM_BOT_TOKEN,
          msg.chatId,
          '📝 Please provide text with your save command. Example: <code>/save Buy groceries tomorrow</code>'
        )
      );
      return c.text('OK');
    }

    const previewMsg = `📝 <b>Confirm Note to Save:</b>\n\n"${escapeHtml(noteContent)}"\n\nWould you like to save this note to your Notion database?`;

    c.executionCtx.waitUntil(
      sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, msg.chatId, previewMsg, 'HTML', [
        [
          { text: '✅ Confirm & Save to Notion', callback_data: 'confirm_save' },
          { text: '❌ Cancel', callback_data: 'cancel_save' },
        ],
      ])
    );
    return c.text('OK');
  }

  // 7. ALL PLAIN TEXT MESSAGES -> INTERACTIVE SEARCH CHECK, SUPERMEMORY CHAT & DELETE/RETRIEVAL
  c.executionCtx.waitUntil(
    (async () => {
      try {
        const lowerText = text.toLowerCase();

        // Check if user is in interactive /search state
        const isAwaitingSearch = await env.MEMORY.get(`awaiting_search_${msg.chatId}`);
        if (isAwaitingSearch) {
          await env.MEMORY.delete(`awaiting_search_${msg.chatId}`);

          const matchingItems = await searchNotionKnowledge(env.NOTION_API_KEY, env.NOTION_DATABASE_ID, text.trim());
          if (matchingItems.length === 0) {
            await sendTelegramMessage(
              env.TELEGRAM_BOT_TOKEN,
              msg.chatId,
              `🔍 No matching items found in Notion for: "<b>${escapeHtml(text.trim())}</b>".`
            );
            return;
          }

          const searchCard = formatRecentItemsCard(matchingItems);
          const finalCard =
            `🔍 <b>Search Results for "${escapeHtml(text.trim())}":</b>\n\n` +
            searchCard.replace(/^📚 <b>Recent Saved Items:<\/b>\n\n/i, '');
          await sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, msg.chatId, finalCard);
          return;
        }

        // Retrieve Chat Memory from KV
        const chatHistory = await getChatMemory(env.MEMORY, msg.chatId);

        // Check if the user gave an explicit DELETE or ARCHIVE command
        if (isExplicitDeleteRequest(text)) {
          const recentItems = await getRecentNotionKnowledge(env.NOTION_API_KEY, env.NOTION_DATABASE_ID, 5);

          if (recentItems.length > 0) {
            // Find the target from the message, or fall back to the most recent item
            let targetItem = recentItems[0];
            for (const item of recentItems) {
              if (lowerText.includes(item.type.toLowerCase()) || lowerText.includes(item.title.toLowerCase())) {
                targetItem = item;
                break;
              }
            }

            // Archiving is destructive, so it waits for a button that names the target page.
            await env.MEMORY.put(
              `pending_delete_${msg.chatId}_${targetItem.id}`,
              JSON.stringify({ title: targetItem.title, notionUrl: targetItem.notionUrl }),
              { expirationTtl: PENDING_DELETE_TTL }
            );

            await sendTelegramMessage(
              env.TELEGRAM_BOT_TOKEN,
              msg.chatId,
              `🗑️ <b>Confirm delete?</b>\n\nThis moves the note to the Notion trash:\n\n📌 <b>${escapeHtml(
                targetItem.title
              )}</b>\n${escapeHtml(targetItem.notionUrl)}`,
              'HTML',
              [
                [
                  { text: '🗑️ Delete from Notion', callback_data: `confirm_delete:${targetItem.id}` },
                  { text: '❌ Cancel', callback_data: `cancel_delete:${targetItem.id}` },
                ],
              ]
            );
            return;
          }
        }

        // Smart Note Retrieval Query Check
        const isNoteQuery =
          lowerText.includes('save notes') ||
          lowerText.includes('saved note') ||
          lowerText.includes('note in notion') ||
          lowerText.includes('saved notes') ||
          lowerText.includes('my notes') ||
          lowerText.includes('check notes') ||
          lowerText.includes('show notes') ||
          lowerText.includes('list notes');

        let matchingItems = [];
        if (isNoteQuery) {
          matchingItems = await getRecentNotionKnowledge(env.NOTION_API_KEY, env.NOTION_DATABASE_ID, 5);
        } else {
          matchingItems = await searchNotionKnowledge(env.NOTION_API_KEY, env.NOTION_DATABASE_ID, text);
        }

        // Answer using AI with Supermemory context
        const answer = await answerQueryWithContext(env.AI, text, matchingItems, chatHistory);
        await sendTelegramMessage(env.TELEGRAM_BOT_TOKEN, msg.chatId, answer, 'Markdown');

        // Persist messages to KV Supermemory
        await addMessageToMemory(env.MEMORY, msg.chatId, 'user', text);
        await addMessageToMemory(env.MEMORY, msg.chatId, 'assistant', answer);
      } catch (err: any) {
        console.error('Discussion handler error:', err);
        await sendTelegramMessage(
          env.TELEGRAM_BOT_TOKEN,
          msg.chatId,
          `⚠️ Something went wrong: ${err.message || String(err)}`
        );
      }
    })()
  );

  return c.text('OK');
});

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default app;
