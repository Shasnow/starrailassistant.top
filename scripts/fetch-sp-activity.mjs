// 《白银之城》（Silver Palace）官网资讯抓取脚本
//
// 官网是 Nuxt SPA，文章列表与正文都走 /server/index.php：
//   GET {origin}/server/index.php/home/news_list?lang={lang}&page=1&size={n}
//   GET {origin}/server/index.php/home/news_detail?id={id}   （正文在 data.content HTML 里）
// 国服与海外服是两套域名/语言：zh-cn 用 www.silverpalace.cn，en-us 用
// silverpalace.elementagames.com；接口无需签名。
//
// 把原文输出到项目 tmp/sp-notice/{locale}/ 目录，不做活动/时间解析，由 agent 读取后整理。
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const GAMES = {
  "zh-CN": {
    origin: "https://www.silverpalace.cn",
    lang: "zh-cn",
    referer: "https://www.silverpalace.cn/zh-cn",
  },
  "en-US": {
    origin: "https://silverpalace.elementagames.com",
    lang: "en-us",
    referer: "https://silverpalace.elementagames.com/en-us",
  },
};

const COUNT = Number(process.argv[2]) || 5; // 每个语言保留条数
// 输出到项目根目录下的 tmp/sp-notice（脚本位于 scripts/，根目录为其上一级）
const OUT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "tmp", "sp-notice");

const CATEGORY = {
  "zh-CN": { news: "新闻", announcements: "公告", events: "活动" },
  "en-US": { news: "News", announcements: "Announcements", events: "Events" },
};

// HTML 正文 → 文本（图片保留为标记，标签剥离，实体还原，空白归并）
const NAMED_ENTITIES = {
  ldquo: "\u201c", rdquo: "\u201d", lsquo: "\u2018", rsquo: "\u2019",
  hellip: "\u2026", mdash: "\u2014", ndash: "\u2013", middot: "\u00b7",
  le: "\u2264", ge: "\u2265", times: "\u00d7", deg: "\u00b0",
  copy: "\u00a9", reg: "\u00ae", trade: "\u2122", bull: "\u2022",
};
function htmlToText(html) {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<img[^>]*src="([^"]+)"[^>]*>/gi, "\n[图 $1]\n")
    .replace(/<(?:br|\/div|\/p|\/li|\/h[1-6]|\/tr|\/td|\/th)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&([a-z]+);/gi, (m, name) => NAMED_ENTITIES[name] ?? m)
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Unix 秒 → 北京时间 "YYYY-MM-DD HH:mm:ss"
function toBeijing(seconds) {
  return new Date(seconds * 1000 + 8 * 60 * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
}

async function getJson(url, cfg) {
  const res = await fetch(url, {
    headers: { Referer: cfg.referer, "User-Agent": "Mozilla/5.0" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.json();
}

async function fetchLocale(locale, cfg) {
  const listRes = await getJson(
    `${cfg.origin}/server/index.php/home/news_list?lang=${cfg.lang}&page=1&size=${COUNT}`,
    cfg
  );
  if (listRes.code !== 0) throw new Error(`${locale} 接口异常：code=${listRes.code} ${listRes.desc}`);
  const rows = (listRes.data?.list ?? []).slice(0, COUNT);
  if (!rows.length) throw new Error(`${locale} 列表为空，接口可能已变更`);

  const outDir = join(OUT_ROOT, locale);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const index = [];
  for (const item of rows) {
    const detailRes = await getJson(
      `${cfg.origin}/server/index.php/home/news_detail?id=${item.id}`,
      cfg
    );
    const content = detailRes?.data?.content || "";
    const body = htmlToText(content) || "(接口未返回正文)";
    const file = `${item.id}.txt`;
    const published = toBeijing(Number(item.show_time));
    const category = CATEGORY[locale]?.[item.category] ?? item.category ?? "";
    const header = [
      `标题：${item.title}`,
      `发布时间：${published}`,
      `分类：${category}`,
      `链接：${cfg.referer.replace(/\/$/, "")}/newsDetail?id=${item.id}`,
      "",
      "————————————————",
      "",
    ].join("\n");
    writeFileSync(join(outDir, file), header + body, "utf8");
    index.push({
      id: item.id,
      title: item.title,
      published,
      category,
      intro: item.desc || "",
      cover: item.banner_img || item.cover || "",
      file,
    });
  }

  writeFileSync(join(outDir, "index.json"), JSON.stringify(index, null, 2), "utf8");
  console.log(`${locale}: ${index.length} 篇 → ${outDir}`);
}

async function main() {
  mkdirSync(OUT_ROOT, { recursive: true });
  for (const [locale, cfg] of Object.entries(GAMES)) {
    await fetchLocale(locale, cfg);
  }
  console.log("\n- index.json：元数据（id/标题/发布时间/分类/摘要/封面）");
  console.log("- {id}.txt：每篇正文原文（未做活动解析）");
  console.log("用法：先读 index.json 选择目标帖子（最新一篇版本更新公告，再取活动说明），");
  console.log("      提取版本与活动时间后写入 public/api/v1/activity/sp{,-en-US}.json（Step 7 结构，2 空格缩进）。");
  console.log(`可选参数：条数，默认 ${COUNT}`);
}

main().catch((e) => {
  console.error(`抓取失败: ${e.message}`);
  process.exit(1);
});
