export interface Game {
  id: string;
  name: string | Record<string, string>;
  locales: string[];
  defaultLocale: string;
  dataSources: Record<string, GameDataSource[]>;
  // 游戏活动数据更新模式：
  // - version（大版本周期型，如绝区零）：以固定大版本为更新周期，版本持续期间
  //   即使部分活动已结束，重新获取数据也不会得到新活动；仅在大版本正式结束时
  //   触发一次完整的数据更新流程。
  // - activity（持续活动型，如明日方舟）：没有明确的大版本概念，大活动进行期间
  //   可能推出另一个新活动；应在每个活动结束时立即触发数据更新流程，及时获取
  //   新活动信息。
  updateMode?: "version" | "activity"; // 活动数据更新模式，缺省按版本号格式自动识别
  hasPools?: boolean; // 是否包含卡池数据，缺省或 false 不包含
}

export interface GameDataSource {
  type: "html" | "script" | "pageData"; // 数据来源类型: html: HTML 页面，script: 脚本，pageData: 分页数据
  url?: string; // html 和 pageData 类型的 URL
  script?: string; // script 类型的脚本路径
  articleUrl?: string;  // pageData 类型的文章路径模板，{field} 占位符替换为数据条目中的同名字段（如 {cid}、{id}）
  // User-Agent 策略：缺省 = 不敏感，无 UA 也可访问；
  // "none" = 不要发送浏览器 UA
  userAgent?: "none";
}

export const games: Game[] = [
  {
    id: "sr",
    name: { "zh-CN": "崩坏：星穹铁道", en: "Honkai: Star Rail" },
    locales: ["zh-CN", "en-US"],
    defaultLocale: "zh-CN",
    dataSources: {
      all: [{ type: "script", script: "scripts/fetch-sr-activity.mjs" }],
    },
  },
  {
    id: "ys",
    name: { "zh-CN": "原神", en: "Genshin Impact" },
    locales: ["zh-CN", "en-US"],
    defaultLocale: "zh-CN",
    dataSources: {
      all: [{ type: "script", script: "scripts/fetch-ys-activity.mjs" }],
      "zh-CN": [{ type: "html", url: "https://ys.mihoyo.com/main/news" }],
      "en-US": [{ type: "html", url: "https://genshin.hoyoverse.com/en/news" }],
    },
  },
  {
    id: "zzz",
    name: { "zh-CN": "绝区零", en: "Zenless Zone Zero" },
    locales: ["zh-CN", "en-US"],
    defaultLocale: "zh-CN",
    dataSources: {
      "all": [{ type: "script", script: "scripts/fetch-zzz-activity.mjs" }],
    },
  },
  {
    id: "bh3",
    name: { "zh-CN": "崩坏3", en: "Honkai Impact 3rd" },
    locales: ["zh-CN", "en-US"],
    defaultLocale: "zh-CN",
    updateMode: "version",
    dataSources: {
      all: [{ type: "script", script: "scripts/fetch-bh3-activity.mjs" }],
    },
  },
  {
    id: "ww",
    name: { "zh-CN": "鸣潮", en: "Wuthering Waves" },
    locales: ["zh-CN", "en-US"],
    defaultLocale: "zh-CN",
    dataSources: {
      all: [{ type: "script", script: "scripts/fetch-ww-news.mjs" }],
      "zh-CN": [
        {
          type: "script",
          script: "scripts/fetch-ww-activity.mjs",
        }
      ],
    },
  },
  {
    id: "nte",
    name: { "zh-CN": "异环", en: "NTE" },
    locales: ["zh-CN", "en-US"],
    defaultLocale: "zh-CN",
    dataSources: {
      "zh-CN": [{ type: "html", url: "https://yh.wanmei.com/news/index.html" }],
      "en-US": [
        {
          type: "html",
          url: "https://nte.perfectworld.com/en/article/news/gamenews/index.html",
        },
      ],
    },
  },
  {
    id: "ba-cn",
    updateMode: "activity",
    name: { "zh-CN": "蔚蓝档案（国服）", en: "Blue Archive (CN)" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    dataSources: {
      all: [{ type: "script", script: "scripts/gen-ba-activity.mjs" }],
    },
  },
  {
    id: "ba-jp",
    updateMode: "activity",
    name: { "zh-CN": "蔚蓝档案（日服）", en: "Blue Archive (JP)" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    dataSources: {
      all: [{ type: "script", script: "scripts/gen-ba-activity.mjs" }],
    },
  },
  {
    id: "ba-global",
    updateMode: "activity",
    name: { "zh-CN": "蔚蓝档案（国际服）", en: "Blue Archive (Global)" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    dataSources: {
      all: [{ type: "script", script: "scripts/gen-ba-activity.mjs" }],
    },
  },
  {
    id: "e7-cn",
    updateMode: "activity",
    name: { "zh-CN": "第七史诗（国服）", en: "Epic Seven (CN)" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    dataSources: {
      all: [{ type: "script", script: "scripts/fetch-e7-activity.mjs" }],
    },
  },
  {
    id: "e7-global",
    updateMode: "activity",
    name: { "zh-CN": "第七史诗（国际服）", en: "Epic Seven (Global)" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    dataSources: {
      all: [{ type: "script", script: "scripts/fetch-e7-activity.mjs" }],
    },
  },
  {
    id: "ak",
    updateMode: "activity",
    name: { "zh-CN": "明日方舟", en: "Arknights" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    dataSources: {
      "zh-CN": [
        {
          type: "pageData",
          url: "https://ak.hypergryph.com/api/news?page=1",
          articleUrl: "https://ak.hypergryph.com/news/{cid}",
        },
        {
          type: "html",
          url: "https://prts.wiki/w/活动一览",
          userAgent: "none",
        },
      ],
    },
  },
  {
    id: "end",
    name: { "zh-CN": "明日方舟：终末地", en: "Arknights: Endfield" },
    locales: ["zh-CN", "en-US"],
    defaultLocale: "zh-CN",
    dataSources: {
      "zh-CN": [
        { type: "html", url: "https://endfield.hypergryph.com/news" },
        { type: "script", script: "scripts/fetch-end-activity.mjs" },
      ],
      "en-US": [{ type: "html", url: "https://endfield.gryphline.com/news" }],
    },
    updateMode: "activity",
    hasPools: true,
  },
  {
    id: "xtlr",
    updateMode: "activity",
    name: { "zh-CN": "星塔旅人", en: "Stella Sora" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    dataSources: {
      "zh-CN": [
        {
          type: "pageData",
          url: "https://stellasora.yostar.cn/api/resource/news?index=1",
          articleUrl: "'link'"
        },
      ],
    },
  },
  {
    id: "infinitynikki",
    name: { "zh-CN": "无限暖暖", en: "Infinity Nikki" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    dataSources: {
      "zh-CN": [
        {
          type: "pageData",
          url: "https://infinitynikki.nuanpaper.com/api/news?offset={offset}&limit={limit}",
          articleUrl: "https://infinitynikki.nuanpaper.com/news/{id}"
        },
      ],
    },
  },
  {
    id: "gf2",
    name: { "zh-CN": "少女前线2：追放", en: "Girls' Frontline 2: Exilium" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    updateMode: "version",
    dataSources: {
      "zh-CN": [{ type: "pageData",
        url: "https://gf2-web-preregister-api.sunborngame.com/website/news_list/1?page={page}&limit={limit}",
         articleUrl: "https://gf2-web-preregister-api.sunborngame.com/website/news/{Id}" }],
    },
  },
  {
    id: "pgr",
    name: { "zh-CN": "战双帕弥什", en: "Punishing: Gray Raven" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    updateMode: "version",
    dataSources: {
      // 库街区 person-center 是 SPA，HTML 里没有帖子数据（实测只有 5KB 空壳，
      // 正文是 JS 运行时才拉取的），数据实际在 api.kurobbs.com 的
      // /forum/getMinePost + /forum/getPostDetail 后面，必须走脚本。
      "zh-CN": [{ type: "script", script: "scripts/fetch-pgr-activity.mjs" }],
    },
  },
  {
    id: "czn",
    name: "卡厄斯梦境（国际服）",
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    updateMode: "activity",
    dataSources: {
      "zh-CN": [{ type: "script", script: "scripts/fetch-czn-activity.mjs" }],
    },
  },
  {
    id: "bd2",
    name: { "zh-CN": "棕色尘埃2", en: "Brown Dust 2" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    updateMode: "version",
    dataSources: {
      "zh-CN": [{ type: "html", url: "https://www.gamekee.com/zsca2/notice" }],
    },
  },
  {
    id: "nikke",
    name: { "zh-CN": "NIKKE（国际服）", en: "Goddess of Victory: Nikke" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    updateMode: "version",
    dataSources: {
      "zh-CN": [{ type: "html", url: "https://www.gamekee.com/nikke/huodong/19" }],
    },
  },
  {
    id: "hyrz",
    name: { "zh-CN": "火影忍者", en: "Naruto Mobile" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    updateMode: "activity",
    dataSources: {
      "zh-CN": [{ type: "html", url: "https://hyrz.qq.com/web202003/newsList.html?tab=1" }],
    },
  },
  {
    id: "ap",
    name: { "zh-CN": "蓝色星原：旅谣", en: "Azur Promilia" },
    locales: ["zh-CN"],
    defaultLocale: "zh-CN",
    dataSources: {
      all: [{ type: "script", script: "scripts/fetch-ap-activity.mjs" }],
    },
  },
  {
    id: "sp",
    name: { "zh-CN": "白银之城", en: "Silver Palace" },
    locales: ["zh-CN", "en-US"],
    defaultLocale: "zh-CN",
    dataSources: {
      all: [{ type: "script", script: "scripts/fetch-sp-activity.mjs" }],
    },
  },
];
