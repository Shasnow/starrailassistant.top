// 《蓝色星原：旅谣》（azurpromilia.manjuu.com）官网资讯抓取脚本
// 官网是 React SPA，资讯接口在 https://api-grp.manjuu.com，GET 请求需带签名：
//   sign = md5(timestamp + 排序后的查询串)，timestamp = 毫秒时间戳（Math.ceil(Date.now())）
//   GET {apiBase}/announce/web/announcement/pagelatestlist?page=1&pageSize={n} → data.rows
//   GET {apiBase}/announce/web/announcement/getdetail?id={id} → data.contentUrl（静态 HTML 正文）
// 正文在 contentUrl 返回的 HTML 里，需要再请求一次并剥离标签。
//
// 把原文输出到项目 tmp/ap-notice/zh-CN/ 目录，不做活动/时间解析，由 agent 读取后整理。
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const GAMES = {
  "zh-CN": {
    apiBase: "https://api-grp.manjuu.com",
    lang: "zh",
    referer: "https://azurpromilia.manjuu.com/",
  },
};

const COUNT = Number(process.argv[2]) || 5; // 保留条数
// 输出到项目根目录下的 tmp/ap-notice（脚本位于 scripts/，根目录为其上一级）
const OUT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "tmp", "ap-notice");

const CATEGORY = { news: "新闻", notice: "公告", activity: "活动" };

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

// 封面：条目自带 pc/mobile 封面，缺失时退回正文首图
function firstImage(html) {
  const m = /<img[^>]*src="([^"]+)"/i.exec(html || "");
  return m ? m[1] : "";
}

// 毫秒时间戳 → 北京时间 "YYYY-MM-DD HH:mm:ss"
function toBeijing(ms) {
  return new Date(ms + 8 * 60 * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
}

// 生成带签名的 GET 请求地址与请求头
function signedRequest(cfg, path, params = {}) {
  const query = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  const timestamp = String(Math.ceil(Date.now()));
  const sign = createHash("md5").update(`${timestamp}${query}`).digest("hex");
  return {
    url: `${cfg.apiBase}${path}${query ? `?${query}` : ""}`,
    headers: {
      "Content-Type": "application/json",
      "device-id": "",
      "grp-trace-id": "",
      "sdk-version": "2.4.1",
      "grp-box-id": "",
      lang: cfg.lang,
      sign,
      timestamp,
      Referer: cfg.referer,
      "User-Agent": "Mozilla/5.0",
    },
  };
}

async function getJson(cfg, path, params) {
  const { url, headers } = signedRequest(cfg, path, params);
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.json();
}

async function fetchLocale(locale, cfg) {
  const res = await getJson(cfg, "/announce/web/announcement/pagelatestlist", {
    page: 1,
    pageSize: COUNT,
  });
  if (res.code !== 0) throw new Error(`${locale} 接口异常：code=${res.code} ${res.msg}`);
  const rows = (res.data?.rows ?? []).slice(0, COUNT);
  if (!rows.length) throw new Error(`${locale} 列表为空，接口可能已变更`);

  const outDir = join(OUT_ROOT, locale);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const index = [];
  for (const item of rows) {
    const detail = await getJson(cfg, "/announce/web/announcement/getdetail", { id: item.id });
    const contentUrl = detail?.data?.contentUrl || "";
    let html = "";
    if (contentUrl) {
      const contentRes = await fetch(contentUrl, {
        headers: { Referer: cfg.referer, "User-Agent": "Mozilla/5.0" },
      });
      if (!contentRes.ok) throw new Error(`HTTP ${contentRes.status} ${contentUrl}`);
      html = await contentRes.text();
    }
    const body = htmlToText(html) || "(接口未返回正文)";
    const file = `${item.id}.txt`;
    const header = [
      `标题：${item.title}`,
      `发布时间：${toBeijing(item.startTime)}`,
      `分类：${CATEGORY[item.type] ?? item.type ?? ""}`,
      `正文：${contentUrl}`,
      "",
      "————————————————",
      "",
    ].join("\n");
    writeFileSync(join(outDir, file), header + body, "utf8");
    index.push({
      id: item.id,
      title: item.title,
      published: toBeijing(item.startTime),
      category: CATEGORY[item.type] ?? item.type ?? "",
      cover: item.pcCoverImageUrl || item.mobileCoverImageUrl || firstImage(html),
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
  console.log("\n- index.json：元数据（id/标题/发布时间/分类/封面）");
  console.log("- {id}.txt：每篇正文原文（未做活动解析）");
  console.log("用法：先读 index.json 选择目标帖子（最新一篇版本更新公告，再取活动说明），");
  console.log("      提取版本与活动时间后写入 public/api/v1/activity/ap.json（Step 7 结构，2 空格缩进）。");
  console.log(`可选参数：条数，默认 ${COUNT}`);
}

main().catch((e) => {
  console.error(`抓取失败: ${e.message}`);
  process.exit(1);
});
