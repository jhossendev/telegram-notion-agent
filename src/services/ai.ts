import { AISummaryResult, NotionPageItem } from '../types';
import { ChatMessage } from './memory';

const AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

export type UserIntent = 'SAVE_NOTE' | 'CHAT_OR_QUERY';

/**
 * Classifies non-URL text inputs into either a note to save or a conversational question/chat.
 */
export async function classifyIntent(ai: any, text: string): Promise<UserIntent> {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();

  // If user is asking HOW to save a note or stating intent to save a note without actual content
  const saveIntentPhrases = [
    'i want to save a note',
    'how to save a note',
    'save note',
    'save a note',
    'how do i save a note',
    'how to save notes',
    'i need to save a note',
    'save a note for me',
  ];
  if (saveIntentPhrases.includes(lower)) {
    return 'CHAT_OR_QUERY';
  }

  // Explicit note content prefixes
  if (
    lower.startsWith('note:') ||
    lower.startsWith('save:') ||
    lower.startsWith('/save') ||
    lower.startsWith('todo:') ||
    lower.startsWith('idea:') ||
    lower.startsWith('memo:')
  ) {
    return 'SAVE_NOTE';
  }

  // Common greetings and short conversational messages
  const greetings = ['hello', 'hi', 'hey', 'good morning', 'good evening', 'good afternoon', 'hola', 'yo', 'sup'];
  if (greetings.includes(lower) || lower.length < 5) {
    return 'CHAT_OR_QUERY';
  }

  // Question indicators, follow-ups, & capability inquiries
  if (
    lower.endsWith('?') ||
    lower.includes('what can') ||
    lower.startsWith('what') ||
    lower.startsWith('how') ||
    lower.startsWith('where') ||
    lower.startsWith('when') ||
    lower.startsWith('why') ||
    lower.startsWith('who') ||
    lower.startsWith('find') ||
    lower.startsWith('search') ||
    lower.startsWith('tell me') ||
    lower.startsWith('show me') ||
    lower.startsWith('can you') ||
    lower.includes('delete') ||
    lower.includes('remove') ||
    lower.includes('archive') ||
    lower.includes('note') ||
    lower.includes('notion') ||
    lower === 'yes' ||
    lower === 'no' ||
    lower.includes('it')
  ) {
    return 'CHAT_OR_QUERY';
  }

  // Use AI for ambiguous messages
  const prompt = `Classify the following Telegram user message into one of two categories:
1. CHAT_OR_QUERY: The user is greeting, asking a question, asking what you can do, asking to delete/check notes, following up on a conversation, or engaging in chat.
2. SAVE_NOTE: The user is providing actual standalone note content, a thought, a memo, or a document summary they explicitly want to store in Notion.

Message: "${trimmed.slice(0, 300)}"

Respond ONLY with either "CHAT_OR_QUERY" or "SAVE_NOTE".`;

  try {
    const response: any = await ai.run(AI_MODEL, {
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.1,
      max_tokens: 10,
    });

    const resText = (response?.response || response?.content || '').trim().toUpperCase();
    if (resText.includes('SAVE_NOTE')) return 'SAVE_NOTE';
    return 'CHAT_OR_QUERY';
  } catch (err) {
    console.error('Intent classification error, defaulting to CHAT_OR_QUERY:', err);
    return 'CHAT_OR_QUERY';
  }
}

/**
 * Uses Cloudflare Workers AI (Llama 3.3 70B) to generate structured, high-value summaries.
 */
export async function generateSummaryAndTags(
  ai: any,
  title: string,
  content: string,
  itemType: 'Website' | 'YouTube' | 'Document' | 'Note'
): Promise<AISummaryResult> {
  const prompt = `You are an expert developer knowledge assistant.
Analyze the content below and produce a structured, direct, high-value summary.

Title: "${title}"
Type: "${itemType}"
Content Excerpt:
"""
${content.slice(0, 4500)}
"""

Instructions:
Generate a clean, structured summary string formatted with clear sections:
- Overview: A simple, direct 1-2 sentence explanation of what this site/tool/content is.
- Main Features: 2-3 bullet points listing the core features or capabilities.
- Developer Value: 1-2 sentences on how this helps developers or users solve problems.
- Free Plan / Pricing: Explicitly state the free tier/plan details or pricing model if available (or "Free plan details not explicitly specified").

Also provide 2-4 tags (lowercase, e.g. "cdn", "serverless", "dev-tools") and a clean title.

Respond ONLY with valid JSON in this exact structure:
{
  "overview": "Direct 1-2 sentence overview...",
  "mainFeatures": ["Feature bullet 1", "Feature bullet 2"],
  "developerValue": "How it helps developers...",
  "freePlanDetails": "Free plan or pricing information...",
  "tags": ["tag1", "tag2"],
  "suggestedTitle": "Clean Concise Title"
}`;

  try {
    const response: any = await ai.run(AI_MODEL, {
      messages: [
        { role: 'system', content: 'You are an AI assistant that outputs strictly valid JSON.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.2,
      max_tokens: 600,
    });

    const rawText = response?.response || response?.content || '';
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);

      const overview = parsed.overview || 'Overview unavailable.';
      const features = Array.isArray(parsed.mainFeatures)
        ? parsed.mainFeatures.map((f: string) => `• ${f}`).join('\n')
        : '';
      const devValue = parsed.developerValue ? `\n💡 Dev Value: ${parsed.developerValue}` : '';
      const freePlan = parsed.freePlanDetails ? `\n💳 Free Plan / Pricing: ${parsed.freePlanDetails}` : '';

      let formattedSummary = `📌 Overview: ${overview}\n`;
      if (features) {
        formattedSummary += `\n⚡ Key Features:\n${features}\n`;
      }
      if (devValue) {
        formattedSummary += `${devValue}\n`;
      }
      if (freePlan) {
        formattedSummary += `${freePlan}`;
      }

      return {
        summary: formattedSummary.trim(),
        tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 5) : [itemType.toLowerCase()],
        suggestedTitle: parsed.suggestedTitle || title,
        type: itemType,
      };
    }
  } catch (err) {
    console.error('Cloudflare Workers AI summarization error:', err);
  }

  return {
    summary: `📌 Overview: ${content.slice(0, 250)}...`,
    tags: [itemType.toLowerCase()],
    suggestedTitle: title,
    type: itemType,
  };
}

/**
 * Handles conversational chat & Q&A using multi-turn conversation history & retrieved Notion items.
 */
export async function answerQueryWithContext(
  ai: any,
  question: string,
  contextItems: NotionPageItem[],
  chatHistory: ChatMessage[] = []
): Promise<string> {
  const lower = question.trim().toLowerCase();

  // Handle greetings
  const greetings = ['hello', 'hi', 'hey', 'good morning', 'good evening', 'good afternoon', 'hola', 'yo', 'sup'];
  if (greetings.includes(lower)) {
    return `👋 **Hello!** I'm your AI Knowledge Assistant.

How can I help you today?
• 🔗 **Send any link or note** to save it directly into your Notion database.
• 💬 **Ask me any question** or search your saved notes (e.g. *"What did I save about Cloudflare?"*).
• 📚 Type **/recent** to see your latest saved notes.`;
  }

  // Handle capability inquiries
  if (
    lower.includes('what can you') ||
    lower.includes('what can u do') ||
    lower.includes('what are your features') ||
    lower === 'help'
  ) {
    return `🤖 **Here is what I can do for you:**

1. 🔗 **Save Links & Media:** Send any webpage, article, or YouTube link to scrape & organize in Notion.
2. 📝 **Save Notes:** Send <code>note: &lt;text&gt;</code> or <code>/save &lt;text&gt;</code> to save thoughts to Notion.
3. 💬 **Talk, Remember & Search:** Multi-turn conversation memory! Ask follow-up questions or search your notes.
4. 🗑️ **Delete Notes:** Tell me to *"Delete the YouTube note"* or *"Remove recent note"*.
5. 📚 **Recent Entries:** Type **/recent** to view your 5 latest saved items.`;
  }

  const historyText = chatHistory.length > 0
    ? chatHistory.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n')
    : 'No prior conversation history.';

  const formattedContext = contextItems.length > 0
    ? contextItems
        .map(
          (item, idx) => `
[Source ${idx + 1}]
ID: ${item.id}
Title: ${item.title}
URL: ${item.url}
Notion Page: ${item.notionUrl}
Summary: ${item.summary}
Tags: ${item.tags.join(', ')}
Created: ${item.createdTime}
`
        )
        .join('\n---\n')
    : 'No matching Notion pages were found in the database for this specific query.';

  const systemPersona = `You are the user's personal Telegram AI Assistant connected directly to their Notion Knowledge Base database.
CRITICAL SUPERMEMORY & PERSONA RULES:
1. You have SUPERMEMORY! You maintain conversation memory with the user. Use the conversation history to understand follow-ups and pronouns like "it", "that note", "delete it", "yes", or "the YouTube note".
2. You ARE their Notion Knowledge Assistant. NEVER recommend third-party competing apps like Evernote, OneNote, or physical notebooks.
3. If the user asks whether they have saved notes, asks if there are any notes in Notion, or asks to check/view their notes, list and describe their actual saved Notion notes from context.
4. Use clean Markdown compatible with Telegram (bold **text**, italic *text*, code \`text\`, bullet points).`;

  const prompt = `Recent Conversation History:
"""
${historyText}
"""

User Latest Message: "${question}"

Retrieved Notion Context:
"""
${formattedContext}
"""`;

  try {
    const response: any = await ai.run(AI_MODEL, {
      messages: [
        {
          role: 'system',
          content: systemPersona,
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.5,
      max_tokens: 800,
    });

    const aiAnswer = response?.response || response?.content;
    if (aiAnswer && aiAnswer.trim()) {
      return aiAnswer.trim();
    }
  } catch (err: any) {
    console.error('AI Q&A Execution Error:', err);
    return `⚠️ Error executing AI model: ${err.message || String(err)}`;
  }

  // Fallback if AI output empty but context exists
  if (contextItems.length > 0) {
    let fallbackMsg = `📚 **Here are matching items from your Notion database:**\n\n`;
    contextItems.forEach((item, idx) => {
      fallbackMsg += `${idx + 1}. **[${item.title}](${item.notionUrl})**\n${item.summary}\n\n`;
    });
    return fallbackMsg.trim();
  }

  return `🤖 I checked your Notion database for "${question}". No matching notes were found.`;
}
