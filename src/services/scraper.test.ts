import { describe, it, expect } from 'vitest';
import { scrapeUrl } from './scraper';

describe('Scraper Service Unit Tests', () => {
  it('should scrape YouTube video metadata via oEmbed', async () => {
    const res = await scrapeUrl('https://youtu.be/M6mYodf0dJM?si=K2eFwQ_rMdL_u-wD');
    expect(res.isYouTube).toBe(true);
    expect(res.title).toContain('mattpocock/skills');
    expect(res.description).toContain('Matt Pocock');
  });
});
