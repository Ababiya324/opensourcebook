import { describe, expect, it } from "vitest";
import { decodeEntities, metaContent, tagContent } from "../src/extract/html";
import { parseFeed } from "../src/extract/readers/feed";
import { htmlParagraphs } from "../src/extract/readers/reader";

describe("decodeEntities", () => {
  it("decodes decimal and hex numeric character references", () => {
    expect(decodeEntities("It&#8217;s")).toBe("It’s");
    expect(decodeEntities("em&#x2014;dash")).toBe("em—dash");
    expect(decodeEntities("&#169;")).toBe("©");
    expect(decodeEntities("&#x2019;")).toBe("’");
  });

  it("leaves an out-of-range numeric reference harmless", () => {
    expect(decodeEntities("before&#99999999;after")).toBe("beforeafter");
    expect(decodeEntities("a&#0;b&#xd800;c")).toBe("abc");
  });

  it("decodes &amp; last so &amp;lt; stays as the text &lt;", () => {
    expect(decodeEntities("&amp;lt;")).toBe("&lt;");
    expect(decodeEntities("&amp;gt;")).toBe("&gt;");
    expect(decodeEntities("&amp;amp;")).toBe("&amp;");
  });

  it("still decodes the named entities used in titles and feeds", () => {
    expect(decodeEntities("&nbsp;&quot;hi&#39;&apos;&lt;tag&gt;&amp;")).toBe(' "hi\'\'<tag>&');
  });
});

describe("title, feed and reader call sites", () => {
  it("decodes numeric entities in meta and tag titles", () => {
    const html = `<html><head><meta property="og:title" content="It&#8217;s fine &amp;lt;really&amp;gt;"><title>em&#x2014;dash</title></head></html>`;
    expect(metaContent(html, "og:title")).toBe("It’s fine &lt;really&gt;");
    expect(tagContent(html, "title")).toBe("em—dash");
  });

  it("decodes numeric entities in feed titles and item text", () => {
    const feed = parseFeed(`<?xml version="1.0"?><rss version="2.0"><channel><title>It&#8217;s a show</title><item><title>em&#x2014;dash episode</title><description>Say &amp;lt;hello&amp;gt;</description><link>https://example.com/1</link></item></channel></rss>`);
    expect(feed?.title).toBe("It’s a show");
    expect(feed?.items[0]?.title).toBe("em—dash episode");
    // rawTag decodes once, so &amp;lt; stays as the text &lt;
    expect(feed?.items[0]?.body).toBe("Say &lt;hello&gt;");
  });

  it("decodes numeric entities in htmlParagraphs without a second pass", () => {
    expect(htmlParagraphs("<p>It&#8217;s an em&#x2014;dash &amp;lt;ok&amp;gt;</p>")).toBe("It’s an em—dash &lt;ok&gt;");
  });
});
