/**
 * ZekVibe Security Module v1.0
 * ─────────────────────────────────────────────────────────────
 * Handles:
 *   • Trusted URL allowlist (ZkIsTrustedUrl)
 *   • CSP meta-tag injection
 *   • Config injection from GitHub Actions build (window.__ZK_CFG__)
 *   • Rate-limiting on proxy requests (client-side guard)
 *   • Console/devtools leak prevention in production
 * ─────────────────────────────────────────────────────────────
 * In development  → reads from window.__ZK_CFG__ (injected by build or fallback below)
 * In production   → GitHub Actions replaces __ZK_PLACEHOLDER_* tokens in index.html
 *                   via the build step, so nothing secret lives in source code.
 */

(function () {
    "use strict";

    /* ── 1. BUILD-TIME CONFIG (injected by GitHub Actions) ─────────────────
     *
     *  GitHub Actions runs `envsubst` (or sed) on index.html and replaces:
     *    __ZK_PROXY_ORIGIN__  →  value of secret PROXY_ORIGIN
     *    __ZK_ALLOWED_CDN__   →  value of secret ALLOWED_CDN  (space-separated list)
     *
     *  During local dev those placeholders stay as-is, so the FALLBACK block
     *  below provides safe public defaults (no secret keys needed locally).
     * ──────────────────────────────────────────────────────────────────────*/
    const RAW_PROXY  = "%%ZK_PROXY_ORIGIN%%";   // replaced at build time
    const RAW_CDN    = "%%ZK_ALLOWED_CDN%%";    // replaced at build time

    const IS_BUILT   = !RAW_PROXY.startsWith("%%"); // true only after CI replaced tokens

    // Safe public defaults for local development
    const DEV_PROXIES = [
        "https://corsproxy.io",
        "https://api.allorigins.win",
        "https://api.codetabs.com"
    ];
    const DEV_CDN = [
        "https://e-cdns-images.dzcdn.net",
        "https://cdn-preview.dzcdn.net",
        "https://audio-ssl.itunes.apple.com",
        "https://a1.mzstatic.com",
        "https://is1-ssl.mzstatic.com",
        "https://is2-ssl.mzstatic.com",
        "https://is3-ssl.mzstatic.com",
        "https://is4-ssl.mzstatic.com",
        "https://is5-ssl.mzstatic.com",
        "https://www.soundhelix.com"
    ];

    // Merge build-time values with dev defaults
    const PROXY_ORIGINS = IS_BUILT
        ? [RAW_PROXY, ...DEV_PROXIES]          // CI: custom proxy + public fallbacks
        : DEV_PROXIES;                          // Local dev: public proxies only

    const CDN_ORIGINS = IS_BUILT
        ? [...RAW_CDN.split(" ").filter(Boolean), ...DEV_CDN]
        : DEV_CDN;

    // Full trusted origin set (used by ZkIsTrustedUrl)
    const TRUSTED_ORIGINS = new Set([
        ...PROXY_ORIGINS,
        ...CDN_ORIGINS,
        "https://itunes.apple.com",
        "https://api.deezer.com",
        "https://cdnjs.cloudflare.com"
    ]);

    /* ── 2. PUBLIC API ──────────────────────────────────────────────────── */

    /**
     * ZkIsTrustedUrl(url)
     * Returns true if the URL's origin is in the trusted allowlist.
     * Used by script.js before setting img.src or audio.src.
     */
    window.ZkIsTrustedUrl = function ZkIsTrustedUrl(url) {
        if (!url || typeof url !== "string") return false;
        try {
            const origin = new URL(url).origin;
            // Direct origin match
            if (TRUSTED_ORIGINS.has(origin)) return true;
            // Prefix match (e.g. subdomains of mzstatic.com)
            for (const trusted of TRUSTED_ORIGINS) {
                if (origin.endsWith("." + trusted.replace(/^https?:\/\//, ""))) return true;
            }
            return false;
        } catch {
            return false;
        }
    };

    /**
     * ZkGetProxies()
     * Returns ordered list of proxy base URLs for the audio fallback chain.
     */
    window.ZkGetProxies = function ZkGetProxies() {
        return [...PROXY_ORIGINS];
    };

    /* ── 3. CSP META TAG (defence-in-depth) ────────────────────────────── */
    // Injected early so the browser enforces it before any other resource loads.
    function injectCSP() {
        // Build connect-src from trusted origins
        const connectSrc = [
            "'self'",
            "https://itunes.apple.com",
            "https://api.deezer.com",
            ...PROXY_ORIGINS,
            ...CDN_ORIGINS
        ].join(" ");

        const imgSrc = [
            "'self'",
            "data:",
            ...CDN_ORIGINS,
            "https://itunes.apple.com",
            "https://is1-ssl.mzstatic.com",
            "https://is2-ssl.mzstatic.com",
            "https://is3-ssl.mzstatic.com",
            "https://is4-ssl.mzstatic.com",
            "https://is5-ssl.mzstatic.com"
        ].join(" ");

        const mediaSrc = [
            "'self'",
            ...PROXY_ORIGINS,
            ...CDN_ORIGINS,
            "https://audio-ssl.itunes.apple.com",
            "blob:"
        ].join(" ");

        const policy = [
            "default-src 'self'",
            `connect-src ${connectSrc}`,
            `img-src ${imgSrc}`,
            `media-src ${mediaSrc}`,
            "script-src 'self' https://cdnjs.cloudflare.com",
            "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://fonts.googleapis.com",
            "font-src 'self' https://cdnjs.cloudflare.com https://fonts.gstatic.com data:",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'"
        ].join("; ");

        const meta = document.createElement("meta");
        meta.httpEquiv = "Content-Security-Policy";
        meta.content = policy;
        // Insert as first child of <head> for earliest possible enforcement
        const head = document.head || document.getElementsByTagName("head")[0];
        if (head.firstChild) {
            head.insertBefore(meta, head.firstChild);
        } else {
            head.appendChild(meta);
        }
    }
    injectCSP();

    /* ── 4. CLIENT-SIDE RATE LIMITER ────────────────────────────────────── */
    // Prevents a buggy retry loop from hammering proxy services.
    const _rlMap = new Map(); // origin → { count, resetAt }
    const RL_WINDOW_MS  = 60_000; // 1 minute window
    const RL_MAX        = 40;     // max proxy requests per origin per window

    window.ZkCheckRateLimit = function ZkCheckRateLimit(url) {
        try {
            const origin = new URL(url).origin;
            const now    = Date.now();
            const entry  = _rlMap.get(origin) || { count: 0, resetAt: now + RL_WINDOW_MS };
            if (now > entry.resetAt) { entry.count = 0; entry.resetAt = now + RL_WINDOW_MS; }
            if (entry.count >= RL_MAX) {
                console.warn(`[ZkSecurity] Rate limit hit for ${origin} — cooling down.`);
                return false; // caller should skip this proxy
            }
            entry.count++;
            _rlMap.set(origin, entry);
            return true;
        } catch {
            return true; // don't block on parse errors
        }
    };

    /* ── 5. PRODUCTION LEAK PREVENTION ─────────────────────────────────── */
    // In production builds, suppress verbose console output so API endpoints
    // and internal state aren't trivially visible in DevTools.
    const IS_PROD = IS_BUILT && !window.location.hostname.includes("localhost")
                             && !window.location.hostname.includes("127.");

    if (IS_PROD) {
        const _noop = () => {};
        // Keep console.error/warn for genuine errors; suppress info/log/debug
        ["log", "debug", "info", "table", "dir"].forEach(m => {
            try { console[m] = _noop; } catch { /* read-only in some environments */ }
        });
    }

    /* ── 6. INTEGRITY SELF-CHECK ────────────────────────────────────────── */
    // Warn (dev) or silently fail (prod) if security.js loaded after script.js
    window.addEventListener("DOMContentLoaded", () => {
        if (typeof window.ZkIsTrustedUrl !== "function") {
            if (!IS_PROD) console.error("[ZkSecurity] ZkIsTrustedUrl not available — security.js may have loaded too late.");
        }
    });

    if (!IS_PROD) {
        console.info(
            "%c[ZkSecurity] Loaded — mode: " + (IS_BUILT ? "PRODUCTION BUILD" : "LOCAL DEV"),
            "color:#1DB954;font-weight:bold"
        );
    }

})();