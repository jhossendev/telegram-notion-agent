import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import app from './index';

interface RecordedCall {
  url: string;
  method: string;
  body: any;
}

const CHAT_ID = 555;

const NEWEST_PAGE = {
  id: 'page-2',
  properties: {
    Name: { title: [{ plain_text: 'Cloudflare Workers guide' }] },
    Type: { select: { name: 'Website' } },
    URL: { url: 'https://example.com/workers' },
  },
  url: 'https://notion.so/page-2',
  created_time: '2026-07-21T00:00:00Z',
};

const YOUTUBE_PAGE = {
  id: 'page-1',
  properties: {
    Name: { title: [{ plain_text: 'AI agents talk' }] },
    Type: { select: { name: 'YouTube' } },
    URL: { url: 'https://example.com/video' },
  },
  url: 'https://notion.so/page-1',
  created_time: '2026-07-20T00:00:00Z',
};

function jsonResponse(payload: any) {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  } as unknown as Response;
}

function makeKV() {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

function makeEnv() {
  return {
    TELEGRAM_BOT_TOKEN: 'bot-token',
    NOTION_API_KEY: 'notion-key',
    NOTION_DATABASE_ID: 'db-id',
    MEMORY: makeKV(),
    AI: { run: async () => ({ response: 'You can ask me to delete a note.' }) },
  } as any;
}

let calls: RecordedCall[] = [];

function installFetchStub() {
  vi.stubGlobal('fetch', async (input: any, init: any = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, body });

    if (url.includes('api.notion.com')) {
      if (url.includes('/v1/databases/')) {
        return jsonResponse({ results: [NEWEST_PAGE, YOUTUBE_PAGE] });
      }
      return jsonResponse({ results: [], object: 'page' });
    }
    return jsonResponse({ ok: true, result: {} });
  });
}

async function postUpdate(env: any, update: any) {
  const pending: Promise<any>[] = [];
  await app.request(
    '/webhook',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(update),
    },
    env,
    { waitUntil: (p: Promise<any>) => pending.push(p), passThroughOnException() {} } as any
  );
  await Promise.all(pending);
}

function textMessage(text: string) {
  return {
    update_id: 1,
    message: {
      message_id: 10,
      from: { id: CHAT_ID, first_name: 'J' },
      chat: { id: CHAT_ID, type: 'private' },
      text,
    },
  };
}

function callbackQuery(data: string) {
  return {
    update_id: 2,
    callback_query: {
      id: 'cb-1',
      from: { id: CHAT_ID, first_name: 'J' },
      message: { message_id: 77, chat: { id: CHAT_ID, type: 'private' }, text: 'Confirm delete?' },
      data,
    },
  };
}

function archiveCalls() {
  return calls.filter((c) => c.method === 'PATCH' && c.url.includes('/v1/pages/'));
}

function telegramMessages() {
  return calls.filter((c) => c.url.includes('api.telegram.org'));
}

beforeEach(() => {
  calls = [];
  installFetchStub();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('webhook delete flow', () => {
  it('answers a question about deleting without archiving a page', async () => {
    const env = makeEnv();
    await postUpdate(env, textMessage('how do I delete a note?'));

    expect(archiveCalls()).toHaveLength(0);
    const sent = telegramMessages();
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0].body)).toContain('You can ask me to delete a note.');
    const pendingKeys = [...env.MEMORY.store.keys()].filter((key) => key.startsWith('pending_delete_'));
    expect(pendingKeys).toEqual([]);
  });

  it('does not archive a page for a negated sentence', async () => {
    const env = makeEnv();
    await postUpdate(env, textMessage('do not delete anything'));

    expect(archiveCalls()).toHaveLength(0);
    expect(JSON.stringify(telegramMessages()[0].body)).not.toContain('confirm_delete');
    expect([...env.MEMORY.store.keys()].some((key) => key.startsWith('pending_delete_'))).toBe(false);
  });

  it('asks for confirmation and names the target page instead of archiving at once', async () => {
    const env = makeEnv();
    await postUpdate(env, textMessage('delete the youtube note'));

    expect(archiveCalls()).toHaveLength(0);
    const sent = telegramMessages();
    expect(sent).toHaveLength(1);
    expect(sent[0].body.reply_markup.inline_keyboard[0][0].callback_data).toBe('confirm_delete:page-1');
    expect(sent[0].body.text).toContain('AI agents talk');

    const pending = JSON.parse(env.MEMORY.store.get(`pending_delete_${CHAT_ID}_page-1`) as string);
    expect(pending.title).toBe('AI agents talk');
  });

  it('archives the named page only after the confirm button is pressed', async () => {
    const env = makeEnv();
    await postUpdate(env, textMessage('delete the youtube note'));
    calls = [];

    await postUpdate(env, callbackQuery('confirm_delete:page-1'));

    const archived = archiveCalls();
    expect(archived).toHaveLength(1);
    expect(archived[0].url).toBe('https://api.notion.com/v1/pages/page1');
    expect(archived[0].body).toEqual({ archived: true });
    expect(env.MEMORY.store.has(`pending_delete_${CHAT_ID}_page-1`)).toBe(false);
  });

  it('keeps the page when the user cancels', async () => {
    const env = makeEnv();
    await postUpdate(env, textMessage('delete the youtube note'));
    calls = [];

    await postUpdate(env, callbackQuery('cancel_delete:page-1'));

    expect(archiveCalls()).toHaveLength(0);
    expect(env.MEMORY.store.has(`pending_delete_${CHAT_ID}_page-1`)).toBe(false);
  });

  it('does not archive when no delete request is pending', async () => {
    const env = makeEnv();
    await postUpdate(env, callbackQuery('confirm_delete:page-1'));

    expect(archiveCalls()).toHaveLength(0);
  });

  it('archives the page a superseded card names, not the newest pending one', async () => {
    const env = makeEnv();
    await postUpdate(env, textMessage('delete the youtube note'));
    const firstCard = telegramMessages()[0].body;
    const firstConfirm = firstCard.reply_markup.inline_keyboard[0][0].callback_data;

    calls = [];
    await postUpdate(env, textMessage('delete the cloudflare note'));
    const secondConfirm = telegramMessages()[0].body.reply_markup.inline_keyboard[0][0].callback_data;
    expect(secondConfirm).toBe('confirm_delete:page-2');
    calls = [];

    await postUpdate(env, callbackQuery(firstConfirm));

    const archived = archiveCalls();
    expect(archived).toHaveLength(1);
    expect(archived[0].url).toBe('https://api.notion.com/v1/pages/page1');
  });

  it('reports an expired request for a button that carries no page id', async () => {
    const env = makeEnv();
    await postUpdate(env, textMessage('delete the youtube note'));
    calls = [];

    await postUpdate(env, callbackQuery('confirm_delete'));

    expect(archiveCalls()).toHaveLength(0);
    const edited = telegramMessages().map((c) => String(c.body.text || ''));
    expect(edited.some((text) => text.includes('expired'))).toBe(true);
  });
});
