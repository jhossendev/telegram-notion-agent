import { describe, it, expect } from 'vitest';
import {
  parseTelegramUpdate,
  formatSummaryCard,
  formatRecentItemsCard,
  isExplicitDeleteRequest,
} from './telegram';

describe('Telegram Service Unit Tests', () => {
  it('should correctly parse valid Telegram webhook updates', () => {
    const update = {
      update_id: 1001,
      message: {
        message_id: 42,
        from: { id: 123456789, first_name: 'John', username: 'johndoe' },
        chat: { id: 123456789, type: 'private' },
        text: 'https://example.com/article',
      },
    };

    const parsed = parseTelegramUpdate(update);
    expect(parsed).not.toBeNull();
    expect(parsed?.userId).toBe(123456789);
    expect(parsed?.chatId).toBe(123456789);
    expect(parsed?.text).toBe('https://example.com/article');
  });

  it('should return null for non-text update payloads', () => {
    const update = { update_id: 1002 };
    expect(parseTelegramUpdate(update)).toBeNull();
  });

  it('should format summary card correctly with HTML escaping', () => {
    const card = formatSummaryCard(
      'Test <Title> & More',
      'https://notion.so/test-page',
      'This is a summary text.',
      ['tech', 'ai'],
      'Website',
      'https://example.com'
    );

    expect(card).toContain('Saved to Notion!');
    expect(card).toContain('Summary & Key Details:');
    expect(card).toContain('#tech #ai');
    expect(card).toContain('https://notion.so/test-page');
  });

  it('should format recent items card correctly', () => {
    const items = [
      {
        id: 'page-1',
        title: 'Article 1',
        url: 'https://example.com/1',
        type: 'Website',
        summary: 'Summary 1',
        tags: ['web'],
        notionUrl: 'https://notion.so/page-1',
        createdTime: '2026-07-20T00:00:00Z',
      },
    ];

    const card = formatRecentItemsCard(items);
    expect(card).toContain('Recent Knowledge Base Items (1)');
    expect(card).toContain('Article 1');
    expect(card).toContain('#web');
  });
});

describe('isExplicitDeleteRequest', () => {
  it('accepts an imperative delete command', () => {
    expect(isExplicitDeleteRequest('Delete the YouTube note')).toBe(true);
    expect(isExplicitDeleteRequest('delete it')).toBe(true);
    expect(isExplicitDeleteRequest('Please archive the Cloudflare note')).toBe(true);
    expect(isExplicitDeleteRequest('can you remove recent note')).toBe(true);
  });

  it('rejects a question about deleting', () => {
    expect(isExplicitDeleteRequest('how do I delete a note?')).toBe(false);
    expect(isExplicitDeleteRequest('can you remove a saved note?')).toBe(false);
  });

  it('rejects a negated sentence', () => {
    expect(isExplicitDeleteRequest('do not delete anything')).toBe(false);
    expect(isExplicitDeleteRequest("don't delete anything")).toBe(false);
    expect(isExplicitDeleteRequest('never archive my notes')).toBe(false);
  });

  it('rejects text that only mentions a delete word inside another sentence', () => {
    expect(isExplicitDeleteRequest('I just saved a note about how to delete rows in SQL')).toBe(false);
    expect(isExplicitDeleteRequest('what did I archive last week')).toBe(false);
  });
});
