// Feed parsing (RSS 2.0, Atom, RDF/RSS 1.0). Reads only title, description, image, link, date and categories.
import { XMLParser } from "fast-xml-parser";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  removeNSPrefix: false,
  processEntities: true,
  htmlEntities: true,
  cdataPropName: false,
  trimValues: true,
});

const arr = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
const text = (x) => {
  if (x == null) return "";
  if (typeof x === "string" || typeof x === "number") return String(x);
  if (Array.isArray(x)) return text(x[0]);
  return text(x["#text"] ?? x["@href"] ?? "");
};

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…" };
export function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

// Read images inside the HTML first (TOI puts the photo in the description), then strip tags.
export function htmlToText(html) {
  const raw = decodeEntities(String(html || ""));
  const img = raw.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1] || null;
  const plain = decodeEntities(raw.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s*(The post .* appeared first on .*|Continue reading.*|Read more\W*|\[…\]|\[\.\.\.\])\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return { text: plain, img };
}

function imageOf(item, descImg) {
  const media = [...arr(item["media:content"]), ...arr(item["media:group"]?.["media:content"]), ...arr(item["media:thumbnail"])];
  for (const m of media) {
    const url = m?.["@url"];
    if (url && (!m["@medium"] || m["@medium"] === "image") && !/\.(mp4|mp3|m3u8)(\?|$)/i.test(url)) return url;
  }
  for (const e of arr(item.enclosure)) if (/^image\//.test(e?.["@type"] || "") && e["@url"]) return e["@url"];
  return descImg;
}

const toHttps = (u) => (u && /^https?:\/\//i.test(u) ? u : null);

export function parseFeed(xml) {
  const doc = parser.parse(xml);
  let items = [], kind;
  if (doc.rss && "channel" in doc.rss) { kind = "rss"; items = arr(doc.rss.channel?.item); }
  else if (doc.feed !== undefined) { kind = "atom"; items = arr(doc.feed?.entry); }
  else if (doc["rdf:RDF"] !== undefined) { kind = "rdf"; items = arr(doc["rdf:RDF"]?.item); }
  else throw new Error("Not an RSS, Atom or RDF feed");

  return items.map((it) => {
    const link = kind === "atom"
      ? text(arr(it.link).find((l) => !l["@rel"] || l["@rel"] === "alternate") ?? it.link)
      : text(it.link) || text(it.guid);
    const descHtml = text(it.description ?? it.summary ?? it["content:encoded"] ?? it.content);
    const { text: description, img } = htmlToText(descHtml);
    const date = text(it.pubDate ?? it["dc:date"] ?? it.published ?? it.updated);
    const categories = arr(it.category).map((c) => text(c) || c?.["@term"] || "").filter(Boolean);
    return {
      title: htmlToText(text(it.title)).text,
      description,
      link: toHttps(link.trim()),
      image: toHttps(imageOf(it, img)),
      date: date ? new Date(date) : null,
      categories,
    };
  }).filter((i) => i.title && i.link);
}
