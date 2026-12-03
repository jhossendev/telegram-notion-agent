# 🤖 Telegram Notion AI Knowledge Agent v2.2

A powerful serverless Telegram Bot built on **Cloudflare Workers** using **Hono**, **Cloudflare Workers AI (Llama 3.3 70B)**, **Cloudflare Workers KV (Supermemory)**, and the **Notion REST API**.

It acts as your personal AI knowledge capture & retrieval assistant:
1. **🔗 Link Scraping & Summarization**: Send any link (webpages, articles, YouTube videos). Automatically scrapes page metadata, extracts YouTube oEmbed details, generates structured AI summaries with category tags, and creates formatted entries in your Notion Database.
2. **🧠 Supermemory (Multi-Turn Chat)**: Persists conversation memory in Cloudflare KV so you can ask follow-up questions (*"Can you delete it?"*, *"Tell me more about that note"*).
3. **🔍 Interactive & Full-Text Search**: Use `/search` or `/search <query>` to perform full-text Notion search with tokenized fallback matching.
4. **🗑️ Delete & Archive**: Delete or archive notes from Notion with a natural language command (*"Delete the YouTube note"*). The bot shows the page it will archive and waits for a confirmation button, so a question or a negated sentence never removes a note.
5. **📚 Recent Items**: Use `/recent` to view your 5 latest saved items.
6. **🔒 Private & Secure**: Restrict access to your specific Telegram User ID.

---

## 🛠️ Tech Stack & Architecture

- **Runtime**: Cloudflare Workers (Edge Serverless)
- **Framework**: Hono
- **AI Engine**: Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`)
- **Memory Storage**: Cloudflare Workers KV (`MEMORY` namespace)
- **Database Integration**: Notion REST API v2022-06-28
- **Media Scraper**: Native fetch + YouTube oEmbed API (`https://www.youtube.com/oembed`)

---

## 📋 Notion Database Setup

Add the following properties to your Notion Database (**"Inbox & Knowledge Base"**):

| Property Name | Type | Options / Note |
|---|---|---|
| `Name` | **Title** | Entry title |
| `URL` | **URL** | Original webpage or YouTube link |
| `Type` | **Select** | Options: `Website`, `YouTube`, `Document`, `Note` |
| `Summary` | **Rich Text** | Structured AI summary (Overview, Features, Dev Value, Pricing) |
| `Tags` | **Multi-select** | Auto-generated tags |
| `Status` | **Select** | Options: `Processed`, `Unread`, `Archived` |
| `Date` | **Date** | Creation date |

---

## 🚀 Deployment Instructions

### 1. Install Dependencies
```bash
npm install
```

### 2. Create Cloudflare Workers KV Memory Namespace
```bash
npx wrangler kv namespace create MEMORY
```

### 3. Configure Secrets
```bash
# Telegram Bot API Token
npx wrangler secret put TELEGRAM_BOT_TOKEN

# Webhook Secret Verification Header
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET

# Notion Integration Token
npx wrangler secret put NOTION_API_KEY

# Notion Database ID
npx wrangler secret put NOTION_DATABASE_ID

# Allowed Telegram User ID
npx wrangler secret put ALLOWED_TELEGRAM_USER_ID
```

### 4. Deploy to Cloudflare Workers
```bash
npm run deploy
```

---

## 📱 Bot Commands & Usage

| Command | Action |
|---|---|
| `<URL>` | Scrapes page/video, generates AI summary, and saves to Notion |
| `note: <text>` / `/save <text>` | Prompts confirmation preview card to save note to Notion |
| `/search` / `/search <query>` | Performs full-text search across Notion database |
| `Delete it` / `Delete <title>` | Shows a confirmation card with the target page, then archives that note from the Notion workspace |
| `/recent` | Returns 5 most recently saved Notion entries |
| `/help` / `/start` | Displays interactive menu & usage guide |

---

## 🧪 Testing & Verification

Run Vitest unit tests locally:
```bash
npm test
```
