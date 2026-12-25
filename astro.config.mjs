// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightBlog from 'starlight-blog';
import starlightImageZoom from 'starlight-image-zoom';

// https://astro.build/config
export default defineConfig({
	site: 'https://ser3ndipityz.github.io',
	integrations: [
		starlight({
			title: 'Ser3ndipityz',
			description: 'Game Server Dev Engineer — 记录真实工程实践、思考与值得留下的笔记',
			defaultLocale: 'root',
			locales: {
				root: {
					label: '简体中文',
					lang: 'zh-CN',
				},
			},
			social: [
				{ icon: 'github', label: 'GitHub', href: 'https://github.com/Ser3ndipityz' },
			],
			plugins: [
				starlightBlog({
					title: '博客',
					postCount: 10,
					recentPostCount: 10,
					authors: {
						ser3ndipityz: {
							name: 'Ser3ndipityz',
							title: 'Game Server Dev Engineer',
							url: 'https://github.com/Ser3ndipityz',
						},
					},
				}),
				starlightImageZoom(),
			],
			sidebar: [
				{ label: '关于我', slug: 'about' },
				{
					label: '精选资料',
					items: [{ autogenerate: { directory: 'resources' } }],
				},
			],
		}),
	],
});
