import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import en from './src/i18n/locales/en.json' with { type: 'json' };
import ru from './src/i18n/locales/ru.json' with { type: 'json' };

const root = fileURLToPath(new URL('.', import.meta.url));

/** Ensures a leading and trailing slash so URL joining is unambiguous. */
function normalizeBase(value) {
  if (!value) return '/';
  const base = value.trim();
  if (base === './') return './';
  if (/^[a-z]+:\/\//i.test(base)) return base.endsWith('/') ? base : `${base}/`;
  const withLeading = base.startsWith('/') ? base : `/${base}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

/**
 * GitHub Pages project sites live at https://USER.github.io/REPOSITORY/, so
 * the build has to be prefixed with the repository name. Actions expose that
 * name in GITHUB_REPOSITORY; user/organisation sites (*.github.io) stay at
 * the root. VITE_BASE overrides everything.
 */
function resolveBase() {
  if (process.env.VITE_BASE) return normalizeBase(process.env.VITE_BASE);
  const repo = (process.env.GITHUB_REPOSITORY ?? '').split('/')[1];
  if (!repo || repo.endsWith('.github.io')) return '/';
  return normalizeBase(repo);
}

const base = resolveBase();

/* ------------------------------------------------------------------ SEO */
/**
 * Production origin derived from the GitHub repository (same source as the
 * base path above). SITE_ORIGIN can override it for a custom domain.
 * The build emits static copies with language-specific <head> metadata at
 * /en/ and /ru/ (plus the root copy, which is the x-default English
 * version). Visible body text in those copies is translated from the same
 * dictionaries the UI uses, so no second translation source exists.
 */
const repoParts = (process.env.GITHUB_REPOSITORY ?? '').split('/');
const repoOwner = repoParts[0] || '';
const repoName = repoParts[1] || '';
const origin =
  process.env.SITE_ORIGIN ??
  (repoOwner && repoName ? `https://${repoOwner.toLowerCase()}.github.io` : 'https://ecomsys.github.io');
const siteRoot =
  process.env.SITE_ORIGIN
    ? `${origin}${base.endsWith('/') ? base : `${base}/`}`
    : repoName
      ? `${origin}/${repoName}/`
      : 'https://ecomsys.github.io/cosmic-snake/';
const pageUrl = (locale) => (locale ? `${siteRoot}${locale}/` : siteRoot);
// Root page carries its own canonical (siteRoot); /en/ and /ru/ carry theirs.
const DICTS = { en, ru };

function escAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}
function escText(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

function seoBlock(locale, urlOverride) {
  const dict = DICTS[locale];
  const title = dict.seoTitle;
  const description = dict.seoDescription;
  const url = urlOverride ?? pageUrl(locale);
  const image = `${siteRoot}assets/images/${locale === 'ru' ? 'og-image-ru.png' : 'og-image.png'}`;
  const localeTag = locale === 'ru' ? 'ru_RU' : 'en_US';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${pageUrl('en')}#website`,
        url: pageUrl('en'),
        name: 'Cosmic Snake',
        inLanguage: ['en', 'ru'],
      },
      {
        '@type': 'VideoGame',
        '@id': `${pageUrl('en')}#app`,
        url: pageUrl('en'),
        name: 'Cosmic Snake',
        applicationCategory: 'GameApplication',
        operatingSystem: 'Any',
        inLanguage: locale,
        description,
        browserRequirements: 'Requires JavaScript',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      },
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: title,
        description,
        inLanguage: locale,
        isPartOf: { '@id': `${pageUrl('en')}#website` },
        about: { '@id': `${pageUrl('en')}#app` },
      },
    ],
  };
  return [
    `<link rel="canonical" href="${url}" />`,
    `<link rel="alternate" hreflang="en" href="${pageUrl('en')}" />`,
    `<link rel="alternate" hreflang="ru" href="${pageUrl('ru')}" />`,
    `<link rel="alternate" hreflang="x-default" href="${pageUrl('')}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Cosmic Snake" />`,
    `<meta property="og:title" content="${escAttr(title)}" />`,
    `<meta property="og:description" content="${escAttr(description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:locale" content="${localeTag}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escAttr(title)}" />`,
    `<meta name="twitter:description" content="${escAttr(description)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`,
  ].join('\n    ');
}

/** Strips an existing base prefix, then adds it exactly once. */
function anchorAssetPaths(html, assetBase) {
  if (!assetBase || assetBase === './' || assetBase === '/') return html;
  const prefix = assetBase.endsWith('/') ? assetBase : `${assetBase}/`;
  return html.replace(
    /\b(src|href)="(\/(?!\/)[^"]*)"/g,
    (match, attr, value) => {
      if (value.startsWith('/https:') || value.startsWith('//')) return match;
      let path = value;
      if (path.startsWith(prefix)) path = path.slice(prefix.length - 1);
      return `${attr}="${prefix}${path.replace(/^\//, '')}"`;
    },
  );
}

function translateByDict(html, dict) {
  const resolve = (obj, key) => key.split('.').reduce((value, segment) => (
    value && typeof value === 'object' ? value[segment] : undefined
  ), obj);
  let out = html;
  // Inject text content for leaf elements: <tag ... data-i18n="key" ...>old</tag>
  out = out.replace(/(<[^>]*\bdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/[^>]+>)/g, (m, open, key, _inner, close) => {
    const value = resolve(dict, key) ?? resolve(en, key);
    if (typeof value !== 'string') return m;
    return `${open}${escText(value)}${close}`;
  });
  // aria-label / title attributes from data-i18n-aria / data-i18n-title
  out = out.replace(/(<[^>]*\bdata-i18n-aria="([^"]+)"[^>]*>)/g, (m, tag, key) => {
    const value = resolve(dict, key) ?? resolve(en, key);
    if (typeof value !== 'string') return m;
    if (/\baria-label="[^"]*"/.test(tag)) return tag.replace(/\baria-label="[^"]*"/, `aria-label="${escAttr(value)}"`);
    return tag.replace(/>$/, ` aria-label="${escAttr(value)}">`);
  });
  out = out.replace(/(<[^>]*\bdata-i18n-title="([^"]+)"[^>]*>)/g, (m, tag, key) => {
    const value = resolve(dict, key) ?? resolve(en, key);
    if (typeof value !== 'string') return m;
    if (/\btitle="[^"]*"/.test(tag)) return tag.replace(/\btitle="[^"]*"/, `title="${escAttr(value)}"`);
    return tag.replace(/>$/, ` title="${escAttr(value)}">`);
  });
  return out;
}

function applySeo(html, locale, { root: isRoot = false } = {}) {
  const dict = DICTS[locale];
  let out = html;
  out = out.replace(/<html lang="[^"]*"/, `<html lang="${locale}"`);
  // Title + description (template fallbacks replaced per locale)
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escText(dict.seoTitle)}</title>`);
  if (/<meta\s+name="description"/i.test(out)) {
    out = out.replace(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${escAttr(dict.seoDescription)}" />`);
  } else {
    out = out.replace(/<\/title>/i, `</title>\n    <meta name="description" content="${escAttr(dict.seoDescription)}" />`);
  }
  // SEO block between markers (or inserted before </head>)
  if (/<!-- SEO:start -->[\s\S]*?<!-- SEO:end -->/.test(out)) {
    out = out.replace(/<!-- SEO:start -->[\s\S]*?<!-- SEO:end -->/, `<!-- SEO:start -->\n    ${seoBlock(locale, isRoot ? pageUrl('') : undefined)}\n    <!-- SEO:end -->`);
  } else {
    out = out.replace(/<\/head>/i, `    ${seoBlock(locale, isRoot ? pageUrl('') : undefined)}\n  </head>`);
  }
  // Portal links per language
  const portal = `https://ecomsys.github.io/cosmic-games/${locale}/`;
  out = out.replaceAll('https://ecomsys.github.io/cosmic-games/en/', portal);
  out = out.replaceAll('https://ecomsys.github.io/cosmic-games/ru/', portal);
  out = out.replaceAll('https://ecomsys.github.io/cosmic-games/"', `${portal}"`);
  // Visible text from the same dictionaries the UI uses
  out = translateByDict(out, dict);
  // Localized copies live one level down (/en/, /ru/), so relative ./assets
  // paths would resolve inside the locale folder. Rewrite every local
  // src/href to the absolute base-prefixed form there; the root copy keeps
  // Vite's own paths (relative ./ locally, /<repo>/ on GitHub Pages).
  if (!isRoot) {
    out = out.replace(/\b(src|href)="\.\/([^"]*)"/g, (m, attr, rest) => `${attr}="${base}${rest}"`);
    out = anchorAssetPaths(out, base);
  }
  return out;
}

/**
 * Localizes the built index.html (root copy = x-default English) and writes
 * dist/en/index.html + dist/ru/index.html with localized heads and translated
 * visible text. Runs in closeBundle after Vite writes dist/index.html and
 * before the service worker precache plugin (listed first) enumerates dist,
 * so all three copies land in the precache automatically.
 */
function cosmicLocalizedPages() {
  return {
    name: 'cosmic-localized-pages',
    apply: 'build',
    closeBundle() {
      const outDir = join(root, 'dist');
      let html;
      try {
        html = readFileSync(join(outDir, 'index.html'), 'utf8');
      } catch {
        return;
      }
      writeFileSync(join(outDir, 'index.html'), applySeo(html, 'en', { root: true }));
      for (const locale of ['en', 'ru']) {
        const dir = join(outDir, locale);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'index.html'), applySeo(html, locale));
      }
      // robots.txt + sitemap.xml with real public URLs
      const sitemapUrl = (loc) => `<url><loc>${pageUrl(loc)}</loc><xhtml:link rel="alternate" hreflang="en" href="${pageUrl('en')}"/><xhtml:link rel="alternate" hreflang="ru" href="${pageUrl('ru')}"/><xhtml:link rel="alternate" hreflang="x-default" href="${pageUrl('')}"/></url>`;
      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n  ${sitemapUrl('')}\n  ${sitemapUrl('en')}\n  ${sitemapUrl('ru')}\n</urlset>\n`;
      writeFileSync(join(outDir, 'sitemap.xml'), sitemap);
      writeFileSync(join(outDir, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${siteRoot}sitemap.xml\n`);
    },
  };
}

export default defineConfig({
  base,
  plugins: [
    cosmicLocalizedPages(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      // Manifest icons are picked up by the precache glob below, so do not add
      // them a second time with a different revision.
      includeManifestIcons: false,
      manifest: {
        name: 'Snake',
        short_name: 'Snake',
        description: 'Cosmic Snake is a neon space arcade game with Classic and Arcade modes.',
        theme_color: '#05060f',
        background_color: '#04060e',
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone'],
        orientation: 'landscape',
        start_url: './',
        scope: './',
        lang: 'en',
        categories: ['games', 'entertainment'],
        icons: [
          {
            src: 'assets/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'assets/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'assets/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,json,woff2,xml,txt}'],
        // Only Vite's content-hashed bundles are safe to cache without a
        // revision. Public files under assets/ must keep their revision hash.
        dontCacheBustURLsMatching: /-[A-Za-z0-9_-]{8}\.(?:js|css)$/,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        // No skipWaiting on install: with registerType 'prompt' the user
        // confirms the update (see src/main.js onNeedRefresh).
        skipWaiting: false,
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  build: {
    target: 'es2020',
    sourcemap: false,
    outDir: 'dist',
    assetsDir: 'assets',
    emptyOutDir: true,
  },
  server: {
    host: true,
  },
});
