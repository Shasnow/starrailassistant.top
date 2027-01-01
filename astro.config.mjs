// @ts-check
import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import starlightDocSearch from "@astrojs/starlight-docsearch";
import vue from "@astrojs/vue";

const SITE = "https://starrailassistant.top";

/** 构建/开发开始前，从 public/api/v1/anno.json 重新生成公告页。 */
function updatesGenerator() {
  return {
    name: "gen-updates",
    hooks: {
      "astro:config:setup": () => {
        execFileSync(process.execPath, ["scripts/gen-updates.mjs"], {
          cwd: fileURLToPath(new URL(".", import.meta.url)),
        });
      },
    },
  };
}

/** 构建时把 docs 源 Markdown 镜像到 dist，供 AI / 爬虫直接读取。 */
function markdownMirror() {
  const docsDir = fileURLToPath(new URL("./src/content/docs", import.meta.url));

  return {
    name: "markdown-mirror",
    hooks: {
      "astro:build:done": async (
        /** @type {{ dir: URL; logger: { info: (message: string) => void } }} */
        { dir, logger }
      ) => {
        const outDir = fileURLToPath(dir);
        let count = 0;

        /** @param {string} current */
        async function copyDir(current) {
          for (const item of await readdir(current, { withFileTypes: true })) {
            const full = join(current, item.name);
            if (item.isDirectory()) {
              await copyDir(full);
              continue;
            }
            const ext = extname(item.name).toLowerCase();
            if (ext !== ".md" && ext !== ".mdx") continue;

            const source = await readFile(full, "utf8");
            const rel = relative(docsDir, full).split("\\").join("/");
            const target = join(outDir, rel.replace(/\.mdx?$/i, ".md"));
            await mkdir(dirname(target), { recursive: true });
            await writeFile(target, source, "utf8");
            count += 1;
          }
        }

        await copyDir(docsDir);
        logger.info(`已镜像 ${count} 篇 Markdown 文档`);
      },
    },
  };
}

// https://astro.build/config
export default defineConfig({
  site: SITE,
  redirects: {
    "/sra-strategy-site": "/strategy",
  },
  vite: {
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    server: {
      // 本地开发时将 /api 代理到 SRA 后端
      proxy: {
        "/api": {
          target: "http://localhost:5035",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
      },
    },
  },
  integrations: [
    updatesGenerator(),
    markdownMirror(),
    vue(),
    starlight({
      title: "StarRailAssistant",
      description:
        "崩坏：星穹铁道助手 | 一个基于图像识别的崩铁自动化程序，帮您完成从启动到退出的崩铁日常。",
      logo: { src: "./src/assets/SRAico.png" },
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/Shasnow/StarRailAssistant",
        },
        {
          icon: "open-book",
          label: "攻略站",
          href: "/strategy",
        }
      ],
      editLink: { baseUrl: "https://github.com/Shasnow/starrailassistant.top" },
      sidebar: [
        {
          label: "文档",
          translations: { en: "Docs" },
          items: [
            {
              label: "从这里开始",
              translations: { en: "Start Here" },
              items: [{ autogenerate: { directory: "getting-started" } }],
            },
            {
              label: "SRA-cli 命令行工具",
              translations: { en: "SRA-cli" },
              items: [{ autogenerate: { directory: "cli" } }],
            },
            {
              label: "SRA-server",
              items: [{ autogenerate: { directory: "server" } }],
            },
            {
              label: "指南",
              translations: { en: "Guides" },
              items: [{ autogenerate: { directory: "guides" } }],
            },
            {
              label: "教程",
              translations: { en: "Tutorials" },
              items: [{ autogenerate: { directory: "tutorials" } }],
            },
            { label: "赞助", translations: { en: "Sponsor" }, slug: "sponsor" },
            { label: "加入我们", translations: { en: "Join Us" }, slug: "join-us" },
          ],
        },
        {
          label: "参考",
          translations: { en: "Reference" },
          items: [
            {
              label: "SRAServer API",
              slug: "reference/api-reference",
            },
            {
              label: "SRA 公开接口",
              translations: { en: "SRA Public API" },
              slug: "reference/public-api",
            },
            {
              label: "SRACore",
              items: [{ autogenerate: { directory: "reference/sracore" } }],
            },
            {
              label: "扩展",
              translations: { en: "Extensions" },
              items: [{ autogenerate: { directory: "reference/extension" } }],
            }
          ],
        },
        {
          label: "公告",
          translations: { en: "Announcements" },
          items: [{ autogenerate: { directory: "ann" } }],
        },
      ],
      components: {
        Sidebar: "./src/components/starlight/Sidebar.astro",
        Head: "./src/components/starlight/Head.astro",
      },
      locales: {
        root: {
          label: "简体中文",
          lang: "zh-CN",
        },
        en: {
          label: "English",
        },
      },
      plugins: [
        starlightDocSearch({
          appId: "S8GXZVU0M4",
          apiKey: "29f87aa85e555e6bcd3df6e748615101",
          indexName: "starrailassistant",
        }),
      ],
      customCss: ["./src/styles/main.css", "./src/styles/download.css"],
      favicon: "favicon.ico",
      lastUpdated: true,
    }),
  ],
});
