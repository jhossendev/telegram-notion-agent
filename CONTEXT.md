# Telegram Notion Knowledge Agent - System Context & Spec

## Overview
A serverless Telegram Bot built on Cloudflare Workers that acts as a personal AI-powered knowledge assistant. 
It captures documents, links (articles, websites, YouTube videos), and notes sent via Telegram, automatically scrapes and summarizes full page context using Cloudflare Workers AI (Llama 3), and organizes them inside a structured Notion Database. Users can also search and talk to their saved knowledge directly through Telegram.

---

## Technical Stack
- **Runtime & Hosting**: Cloudflare Workers (TypeScript)
- **Configuration**: `wrangler.jsonc` (with `nodejs_compat` enabled)
- **Framework / Router**: Hono (`hono`) for fast HTTP route handling (Telegram Webhooks)
- **AI Model**: Cloudflare Workers AI (`@cf/meta/llama-3.1-8b-instruct`) via env binding `AI`
- **Database**: Official Notion API (`@notionhq/client`)
- **Telegram Bot API**: Telegram Webhook handling
- **HTML/Content Extractor**: Custom HTML text parser & metadata extractor for full page context

---

## Architecture & Data Flow

### 1. Ingestion Flow (Save Links / Notes)
1. **Receive Webhook**: Telegram sends incoming message to `POST /webhook`.
2. **Security & Auth**: Validate `X-Telegram-Bot-Api-Secret-Token` and ensure sender's Telegram `user_id` matches `ALLOWED_TELEGRAM_USER_ID`.
3. **Intent Detection**:
   - If message contains a URL: 
     - Fetch page HTML / metadata.
     - Extract page title, main article body / description.
     - Run Cloudflare Workers AI (`@cf/meta/llama-3.1-8b-instruct`) to generate a 2-3 sentence summary and 2-4 category tags.
     - Create a new item in the Notion Database with properties (Title, URL, Type, Summary, Tags, Date, Status).
     - Write the full extracted page content into the body blocks of the Notion page.
   - If message is a plain text note:
     - Run AI auto-summarizer & tagger.
     - Create Notion Database entry with type `Note`.
     - Write full note text into Notion page body.
4. **Telegram Response**: Send confirmation card with direct link to the created Notion page, AI summary, and tags.

### 2. Retrieval & Chat Flow (Search / Ask)
1. **Command `/ask <query>` or `/search <query>`**:
   - Query Notion Database using Notion API search (`notion.search` / database filter).
   - Retrieve relevant page titles, summaries, and body excerpts.
   - Feed retrieved content into Cloudflare Workers AI prompt with user's question.
2. **Command `/recent`**:
   - Retrieve last 5 saved entries from Notion Database and list them with clickable Notion links.
3. **Response**: Send synthesized answer back to Telegram with cited Notion page links.

---

## Notion Database Schema
Database Name: **Inbox & Knowledge Base**
Properties:
- `Name` (Title): Page or note title
- `URL` (URL): Original webpage link (if link)
- `Type` (Select): `Website` | `YouTube` | `Document` | `Note`
- `Summary` (Rich Text): AI-generated summary
- `Tags` (Multi-select): AI-suggested categories (e.g. `#tech`, `#ai`, `#reading`)
- `Date` (Date): Creation timestamp
- `Status` (Select): `Processed` | `Unread` | `Archived`

Page Body:
- Full page content / full note text organized into Notion paragraph blocks.

---

## Security & Secrets (`wrangler.jsonc`)
Required Secrets:
- `TELEGRAM_BOT_TOKEN`: Secret Telegram API bot token
- `TELEGRAM_WEBHOOK_SECRET`: Secret header token to verify Telegram webhooks
- `NOTION_API_KEY`: Notion Integration Token
- `NOTION_DATABASE_ID`: Target Notion Database ID
- `ALLOWED_TELEGRAM_USER_ID`: Numeric Telegram User ID allowed to access the bot
