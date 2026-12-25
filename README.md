# Ser3ndipityz's Blog

> Nothing for nothing!

个人技术博客源码仓库，在线访问：**<https://ser3ndipityz.github.io/>**

基于 [Astro](https://astro.build/) + [Starlight](https://starlight.astro.build/) + [`starlight-blog`](https://starlight-blog-docs.vercel.app/) + [`starlight-image-zoom`](https://starlight-image-zoom.vercel.app/) 构建，通过 GitHub Actions 自动部署至 GitHub Pages。

## 目录结构

```text
.
├── .github/workflows/deploy.yml   # GitHub Pages 自动构建部署
├── src/
│   ├── assets/                    # 本地图片资源（构建自动优化，支持点击放大）
│   ├── content/
│   │   ├── docs/
│   │   │   ├── index.mdx          # 站点首页
│   │   │   ├── about.md           # 关于页
│   │   │   ├── blog/              # 博客文章（YYYY-MM-DD-slug.md）
│   │   │   └── resources/         # 精选资料区
│   │   └── i18n/
│   │       └── zh-CN.json         # starlight-blog 简体中文翻译
│   └── content.config.ts          # 内容与 i18n Schema 配置
├── astro.config.mjs               # 站点与插件配置
└── package.json
```

## 写作约定

在 `src/content/docs/blog/` 下新建 `YYYY-MM-DD-slug.md`，frontmatter 示例：

```yaml
---
title: 文章标题
date: 2026-12-25
authors: ser3ndipityz
featured: false # 设为 true 会出现在左侧「推荐文章」
tags:
  - C++
  - 性能优化
excerpt: 一两句话概括文章核心内容，展示在博客列表页。
---
```

- **标签建议**：优先复用现有高复用标签（`C++`、`Lua`、`游戏服务端`、`性能优化`、`踩坑记录`、`逆水寒手游`），避免一次性过细标签。
- **图片引用**：放到 `src/assets/`，在正文里用相对路径引用（例如 `![说明](../../../assets/example.png)`）。

## 本地开发与部署

> 环境要求：Node.js `>=22.23.4`

| 命令 | 说明 |
| :--- | :--- |
| `npm install` | 安装依赖 |
| `npm run dev` | 启动本地预览（默认 `http://localhost:4321`） |
| `npm run build` | 构建静态产物至 `dist/`（含 Pagefind 全文搜索索引与 RSS） |
| `npm run preview` | 本地预览构建后的生产产物 |

推送至 `main` 分支后，GitHub Actions 会自动执行构建并发布到 `https://ser3ndipityz.github.io/`。
