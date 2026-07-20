# 🤖 Telegram Notion Knowledge Agent

A serverless Telegram Bot built on **Cloudflare Workers** using **Hono**, **Cloudflare Workers AI (Llama 3)**, and the **Notion API**.

It acts as your personal AI knowledge capture assistant:
1. **Save Links & Notes**: Send any link (webpage, article, YouTube video) or text note to the Telegram bot. It automatically scrapes full page details, generates an AI summary with category tags, and creates a formatted entry in your Notion Database with the full context in the page body.
2. **Talk & Search**: Use `/ask <question>` or `/search <query>` to perform AI-synthesized Q&A across your saved knowledge base with cited Notion page links.
3. **Recent Items**: Use `/recent` to list your latest 5 entries.
4. **Private & Secure**: Locked down to your specific Telegram User ID.

---

## 🛠️ Prerequisites

1. **Cloudflare Account**: For deploying Cloudflare Workers and accessing Cloudflare Workers AI.
2. **Telegram Bot Token**: Created via [@BotFather](https://t.me/BotFather) on Telegram.
3. **Notion Integration & Database**:
   - Create an Integration at [notion.so/my-integrations](https://www.notion.so/my-integrations) and get your **Internal Integration Secret**.
   - Create a Notion Database titled **"Inbox & Knowledge Base"**.
   - Share/connect your database with your Integration.
   - Note the **Database ID** (found in your database page URL: `notion.so/workspace/{DATABASE_ID}?v=...`).

---

## 📋 Notion Database Setup

Add the following properties to your Notion Database:

| Property Name | Type | Options / Note |
|---|---|---|
| `Name` | **Title** | Default title property |
| `URL` | **URL** | Webpage link |
| `Type` | **Select** | Options: `Website`, `YouTube`, `Document`, `Note` |
| `Summary` | **Rich Text** | AI-generated summary |
| `Tags` | **Multi-select** | Auto-generated tag options |
| `Status` | **Select** | Options: `Processed`, `Unread`, `Archived` |
| `Date` | **Date** | Creation date |

---

## 🚀 Deployment Instructions

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Cloudflare Secrets
Run the following `wrangler secret` commands to configure your production credentials:

```bash
# 1. Telegram Bot API Token
npx wrangler secret put TELEGRAM_BOT_TOKEN

# 2. Secret token for verifying webhook requests
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET

# 3. Notion Integration Token
npx wrangler secret put NOTION_API_KEY

# 4. Notion Database ID
npx wrangler secret put NOTION_DATABASE_ID

# 5. Your Telegram Numeric User ID (obtain from @userinfobot)
npx wrangler secret put ALLOWED_TELEGRAM_USER_ID
```

### 3. Deploy Worker to Cloudflare
```bash
npm run deploy
```

After deployment, Wrangler will output your worker's live URL (e.g. `https://telegram-notion-agent.<your-subdomain>.workers.dev`).

### 4. Register Telegram Webhook
Register your Cloudflare Worker URL with Telegram using curl:

```bash
curl -X POST "https://api.telegram.org/bot<YOUR_TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://telegram-notion-agent.<your-subdomain>.workers.dev/webhook",
    "secret_token": "<YOUR_TELEGRAM_WEBHOOK_SECRET>"
  }'
```

---

## 🧪 Local Testing & Verification

Run unit tests locally:
```bash
npm test
```

Run Wrangler dev server locally:
```bash
npx wrangler dev
```

---

## 📱 Bot Commands

| Command | Action |
|---|---|
| `<URL>` or `<Text>` | Auto-scrapes page, generates AI summary/tags, and saves to Notion |
| `/ask <question>` | Searches Notion database and answers your question using AI synthesis |
| `/search <query>` | Searches matching entries in Notion |
| `/recent` | Returns your 5 most recently saved Notion entries |
| `/help` | Shows bot usage instructions |
