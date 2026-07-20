import { Client } from '@notionhq/client';
import { NotionPageItem } from '../types';

export interface CreateEntryParams {
  title: string;
  url?: string;
  type: 'Website' | 'YouTube' | 'Document' | 'Note';
  summary: string;
  tags: string[];
  fullContent?: string;
}

/**
 * Creates a new entry in the Notion Knowledge Base database.
 */
export async function createKnowledgeEntry(
  apiKey: string,
  databaseId: string,
  params: CreateEntryParams
): Promise<{ id: string; notionUrl: string }> {
  const notion = new Client({ auth: apiKey });

  // Format tags for Notion Multi-select
  const multiSelectTags = params.tags.map((tag) => ({
    name: tag.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 50) || 'note',
  }));

  // Build Notion page properties
  const properties: any = {
    Name: {
      title: [
        {
          text: {
            content: params.title.slice(0, 2000),
          },
        },
      ],
    },
    Type: {
      select: {
        name: params.type,
      },
    },
    Summary: {
      rich_text: [
        {
          text: {
            content: params.summary.slice(0, 2000),
          },
        },
      ],
    },
    Tags: {
      multi_select: multiSelectTags,
    },
    Status: {
      select: {
        name: 'Processed',
      },
    },
    Date: {
      date: {
        start: new Date().toISOString(),
      },
    },
  };

  if (params.url) {
    properties.URL = {
      url: params.url,
    };
  }

  // Build children blocks for full text context inside page body
  const childrenBlocks: any[] = [];

  // Summary heading & block
  childrenBlocks.push({
    object: 'block',
    type: 'heading_2',
    heading_2: {
      rich_text: [{ type: 'text', text: { content: '💡 AI Summary & Takeaways' } }],
    },
  });

  childrenBlocks.push({
    object: 'block',
    type: 'paragraph',
    paragraph: {
      rich_text: [{ type: 'text', text: { content: params.summary } }],
    },
  });

  // Full Context section if available
  if (params.fullContent && params.fullContent.trim()) {
    childrenBlocks.push({
      object: 'block',
      type: 'heading_2',
      heading_2: {
        rich_text: [{ type: 'text', text: { content: '📄 Full Extracted Context' } }],
      },
    });

    const chunks = chunkText(params.fullContent, 1800);
    for (const chunk of chunks.slice(0, 15)) {
      childrenBlocks.push({
        object: 'block',
        type: 'paragraph',
        paragraph: {
          rich_text: [{ type: 'text', text: { content: chunk } }],
        },
      });
    }
  }

  const response = await notion.pages.create({
    parent: { database_id: databaseId },
    properties,
    children: childrenBlocks,
  });

  const pageId = response.id;
  const cleanId = pageId.replace(/-/g, '');
  const notionUrl = `https://notion.so/${cleanId}`;

  return { id: pageId, notionUrl };
}

/**
 * Searches the Notion Database for matching notes/links based on a text query.
 */
export async function searchNotionKnowledge(
  apiKey: string,
  databaseId: string,
  query: string
): Promise<NotionPageItem[]> {
  const cleanDbId = databaseId.replace(/-/g, '');

  try {
    const res = await fetch(`https://api.notion.com/v1/databases/${cleanDbId}/query`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        filter: {
          or: [
            { property: 'Name', title: { contains: query } },
            { property: 'Summary', rich_text: { contains: query } },
          ],
        },
        page_size: 5,
      }),
    });

    if (!res.ok) {
      throw new Error(`Notion query HTTP error ${res.status}`);
    }

    const data: any = await res.json();
    return (data.results || []).map((page: any) => parseNotionPage(page));
  } catch (err) {
    console.error('Notion query error, falling back to global search:', err);
    const notion = new Client({ auth: apiKey });
    const searchRes = await notion.search({
      query,
      filter: { property: 'object', value: 'page' },
      page_size: 5,
    });
    return searchRes.results.map((page: any) => parseNotionPage(page));
  }
}

/**
 * Retrieves the most recent items from the Notion Database.
 */
export async function getRecentNotionKnowledge(
  apiKey: string,
  databaseId: string,
  limit: number = 5
): Promise<NotionPageItem[]> {
  const cleanDbId = databaseId.replace(/-/g, '');

  const res = await fetch(`https://api.notion.com/v1/databases/${cleanDbId}/query`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Notion-Version': '2022-06-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sorts: [
        {
          timestamp: 'created_time',
          direction: 'descending',
        },
      ],
      page_size: limit,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    console.error(`Notion API error (HTTP ${res.status}):`, errBody);
    throw new Error(`Notion API HTTP error ${res.status}`);
  }

  const data: any = await res.json();
  return (data.results || []).map((page: any) => parseNotionPage(page));
}

function parseNotionPage(page: any): NotionPageItem {
  const props = page.properties || {};
  const title =
    props.Name?.title?.[0]?.plain_text ||
    props.Title?.title?.[0]?.plain_text ||
    'Untitled Note';
  const url = props.URL?.url || props.Url?.url || '';
  const type = props.Type?.select?.name || 'Note';
  const summary = props.Summary?.rich_text?.[0]?.plain_text || '';
  const tags =
    props.Tags?.multi_select?.map((t: any) => t.name) || [];

  const cleanId = page.id.replace(/-/g, '');
  const notionUrl = page.url || `https://notion.so/${cleanId}`;

  return {
    id: page.id,
    title,
    url,
    type,
    summary,
    tags,
    notionUrl,
    createdTime: page.created_time || new Date().toISOString(),
  };
}

/**
 * Archives (deletes) a page in Notion by page ID.
 */
export async function archiveNotionPage(
  apiKey: string,
  pageId: string
): Promise<boolean> {
  const cleanPageId = pageId.replace(/-/g, '');
  try {
    const res = await fetch(`https://api.notion.com/v1/pages/${cleanPageId}`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ archived: true }),
    });

    return res.ok;
  } catch (err) {
    console.error('Error archiving Notion page:', err);
    return false;
  }
}

function chunkText(text: string, chunkSize: number): string[] {
  const chunks: string[] = [];
  let index = 0;
  while (index < text.length) {
    chunks.push(text.slice(index, index + chunkSize));
    index += chunkSize;
  }
  return chunks;
}
