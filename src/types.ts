export interface Env {
  // Cloudflare Workers AI Binding
  AI: Ai;

  // Cloudflare Workers KV Memory Namespace
  MEMORY: KVNamespace;

  // Environment Secrets
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  NOTION_API_KEY: string;
  NOTION_DATABASE_ID: string;
  ALLOWED_TELEGRAM_USER_ID: string;
}

export interface ScrapedPage {
  url: string;
  title: string;
  description: string;
  content: string;
  isYouTube: boolean;
}

export interface AISummaryResult {
  summary: string;
  tags: string[];
  suggestedTitle?: string;
  type: 'Website' | 'YouTube' | 'Document' | 'Note';
}

export interface NotionPageItem {
  id: string;
  title: string;
  url: string;
  type: string;
  summary: string;
  tags: string[];
  notionUrl: string;
  createdTime: string;
}
