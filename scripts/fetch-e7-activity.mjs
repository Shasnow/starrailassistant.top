// 第七史诗（TapTap / STOVE）官方公告抓取脚本
// 用法：node scripts/fetch-e7-activity.mjs [条数]，默认国服和国际服各板块分别取最新 10 篇
// 国服：官方列表 → /moment/{id}，从详情页取发布时间、帖首配图和正文
// 国际服：BOARD/1003 更新资讯，BOARD/1014 活动公告，正文在 value.list[].content
// 输出到 tmp/e7-notice/{game}/，不直接覆盖活动日历。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TAP_BASE = "https://www.taptap.cn";
const STOVE_BASE = "https://api.onstove.com/cwms/v3.0/article_group/BOARD";
const OUT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "tmp", "e7-notice");
const NOW = Date.now();
const COUNT = Number(process.argv[2] ?? 10); // 每个板块保留条数
// 列表包含置顶帖，多取几篇再按发布时间排序。
const FETCH_COUNT = COUNT + 5;

// 解析时间：兼容已带时区偏移的字符串、纯数字（秒或毫秒）和本地时间（默认按 Asia/Shanghai 补 +08:00）。
function parseTime(value) {
  if (value == null) return NaN;
  if (typeof value === "number") return value;
  const text = String(value).trim();
  if (/^\d+$/.test(text)) return Number(text);
  return Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(text) ? text : `${text}+08:00`);
}

// STOVE 的 create_datetime 可能是数字或字符串，单位可能是秒或毫秒，统一成毫秒。
function stoveTime(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return NaN;
  return n < 1e12 ? n * 1000 : n;
}

// 数字实体偶有越界码点，退回原文而不是抛 RangeError。
function safeCodePoint(code, fallback) {
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
}

async function request(url) {
  const get = () => fetch(url, { signal: AbortSignal.timeout(20000) });
  const response = await get().catch((error) => {
    if (error.cause?.code !== "ECONNRESET") throw error;
    return get();
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`);
  return response;
}

// TapTap 懒加载图片的 src 是占位图，STOVE 的图片地址省略了协议。
function mediaUrl(tag) {
  const src = /\sdata-src="([^"]+)"/i.exec(tag) || /\ssrc="([^"]+)"/i.exec(tag);
  return (src?.[1] || "").replace(/^\/\//, "https://").replace(/&amp;/g, "&");
}

const NAMED_ENTITIES = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", middot: "·", times: "×",
  ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", hellip: "…", ndash: "–", mdash: "—",
};

// HTML 正文 → 文本，图片留在原段落，表格里的道具图和说明放在同一行。
function htmlToText(html) {
  return html
    .replace(/\s+/g, " ")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<div [^>]*itemprop="video"[^>]*>.*?(<img\b[^>]*>)/gi, (_, img) => {
      const url = mediaUrl(img);
      return url.startsWith("https://") ? `[视频封面 ${url}]\n` : "";
    })
    .replace(/<(img|iframe)\b[^>]*>/gi, (tag, type) => {
      const url = mediaUrl(tag);
      return url.startsWith("https://") ? `[${type === "img" ? "图" : "视频"} ${url}]` : "";
    })
    .replace(/<a\b[^>]*\shref="(https:\/\/[^"]+)"[^>]*>(.*?)<\/a>/gi, "$2 ($1)")
    .replace(/<\/(td|th)>/gi, "\t")
    .replace(/<(?:br\b|\/(?:div|p|li|h[1-6]|tr|figure)\b)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\s*\t/g, "\t")
    .replace(/&#x([0-9a-f]+);/gi, (m, hex) => safeCodePoint(parseInt(hex, 16), m))
    .replace(/&#(\d+);/g, (m, num) => safeCodePoint(Number(num), m))
    .replace(/&([a-z]+);/gi, (m, name) => NAMED_ENTITIES[name] ?? m);
}

// 正文容器内有嵌套的 div，按层级截取，排除下方的评论和推荐帖。
function articleBody(html, url) {
  const start = /<div [^>]*itemprop="text"[^>]*>/.exec(html);
  if (!start) throw new Error(`未找到公告正文 ${url}`);
  const body = html.slice(start.index + start[0].length);
  let depth = 1;
  let offset = 0;
  let content = "";
  for (const tag of body.matchAll(/<\/?div\b[^>]*>/gi)) {
    if (depth === 1 && tag[0].includes("tap-rich-content__app-card")) {
      content += body.slice(offset, tag.index);
      offset = -1;
    }
    depth += tag[0].startsWith("</") ? -1 : 1;
    if (depth === 1 && offset === -1) offset = tag.index + tag[0].length;
    if (!depth) return content + body.slice(offset, tag.index);
  }
  throw new Error(`公告正文不完整 ${url}`);
}

async function tapNotice(id) {
  const url = `${TAP_BASE}/moment/${id}`;
  const html = await (await request(url)).text();
  const meta = /<script [^>]*data-hid="moment-ld-json"[^>]*>(.*?)<\/script>/s.exec(html);
  if (!meta) throw new Error(`未找到公告信息 ${url}`);
  const { headline, datePublished, url: canonical } = JSON.parse(meta[1]);
  const canonicalId = /\/moment\/(\d+)/.exec(canonical ?? "")?.[1];
  if (canonicalId && canonicalId !== String(id)) throw new Error(`原帖地址与列表不符 ${url}`);
  const gallery = new Set();
  for (const [, img] of html.matchAll(/<div [^>]*finder-gallery__slide[^>]*>.*?(<img\b[^>]*>)/gs)) {
    const src = mediaUrl(img);
    if (src.startsWith("https://")) gallery.add(src);
  }
  return {
    id, url, title: headline.split(" - 第七史诗")[0], published: datePublished, category: "官方公告",
    gallery: [...gallery], body: htmlToText(articleBody(html, url)),
  };
}

function latest(notices) {
  return notices.sort((a, b) => Date.parse(b.published) - Date.parse(a.published)).slice(0, COUNT);
}

// 国服只排除壁纸、角色解析和单独的充值宣传。探险攻略、赛事战报可能含活动时间。
function skipCNNotice({ title, body }) {
  const excluded = /^壁纸上新[丨|]|「[^」]+」解析攻略$|官方支付中心优惠券领取活动开启[！!]?$|充值[^丨|]*回馈[！!]?$/;
  return excluded.test(title) && !/签到|登录奖励|登录游戏即可|限时活动|强化活动|观赛奖励|活动副本|支线活动/.test(body);
}

async function fetchCN() {
  const ids = new Set();
  const notices = [];
  for (let page = 1; ; page++) {
    const url = `${TAP_BASE}/app/262162/topic?type=official&page=${page}`;
    const html = await (await request(url)).text();
    const pending = [];
    for (const [, id] of html.matchAll(/<a\b[^>]*moment-article__link[^>]*href="\/moment\/(\d+)\b/g)) {
      if (ids.has(id)) continue;
      ids.add(id);
      pending.push(id);
    }
    if (!pending.length) {
      if (page === 1) throw new Error(`未找到官方帖子 ${url}`);
      break;
    }
    for (let i = 0; i < pending.length && notices.length < FETCH_COUNT; i += 3) {
      const batch = await Promise.all(pending.slice(i, i + 3).map(tapNotice));
      for (const post of batch) {
        const time = parseTime(post.published);
        if (!Number.isFinite(time)) throw new Error(`发布时间无效 ${post.url}`);
        if (!skipCNNotice(post)) notices.push(post);
      }
    }
    if (notices.length >= FETCH_COUNT || !/<link\b[^>]*rel="next"/.test(html)) break;
  }
  return latest(notices);
}

async function fetchBoard(board, category) {
  const notices = [];
  const seen = new Set();
  for (let page = 1; ; page++) {
    const url = `${STOVE_BASE}/${board}/article/list?content_yn=Y&sort_type_code=LATEST&page=${page}&size=${Math.min(FETCH_COUNT, 20)}`;
    const { value } = await (await request(url)).json();
    if (!value?.list?.length) throw new Error(`${category}列表为空 ${url}`);
    const count = seen.size;
    for (const { article_id: id, title, create_datetime: time, content } of value.list) {
      if (!/^\d+$/.test(id) || !Number.isFinite(stoveTime(time))) throw new Error(`文章编号或时间无效 ${url}`);
      if (seen.has(id)) continue;
      seen.add(id);
      if (!content) throw new Error(`${category}缺少正文 ${id}`);
      notices.push({
        id, url: `https://page.onstove.com/epicseven/tw/view/${id}`,
        title: title.trim(), published: new Date(stoveTime(time)).toISOString(), category,
        body: htmlToText(content),
      });
    }
    if (seen.size === count) throw new Error(`${category}分页重复 ${url}`);
    if (notices.length >= FETCH_COUNT || value.next_yn === "N" || page * value.size >= value.total) break;
  }
  return latest(notices);
}

async function fetchGlobal() {
  const boards = await Promise.all([fetchBoard(1003, "更新资讯"), fetchBoard(1014, "活动公告")]);
  const posts = new Map(boards.flat().map((post) => [post.id, post]));
  return [...posts.values()].sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
}

async function save(game, notices) {
  const calendar = new URL(`../public/api/v1/activity/${game}.json`, import.meta.url);
  let activities = [];
  try {
    ({ activities } = JSON.parse(await readFile(calendar, "utf8")));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    console.warn(`未找到活动日历 ${game}.json，retained 按空处理`);
  }
  // 时间解析失败时保守保留活动，避免静默丢数据。
  const retained = activities.filter(({ endTime }) => {
    const time = parseTime(endTime);
    return !Number.isFinite(time) || time >= NOW;
  });
  const dir = join(OUT_ROOT, game);
  await mkdir(dir, { recursive: true });
  const index = [];
  for (const { body, ...post } of notices) {
    const content = body.split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
    if (!content) throw new Error(`公告正文为空 ${post.url}`);
    const file = `${post.id}.txt`;
    const header = [
      `标题：${post.title}`, `发布时间：${post.published}`, `分类：${post.category}`, `原帖：${post.url}`,
      ...(post.gallery ?? []).map((src) => `帖首配图：${src}`),
    ];
    await writeFile(join(dir, file), `${header.join("\n")}\n\n${content}\n`);
    index.push({ ...post, file });
  }
  await writeFile(join(dir, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
  await writeFile(join(dir, "retained.json"), `${JSON.stringify(retained, null, 2)}\n`);
  return `${game}: ${index.length} 篇 → ${dir}`;
}

async function main() {
  if (!Number.isSafeInteger(COUNT) || COUNT < 1) throw new Error("条数必须是正整数");
  const results = await Promise.allSettled([
    fetchCN().then((posts) => save("e7-cn", posts)),
    fetchGlobal().then((posts) => save("e7-global", posts)),
  ]);
  let failed = false;
  const lines = results.map((result) => {
    if (result.status === "fulfilled") return result.value;
    failed = true;
    return `失败: ${result.reason?.message ?? result.reason}`;
  });
  console.log(lines.join("\n"));
  if (failed) process.exitCode = 1;
  console.log("\n- index.json：元数据（id/标题/发布时间/分类/原帖链接/国服帖首配图）");
  console.log("- {id}.txt：每篇正文原文（未做活动解析）");
  console.log("- retained.json：现有日历中尚未结束的活动（按新公告修订、去重）");
  console.log("用法：先读 index.json 选择目标帖子（最新一篇版本更新公告，再取活动总览和单独发布的活动说明），");
  console.log("      核对各区活动时间和配图后写入 public/api/v1/activity/e7-{cn,global}.json（Step 7 结构，2 空格缩进）。");
  console.log("可选参数：条数，默认每个板块 10 篇（国服官方公告、国际服更新资讯、国际服活动公告）。");
}

main().catch((e) => {
  console.error(`抓取失败: ${e.message}`);
  process.exit(1);
});
