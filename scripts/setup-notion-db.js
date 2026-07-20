const { Client } = require('@notionhq/client');

const NOTION_API_KEY = process.argv[2] || process.env.NOTION_API_KEY;

if (!NOTION_API_KEY) {
  console.error('Please provide NOTION_API_KEY');
  process.exit(1);
}

const notion = new Client({ auth: NOTION_API_KEY });

async function setup() {
  console.log('🔍 Searching for pages shared with Notion Integration...');
  const searchRes = await notion.search({
    filter: { property: 'object', value: 'page' },
  });

  if (searchRes.results.length === 0) {
    console.log('\n❌ No pages found!');
    console.log('👉 Please open Notion, create or open a page, click "..." in top right -> Connections -> Add Connection -> Select your integration.');
    return;
  }

  const parentPage = searchRes.results[0];
  console.log(`\n✅ Found target parent page: "${parentPage.properties?.title?.title?.[0]?.plain_text || 'Untitled'}" (ID: ${parentPage.id})`);

  console.log('🚀 Creating "Inbox & Knowledge Base" database in Notion...');

  const db = await notion.databases.create({
    parent: { type: 'page_id', page_id: parentPage.id },
    title: [
      {
        type: 'text',
        text: { content: 'Inbox & Knowledge Base' },
      },
    ],
    properties: {
      Name: {
        title: {},
      },
      URL: {
        url: {},
      },
      Type: {
        select: {
          options: [
            { name: 'Website', color: 'blue' },
            { name: 'YouTube', color: 'red' },
            { name: 'Document', color: 'green' },
            { name: 'Note', color: 'purple' },
          ],
        },
      },
      Summary: {
        rich_text: {},
      },
      Tags: {
        multi_select: {
          options: [
            { name: 'tech', color: 'blue' },
            { name: 'ai', color: 'purple' },
            { name: 'video', color: 'red' },
            { name: 'reading', color: 'orange' },
          ],
        },
      },
      Status: {
        select: {
          options: [
            { name: 'Processed', color: 'green' },
            { name: 'Unread', color: 'yellow' },
            { name: 'Archived', color: 'gray' },
          ],
        },
      },
      Date: {
        date: {},
      },
    },
  });

  console.log('\n🎉 Notion Database successfully created!');
  console.log(`📌 Database Title: Inbox & Knowledge Base`);
  console.log(`🔑 NOTION_DATABASE_ID: ${db.id.replace(/-/g, '')}`);
  console.log(`🔗 Database URL: ${db.url}`);
}

setup().catch((err) => {
  console.error('Error setting up Notion Database:', err);
});
