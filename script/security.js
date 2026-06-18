(function () {
    "use strict";

    const RAW_PROXY = "%%ZK_PROXY_ORIGIN%%";
    const RAW_CDN   = "%%ZK_ALLOWED_CDN%%";
    const IS_BUILT  = !RAW_PROXY.startsWith("%%");

    const DEV_PROXIES = [
        "https://corsproxy.io",
        "https://api.allorigins.win",
        "https://api.codetabs.com"
    ];

    // All known Deezer + Apple/iTunes image and audio CDN origins
    const DEV_CDN = [
        "https://e-cdns-images.dzcdn.net",   // Deezer images (e-cdns)
        "https://cdn-images.dzcdn.net",       // Deezer images (cdn-images)
        "https://cdn-preview.dzcdn.net",      // Deezer audio previews
        "https://audio-ssl.itunes.apple.com", // iTunes audio
        "https://a1.mzstatic.com",
        "https://a2.mzstatic.com",
        "https://a3.mzstatic.com",
        "https://a4.mzstatic.com",
        "https://a5.mzstatic.com",
        "https://is1-ssl.mzstatic.com",
        "https://is2-ssl.mzstatic.com",
        "https://is3-ssl.mzstatic.com",
        "https://is4-ssl.mzstatic.com",
        "https://is5-ssl.mzstatic.com",
        "https://is6-ssl.mzstatic.com",
        "https://www.soundhelix.com",
        "https://cdnjs.cloudflare.com",
        "https://fonts.googleapis.com",
        "https://fonts.gstatic.com"
    ];

    const PROXY_ORIGINS = IS_BUILT ? [RAW_PROXY, ...DEV_PROXIES] : DEV_PROXIES;
    const CDN_ORIGINS   = IS_BUILT ? [...RAW_CDN.split(" ").filter(Boolean), ...DEV_CDN] : DEV_CDN;

    // Wildcard host patterns — any subdomain of these is trusted
    const WILDCARD_HOSTS = [
        "mzstatic.com",
        "dzcdn.net",
        "itunes.apple.com",
        "apple.com"
    ];

    const TRUSTED_ORIGINS = new Set([
        ...PROXY_ORIGINS,
        ...CDN_ORIGINS,
        "https://itunes.apple.com",
        "https://api.deezer.com",
        "https://cdnjs.cloudflare.com"
    ]);

    /*PUBLIC API*/

    window.ZkIsTrustedUrl = function ZkIsTrustedUrl(url) {
        if (!url || typeof url !== "string") return false;
        try {
            const parsed = new URL(url);
            if (TRUSTED_ORIGINS.has(parsed.origin)) return true;
            return WILDCARD_HOSTS.some(h =>
                parsed.hostname === h || parsed.hostname.endsWith("." + h)
            );
        } catch { return false; }
    };

    window.ZkGetProxies = function ZkGetProxies() {
        return [...PROXY_ORIGINS];
    };

    /*CSP META TAG  */
    function injectCSP() {
        const allOrigins = [...new Set([...PROXY_ORIGINS, ...CDN_ORIGINS])].join(" ");

        const policy = [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com",
            "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://fonts.googleapis.com",
            // Wildcard subdomains cover ALL *.dzcdn.net and *.mzstatic.com variants
            "img-src 'self' data: https://*.dzcdn.net https://*.mzstatic.com https://itunes.apple.com " + allOrigins,
            "media-src 'self' blob: https://*.dzcdn.net https://*.mzstatic.com https://audio-ssl.itunes.apple.com https://www.soundhelix.com " + PROXY_ORIGINS.join(" "),
            "connect-src 'self' https://itunes.apple.com https://api.deezer.com " + allOrigins,
            "font-src 'self' https://cdnjs.cloudflare.com https://fonts.gstatic.com data:",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'"
        ].join("; ");

        const meta = document.createElement("meta");
        meta.httpEquiv = "Content-Security-Policy";
        meta.content = policy;
        const head = document.head || document.getElementsByTagName("head")[0];
        head.insertBefore(meta, head.firstChild);
    }
    injectCSP();

    /* RATE LIMITER */
    const _rlMap = new Map();
    window.ZkCheckRateLimit = function ZkCheckRateLimit(url) {
        try {
            const origin = new URL(url).origin;
            const now    = Date.now();
            const entry  = _rlMap.get(origin) || { count: 0, resetAt: now + 60000 };
            if (now > entry.resetAt) { entry.count = 0; entry.resetAt = now + 60000; }
            if (entry.count >= 40) { console.warn("[ZkSecurity] Rate limit:", origin); return false; }
            entry.count++;
            _rlMap.set(origin, entry);
            return true;
        } catch { return true; }
    };

    /*PRODUCTION CONSOLE SUPPRESSION */
    const IS_PROD = IS_BUILT
        && !window.location.hostname.includes("localhost")
        && !window.location.hostname.includes("127.");

    if (IS_PROD) {
        const noop = () => {};
        ["log", "debug", "info", "table", "dir"].forEach(m => {
            try { console[m] = noop; } catch {}
        });
    } else {
        console.info("%c[ZkSecurity] v1.2 — " + (IS_BUILT ? "PRODUCTION" : "LOCAL DEV"), "color:#1DB954;font-weight:bold");
    }

})();