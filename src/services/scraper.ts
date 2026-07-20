import { ScrapedPage } from '../types';

/**
 * Scrapes metadata and readable main text content from a target URL.
 */
export async function scrapeUrl(urlStr: string): Promise<ScrapedPage> {
  let cleanUrl = urlStr.trim();
  if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
    cleanUrl = 'https://' + cleanUrl;
  }

  // Bulletproof YouTube Video ID extraction & oEmbed Handler
  const ytMatch = cleanUrl.match(
    /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([a-zA-Z0-9_-]{11})/i
  );

  if (ytMatch && ytMatch[1]) {
    const videoId = ytMatch[1];
    const cleanWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(cleanWatchUrl)}&format=json`;
      const res = await fetch(oembedUrl);
      if (res.ok) {
        const data: any = await res.json();
        const title = data.title || `YouTube Video (${videoId})`;
        const author = data.author_name || 'YouTube Creator';
        const description = `YouTube video by ${author}`;
        const content = `YouTube Video Title: ${title}\nChannel / Creator: ${author}\nPlatform: YouTube\nVideo URL: ${cleanWatchUrl}`;

        return {
          url: cleanWatchUrl,
          title,
          description,
          content,
          isYouTube: true,
        };
      }
    } catch (err) {
      console.error('YouTube oEmbed API fetch error:', err);
    }

    // Reliable fallback for YouTube videos if oEmbed is offline/private (never fetch YouTube HTML)
    return {
      url: cleanWatchUrl,
      title: `YouTube Video (${videoId})`,
      description: `YouTube video`,
      content: `YouTube Video Title: YouTube Video (${videoId})\nPlatform: YouTube\nVideo URL: ${cleanWatchUrl}`,
      isYouTube: true,
    };
  }

  const isYouTube = cleanUrl.includes('youtube.com/') || cleanUrl.includes('youtu.be/');

  try {
    const res = await fetch(cleanUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
      },
      redirect: 'follow',
    });

    if (!res.ok) {
      return {
        url: cleanUrl,
        title: cleanUrl,
        description: `Failed to fetch page content (HTTP ${res.status})`,
        content: `Could not retrieve context from ${cleanUrl}`,
        isYouTube,
      };
    }

    const html = await res.text();

    // Extract Title
    let title = extractMetaTag(html, 'og:title') || extractTagContent(html, 'title') || cleanUrl;
    title = cleanTitle(title);

    // Extract Description
    const description =
      extractMetaTag(html, 'og:description') ||
      extractMetaTag(html, 'description') ||
      '';

    // Extract Clean Text Content from HTML Body
    const mainContent = extractReadableText(html);

    return {
      url: cleanUrl,
      title,
      description,
      content: mainContent.slice(0, 8000),
      isYouTube,
    };
  } catch (err: any) {
    return {
      url: cleanUrl,
      title: cleanUrl,
      description: 'Error during fetching webpage.',
      content: `Fetch error: ${err.message || String(err)}`,
      isYouTube,
    };
  }
}

/**
 * Extract meta property or name content from HTML
 */
function extractMetaTag(html: string, propName: string): string | null {
  const reg = new RegExp(
    `<meta\\s+(?:property|name)=["'](?:og:)?${propName.replace('og:', '')}["']\\s+content=["']([^"']+)["']`,
    'i'
  );
  const match = html.match(reg);
  if (match && match[1]) return decodeHtmlEntities(match[1]);

  const reversedReg = new RegExp(
    `<meta\\s+content=["']([^"']+)["']\\s+(?:property|name)=["'](?:og:)?${propName.replace('og:', '')}["']`,
    'i'
  );
  const matchRev = html.match(reversedReg);
  if (matchRev && matchRev[1]) return decodeHtmlEntities(matchRev[1]);

  return null;
}

/**
 * Extract inner text of an HTML tag (e.g. <title>)
 */
function extractTagContent(html: string, tagName: string): string | null {
  const reg = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, 'i');
  const match = html.match(reg);
  return match && match[1] ? decodeHtmlEntities(match[1].trim()) : null;
}

/**
 * Extracts clean body text by stripping scripts, styles, and markup tags
 */
function extractReadableText(html: string): string {
  // Remove script and style tags
  let clean = html.replace(/<script[\s\S]*?<\/script>/gi, '');
  clean = clean.replace(/<style[\s\S]*?<\/style>/gi, '');
  clean = clean.replace(/<svg[\s\S]*?<\/svg>/gi, '');
  clean = clean.replace(/<nav[\s\S]*?<\/nav>/gi, '');
  clean = clean.replace(/<header[\s\S]*?<\/header>/gi, '');
  clean = clean.replace(/<footer[\s\S]*?<\/footer>/gi, '');

  // Extract paragraphs, headings, and list items
  const blockMatches = clean.match(/<(p|h1|h2|h3|h4|h5|h6|li|article|section)[^>]*>([\s\S]*?)<\/\1>/gi);
  if (blockMatches && blockMatches.length > 0) {
    const textBlocks = blockMatches
      .map((block) => block.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
      .map(decodeHtmlEntities)
      .filter((text) => text.length > 15);

    if (textBlocks.length > 0) {
      return textBlocks.join('\n\n');
    }
  }

  // Fallback: strip all tags with space
  let text = clean.replace(/<[^>]+>/g, ' ');
  text = decodeHtmlEntities(text);
  return text.replace(/\s+/g, ' ').trim();
}

function cleanTitle(title: string): string {
  return title
    .replace(/\s+/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}
