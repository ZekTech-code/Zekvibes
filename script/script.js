"use strict";
const $ = id => document.getElementById(id);
const fmt = s => (!s || isNaN(s)) ? "0:00" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// THEME
let savedTheme = localStorage.getItem("theme");
let dark = savedTheme
    ? savedTheme === "dark"
    : window.matchMedia("(prefers-color-scheme: dark)").matches;
document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
window.addEventListener("DOMContentLoaded", () => {
    const btn = $("theme-btn");
    btn.innerHTML = dark
        ? '<i class="fas fa-moon"></i>'
        : '<i class="fas fa-sun"></i>';
    btn.addEventListener("click", () => {
        dark = !dark;
        document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
        btn.innerHTML = dark
            ? '<i class="fas fa-moon"></i>'
            : '<i class="fas fa-sun"></i>';

        localStorage.setItem("theme", dark ? "dark" : "light");
    });

    //SIDEBAR TOGGLE
    const sidebar    = $("sidebar");
    const appEl      = $("app");
    const toggleBtn  = $("sidebar-toggle");
    const savedCollapsed = localStorage.getItem("sidebarCollapsed") === "true";

    function applySidebar(collapsed) {
        sidebar.classList.toggle("collapsed", collapsed);
        appEl.classList.toggle("sidebar-collapsed", collapsed);
        toggleBtn.setAttribute("title", collapsed ? "Open sidebar" : "Collapse sidebar");
        toggleBtn.setAttribute("aria-label", collapsed ? "Open sidebar" : "Collapse sidebar");
        localStorage.setItem("sidebarCollapsed", collapsed);
    }
    applySidebar(savedCollapsed);

    toggleBtn.addEventListener("click", () => {
        const isNowCollapsed = !sidebar.classList.contains("collapsed");
        applySidebar(isNowCollapsed);
    });

    // MUSIC DISC CONTROLLER
    const musicDisc = $("music-disc");
    if (musicDisc) {
        musicDisc.addEventListener("click", togglePlay);
    }
});


async function itunesSearch(params) {
    const url = `https://itunes.apple.com/search?${new URLSearchParams(params)}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw new Error("iTunes search failed");
    return (await r.json()).results || [];
}

async function itunesLookup(id, entity = "") {
    const url = `https://itunes.apple.com/lookup?id=${id}${entity ? "&entity=" + entity : ""}&limit=50`;
    const r = await fetch(url, { signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw new Error("iTunes lookup failed");
    return (await r.json()).results || [];
}
async function itunesRSS(feed, genreId = 0) {
    const genre = genreId ? `/genre=${genreId}` : "";
    const url = `https://itunes.apple.com/us/rss/${feed}/limit=50${genre}/explicit=true/json`;
    const r = await fetch(url, { signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw new Error("iTunes RSS failed");
    const j = await r.json();
    return j.feed?.entry || [];
}


function rssEntryToTrack(e) {
    const id = e.id?.attributes?.["im:id"] || "";
    const img = (e["im:image"]?.[2]?.label || "").replace("170x170", "400x400");
    return {
        id, title: e["im:name"]?.label || "–",
        cover_medium: img, cover_small: img,
        artist: { name: e["im:artist"]?.label || "–", id: e["im:artist"]?.attributes?.href?.split("/id")[1] || "" }
    };
}


function itunesResultToTrack(r) {
    const img = (r.artworkUrl100 || r.artworkUrl60 || "").replace("100x100", "400x400");
    const imgSm = r.artworkUrl60 || r.artworkUrl100 || "";
    return {
        id: String(r.trackId || r.collectionId || ""),
        title: r.trackName || r.collectionName || "–",
        duration: Math.round((r.trackTimeMillis || 0) / 1000),
        preview: r.previewUrl || null,
        artist: { name: r.artistName || "–", id: String(r.artistId || "") },
        album: { title: r.collectionName || "–", cover_small: imgSm, cover_medium: img }
    };
}
function itunesResultToAlbum(r) {
    const img = (r.artworkUrl100 || "").replace("100x100", "400x400");
    return {
        id: String(r.collectionId || ""),
        title: r.collectionName || "–",
        cover_medium: img, cover_small: img,
        release_date: r.releaseDate || "",
        artist: { name: r.artistName || "–", id: String(r.artistId || "") }
    };
}
function itunesResultToArtist(r) {
    return {
        id: String(r.artistId || ""),
        name: r.artistName || "–",
        picture_medium: "", picture_xl: "",
        nb_fan: 0
    };
}


function deezerFetch(path) {
    return new Promise((resolve, reject) => {
        const cbName = "__dz" + (Math.random() * 1e9 | 0);
        const script = document.createElement("script");
        let done = false;

        const timer = setTimeout(() => {
            if (done) return;
            done = true;
            cleanup();
            reject(new Error("Deezer timeout"));
        }, 10000);

        function cleanup() {
            delete window[cbName];
            if (script.parentNode) script.parentNode.removeChild(script);
            clearTimeout(timer);
        }

        window[cbName] = data => {
            if (done) return;
            done = true;
            cleanup();
            if (data?.error) {
                reject(new Error("Deezer: " + (data.error.message || JSON.stringify(data.error))));
            } else {
                resolve(data);
            }
        };
        const sep = path.includes("?") ? "&" : "?";
        script.src = `https://api.deezer.com${path}${sep}output=jsonp&callback=${cbName}`;
        script.onerror = () => {
            if (done) return;
            done = true;
            cleanup();
            reject(new Error("Deezer script failed to load"));
        };
        document.head.appendChild(script);
    });
}
async function deezerSearch(q, limit = 30) {
    const j = await deezerFetch(`/search?q=${encodeURIComponent(q)}&limit=${limit}`);
    return (j.data || []).filter(r => r.preview);
}
async function deezerChart(limit = 50) {
    const j = await deezerFetch(`/chart/0/tracks?limit=${limit}`);
    return (j.data || []).filter(r => r.preview);
}
async function deezerArtistTopTracks(artistId, limit = 20) {
    const j = await deezerFetch(`/artist/${artistId}/top?limit=${limit}`);
    return (j.data || []).filter(r => r.preview);
}
async function deezerAlbumTracks(albumId) {
    const [info, tracks] = await Promise.all([
        deezerFetch(`/album/${albumId}`),
        deezerFetch(`/album/${albumId}/tracks?limit=50`)
    ]);
    return { info, tracks: (tracks.data || []) };
}
async function deezerArtistInfo(artistId) {
    return deezerFetch(`/artist/${artistId}`);
}

function deezerResultToTrack(r) {
    const cover = r.album?.cover_medium || r.album?.cover || "";
    const coverSm = r.album?.cover_small || cover;
    return {
        id: "dz_" + r.id,
        title: r.title || "–",
        duration: r.duration || 0,
        preview: r.preview || null,
        artist: { name: r.artist?.name || "–", id: String(r.artist?.id || ""), _dz: true },
        album: { title: r.album?.title || "–", cover_small: coverSm, cover_medium: cover },
        _source: "deezer"
    };
}

function mergeTracks(itunesTracks, deezerTracks) {
    const key = t => (t.title + "|||" + (t.artist?.name || "")).toLowerCase().replace(/[^a-z0-9|]/g, "");
    const seen = new Set(itunesTracks.map(key));
    const unique = deezerTracks.filter(t => !seen.has(key(t)));
    return [...itunesTracks, ...unique];
}

// FALLBACK DATA
const FB_ALBUMS = [
    { id: "a1", title: "Midnights", cover_medium: "https://e-cdns-images.dzcdn.net/images/cover/e10f8c5b0d18dd25c2af37ee1ab15e7a/250x250-000000-80-0-0.jpg", artist: { name: "Taylor Swift" } },
    { id: "a2", title: "SOS", cover_medium: "https://e-cdns-images.dzcdn.net/images/cover/8d9b83f6b1a4e5cb4b0ec0a12f1f4b5d/250x250-000000-80-0-0.jpg", artist: { name: "SZA" } },
    { id: "a3", title: "Harry's House", cover_medium: "https://e-cdns-images.dzcdn.net/images/cover/3b3ab70f8ab4b2ab4e6b5b1e0c1b8a3c/250x250-000000-80-0-0.jpg", artist: { name: "Harry Styles" } },
    { id: "a4", title: "Renaissance", cover_medium: "https://e-cdns-images.dzcdn.net/images/cover/17ace7f3e3c6b86ff7aad2b8b95c1f9e/250x250-000000-80-0-0.jpg", artist: { name: "Beyoncé" } },
    { id: "a5", title: "Future Nostalgia", cover_medium: "https://e-cdns-images.dzcdn.net/images/cover/b7b74aaef92b6e0e08040c499cd28f5e/250x250-000000-80-0-0.jpg", artist: { name: "Dua Lipa" } },
    { id: "a6", title: "Un Verano Sin Ti", cover_medium: "https://e-cdns-images.dzcdn.net/images/cover/ae5e1fa0bcf7f4bbd0af8832b11f9ad1/250x250-000000-80-0-0.jpg", artist: { name: "Bad Bunny" } }
];
const FB_ARTISTS = [
    { id: "r1", name: "The Weeknd", picture_medium: "https://e-cdns-images.dzcdn.net/images/artist/c9cd9df3eb1abb7d3e4afada2c0d1b59/250x250-000000-80-0-0.jpg", nb_fan: 85000000 },
    { id: "r2", name: "Dua Lipa", picture_medium: "https://e-cdns-images.dzcdn.net/images/artist/b7b74aaef92b6e0e08040c499cd28f5e/250x250-000000-80-0-0.jpg", nb_fan: 60000000 },
    { id: "r3", name: "Drake", picture_medium: "https://e-cdns-images.dzcdn.net/images/artist/36fdfe9b777a20e8be4f9fc2b3c0c7f5/250x250-000000-80-0-0.jpg", nb_fan: 75000000 },
    { id: "r4", name: "Billie Eilish", picture_medium: "https://e-cdns-images.dzcdn.net/images/artist/e1e8e9e9ed19cddb7e14b52b3c2d7e2e/250x250-000000-80-0-0.jpg", nb_fan: 55000000 },
    { id: "r5", name: "Post Malone", picture_medium: "https://e-cdns-images.dzcdn.net/images/artist/0b5ee51fd4b81044ab3b1fd8ad7d1a26/250x250-000000-80-0-0.jpg", nb_fan: 40000000 },
    { id: "r6", name: "Ariana Grande", picture_medium: "https://e-cdns-images.dzcdn.net/images/artist/0ea5e6ee5e63bace2d1b13a2b1e6c1ce/250x250-000000-80-0-0.jpg", nb_fan: 66000000 }
];
const FB_TRACKS = [
    { id: "t1", title: "Blinding Lights", duration: 200, preview: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3", artist: { name: "The Weeknd" }, album: { title: "After Hours", cover_small: "https://e-cdns-images.dzcdn.net/images/cover/2e018122cb56986277102d2041a592c8/56x56-000000-80-0-0.jpg", cover_medium: "https://e-cdns-images.dzcdn.net/images/cover/2e018122cb56986277102d2041a592c8/250x250-000000-80-0-0.jpg" } },
    { id: "t2", title: "As It Was", duration: 167, preview: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3", artist: { name: "Harry Styles" }, album: { title: "Harry's House", cover_small: "https://e-cdns-images.dzcdn.net/images/cover/3b3ab70f8ab4b2ab4e6b5b1e0c1b8a3c/56x56-000000-80-0-0.jpg", cover_medium: "https://e-cdns-images.dzcdn.net/images/cover/3b3ab70f8ab4b2ab4e6b5b1e0c1b8a3c/250x250-000000-80-0-0.jpg" } },
    { id: "t3", title: "Levitating", duration: 203, preview: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3", artist: { name: "Dua Lipa" }, album: { title: "Future Nostalgia", cover_small: "https://e-cdns-images.dzcdn.net/images/cover/b7b74aaef92b6e0e08040c499cd28f5e/56x56-000000-80-0-0.jpg", cover_medium: "https://e-cdns-images.dzcdn.net/images/cover/b7b74aaef92b6e0e08040c499cd28f5e/250x250-000000-80-0-0.jpg" } },
    { id: "t4", title: "Bad Guy", duration: 194, preview: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3", artist: { name: "Billie Eilish" }, album: { title: "WWAFAWHD", cover_small: "https://e-cdns-images.dzcdn.net/images/cover/e1e8e9e9ed19cddb7e14b52b3c2d7e2e/56x56-000000-80-0-0.jpg", cover_medium: "https://e-cdns-images.dzcdn.net/images/cover/e1e8e9e9ed19cddb7e14b52b3c2d7e2e/250x250-000000-80-0-0.jpg" } },
    { id: "t5", title: "Stay", duration: 141, preview: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3", artist: { name: "The Kid LAROI" }, album: { title: "F*CK LOVE 3", cover_small: "https://e-cdns-images.dzcdn.net/images/cover/6d2f6ab4a9f3b2c1d8e7f6a5b4c3d2e1/56x56-000000-80-0-0.jpg", cover_medium: "https://e-cdns-images.dzcdn.net/images/cover/6d2f6ab4a9f3b2c1d8e7f6a5b4c3d2e1/250x250-000000-80-0-0.jpg" } }
];

// STATE
let queue = [...FB_TRACKS], qi = 0;
let isPlaying = false, isShuffle = false, isRepeat = false, isLiked = false;
let vol = 0.7, drag = false, currentTrack = null;
let resolvingTrackId = null;
let isResolvingOrLoading = false;

//RECENT ROTATION
const RECENT_KEY = "zekvibe_recent";
const MAX_RECENT = 20;
let recentTracks = (() => {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch { return []; }
})();
function addToRecent(t) {
    if (!t?.id) return;
    recentTracks = recentTracks.filter(r => r.id !== t.id);
    recentTracks.unshift(t);
    recentTracks = recentTracks.slice(0, MAX_RECENT);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recentTracks)); } catch { }
    renderRecentRotation();
    renderSidebar();
    renderLibraryCards();
}
function renderRecentRotation() {
    const tb = $("h-tracks"); if (!tb) return;
    tb.innerHTML = "";
    if (!recentTracks.length) {
        tb.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:28px 0;color:var(--sub)"><i class="fas fa-history" style="font-size:22px;margin-bottom:8px;display:block"></i>Play something to build your rotation</td></tr>`;
        return;
    }
    recentTracks.forEach((t, i) => tb.appendChild(mkRow(t, i, "h-tracks")));
    refreshWaves();
}

// VIEWED ARTISTS
const ARTISTS_KEY = "zekvibe_artists";
const MAX_ARTISTS = 20;
let viewedArtists = (() => {
    try { return JSON.parse(localStorage.getItem(ARTISTS_KEY) || "[]"); } catch { return []; }
})();
function addToViewedArtists(a) {
    if (!a?.id) return;
    viewedArtists = viewedArtists.filter(r => r.id !== a.id);
    viewedArtists.unshift({ id: a.id, name: a.name, picture_medium: a.picture_xl || a.picture_medium || "", nb_fan: a.nb_fan || 0 });
    viewedArtists = viewedArtists.slice(0, MAX_ARTISTS);
    try { localStorage.setItem(ARTISTS_KEY, JSON.stringify(viewedArtists)); } catch { }
    renderSidebar();
    renderLibraryCards();
}

// SIDEBAR + LIBRARY RENDERER
function renderSidebar() {
    const lEl = $("lib-list"); if (!lEl) return;
    lEl.innerHTML = "";
    if (!recentTracks.length && !viewedArtists.length) {
        lEl.innerHTML = `<li style="padding:12px 16px;color:var(--sub);font-size:13px">Play songs or search artists to see them here</li>`;
        return;
    }
    recentTracks.forEach(t => {
        const li = document.createElement("li"); li.className = "lib-item";
        const art = t.album?.cover_small || t.album?.cover_medium || "";
        li.innerHTML = `<img src="${art}" loading="lazy"/><div><div class="li-name">${t.title || "–"}</div><div class="li-meta">Song &bull; ${t.artist?.name || "–"}</div></div>`;
        li.addEventListener("click", () => { queue = recentTracks.slice(); qi = queue.findIndex(x => x.id === t.id); if (qi < 0) qi = 0; playTrack(t); });
        lEl.appendChild(li);
    });
    viewedArtists.forEach(a => {
        const li = document.createElement("li"); li.className = "lib-item";
        li.innerHTML = `<img src="${a.picture_medium || ""}" loading="lazy" style="border-radius:50%"/><div><div class="li-name">${a.name || "–"}</div><div class="li-meta">Artist</div></div>`;
        li.addEventListener("click", () => goArtist(a.id));
        lEl.appendChild(li);
    });
}
function renderLibraryCards() {
    const cEl = $("lib-cards"); if (!cEl) return;
    cEl.innerHTML = "";
    if (!recentTracks.length && !viewedArtists.length) {
        cEl.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:48px 0;color:var(--sub)"><i class="fas fa-music" style="font-size:36px;margin-bottom:14px;display:block"></i><p style="font-size:15px">Nothing here yet.<br>Play songs or search artists to build your library.</p></div>`;
        return;
    }
    recentTracks.forEach(t => cEl.appendChild(mkCard(t, "album", () => { queue = recentTracks.slice(); qi = queue.findIndex(x => x.id === t.id); if (qi < 0) qi = 0; playTrack(t); })));
    viewedArtists.forEach(a => cEl.appendChild(mkCard(a, "artist", () => goArtist(a.id))));
}

// SHOW PLAYERS
function showPlayers() {
    const isMobile = window.innerWidth <= 768;

    const player = $("player");
    const mini = $("mini-player");

    // reset first (VERY important)
    player.classList.remove("on");
    mini.classList.remove("on");

    if (isMobile) {
        mini.classList.add("on");
    } else {
        player.classList.add("on");
    }

    $("app").classList.add("has-track");
}

// SESSION
const LS = "melodix_v3";
function saveSession() {
    if (!currentTrack) return;
    try {
        localStorage.setItem(LS, JSON.stringify({
            trackData: currentTrack, queueData: queue, qi,
            pos: aud.currentTime || 0, vol, isShuffle, isRepeat
        }));
    } catch (e) { }
}
function loadSession() {
    try {
        const s = JSON.parse(localStorage.getItem(LS) || "null");
        if (!s?.trackData?.preview) return false;
        queue = Array.isArray(s.queueData) && s.queueData.length ? s.queueData : [...FB_TRACKS];
        qi = typeof s.qi === "number" ? s.qi : 0;
        currentTrack = s.trackData;
        if (typeof s.vol === "number") { vol = s.vol; aud.volume = vol; $("vol-fill").style.width = vol * 100 + "%"; }
        if (s.isShuffle) { isShuffle = true;[$("c-shuf"), $("m-shuf")].forEach(e => e.classList.add("on")); }
        if (s.isRepeat) { isRepeat = true;[$("c-rep"), $("m-rep")].forEach(e => e.classList.add("on")); }
        window._resumePos = s.pos || 0;
        setPlayerUI(currentTrack);
        showPlayers();
        return true;
    } catch (e) { return false; }
}

// NAV
const HIST = [], FWD = []; let hLock = false;
function pushHist(lbl, fn) {
    if (hLock) return; FWD.length = 0;
    if (HIST.length && HIST[HIST.length - 1].lbl === lbl) { HIST[HIST.length - 1].fn = fn; return; }
    HIST.push({ lbl, fn }); syncArr();
}
function syncArr() { $("btn-back").disabled = HIST.length < 2; $("btn-fwd").disabled = FWD.length === 0; }
$("btn-back").addEventListener("click", async () => {
    if (HIST.length < 2) return; FWD.push(HIST.pop());
    hLock = true; await HIST[HIST.length - 1].fn(); hLock = false; syncArr();
});
$("btn-fwd").addEventListener("click", async () => {
    if (!FWD.length) return; const n = FWD.pop(); HIST.push(n);
    hLock = true; await n.fn(); hLock = false; syncArr();
});
function showView(id) {
    document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === "view-" + id));
    ["home", "search", "library"].forEach(v =>
        document.querySelectorAll(`[data-v="${v}"]`).forEach(a => a.classList.toggle("act", v === id))
    );
    $("content").scrollTop = 0;
}
function navTo(id) {
    showView(id);
    if (id === "search") showGenres();
    pushHist(id, () => { showView(id); if (id === "search") showGenres(); });
}
document.querySelectorAll("#snav a,#bottom-nav a").forEach(a =>
    a.addEventListener("click", e => { e.preventDefault(); navTo(a.dataset.v); }));

// TOAST
function toast(msg, dur = 2800) {
    const t = $("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("show"), dur);
}
const spin = () => `<div class="spinner"><i class="fas fa-circle-notch"></i> Loading…</div>`;
const errEl = () => `<div class="empty-state"><i class="fas fa-wifi"></i><p>Could not connect. Check your internet.</p></div>`;

// WAVE BARS
function refreshWaves() {
    document.querySelectorAll(".tbl tbody tr").forEach(tr => {
        const cur = currentTrack && tr.dataset.id == currentTrack.id;
        tr.classList.toggle("now", cur);
        const nc = tr.querySelector(".t-num"); if (!nc) return;
        let w = nc.querySelector(".wave-bars");
        if (cur) {
            if (!w) { w = document.createElement("div"); w.className = "wave-bars"; w.innerHTML = "<span></span><span></span><span></span>"; nc.innerHTML = ""; nc.appendChild(w); }
            w.className = "wave-bars " + (isPlaying ? "playing" : "paused");
        } else if (w) { nc.innerHTML = tr.dataset.ri || ""; }
    });
}

// HELPER FOR MUSIC DISC SPINNING
function updateDiscSpinState(playing) {
    const disc = $("music-disc");
    if (disc) {
        disc.classList.toggle("playing", playing);
    }
}

// PLAYER UI
function setPlayerUI(t) {
    if (!t) return;

    const rawArt = t.album?.cover_medium || t.album?.cover || "";
    const safeArt = (typeof ZkIsTrustedUrl === "function" && ZkIsTrustedUrl(rawArt)) ? rawArt : "";

    $("np-art").src = safeArt;
    $("np-title").textContent = t.title || "\u2013";
    $("np-sub").textContent = t.artist?.name || "\u2013";
    $("mini-art").src = safeArt;
    $("mini-title").textContent = t.title || "\u2013";
    $("mini-sub").textContent = t.artist?.name || "\u2013";
    isLiked = false;
    $("np-like").className = "far fa-heart";

    const discArt = $("disc-art");
    if (discArt) discArt.src = safeArt || "favicon.svg";

    const musicDisc = $("music-disc");
    if (musicDisc) {
        const safeTitle = (t.title || "").replace(/[<>"'&]/g, "");
        const safeArtist = (t.artist?.name || "").replace(/[<>"'&]/g, "");
        musicDisc.setAttribute("title", `Now playing: ${safeTitle} \u2014 ${safeArtist}`);
    }

    refreshWaves();
}

const aud = $("aud");
aud.volume = vol;


function cleanSearchQuery(artist, title) {
    let cleanTitle = title
        .replace(/\(feat\.[^)]*\)/gi, "")
        .replace(/\(ft\.[^)]*\)/gi, "")
        .replace(/\(with[^)]*\)/gi, "")
        .replace(/feat\..*/gi, "")
        .replace(/ft\..*/gi, "")
        .replace(/ - Remastered.*/gi, "")
        .replace(/\(Remastered\)/gi, "")
        .replace(/\s+/g, " ")
        .trim();
    return `${artist} ${cleanTitle}`.trim();
}

// iTunes tracks already carry a direct previewUrl — no proxy search needed
async function resolvePlayableUrl(t) {
    if (!t.preview) return null;
    return t.preview;
}

let _tryingCandidates = false;
let _skipGen = 0;

async function playTrack(t) {
    if (!t?.preview) { toast("No preview available for this track"); return; }
    aud.pause();

    currentTrack = t;
    aud.volume = vol;
    resolvingTrackId = t.id;
    isResolvingOrLoading = true;
    _tryingCandidates = false;
    const myGen = ++_skipGen;   

    showPlayers();
    setPlayerUI(t);

    addToRecent(t);

    $("play-ico").className = "fas fa-circle-notch fa-spin";
    $("m-ico").className = "fas fa-circle-notch fa-spin";

    const playableUrl = await resolvePlayableUrl(t);

    if (resolvingTrackId !== t.id) return;

    const seen = new Set();
    const candidates = [
        playableUrl,
        t.preview,
        `https://api.allorigins.win/raw?url=${encodeURIComponent(t.preview)}`,
        `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(t.preview)}`,
        `https://corsproxy.io/?${encodeURIComponent(t.preview)}`
    ].filter(src => {
        if (!src || seen.has(src)) return false;
        seen.add(src);
        return true;
    });
    let attempt = 0;

    function tryNext() {
        if (attempt >= candidates.length) {
            _tryingCandidates = false;
            aud.removeAttribute("src");
            aud.load();
            toast("Track unavailable \u2014 skipping\u2026");
            console.warn("All audio sources failed for:", t.title);
            isPlaying = false;
            isResolvingOrLoading = false;
            $("play-ico").className = "fas fa-play";
            $("m-ico").className = "fas fa-play";
            updateDiscSpinState(false);
            const gen = myGen;
            setTimeout(() => { if (_skipGen === gen) doNext(); }, 1800);
            return;
        }

        const src = candidates[attempt++];

        const isSafe = src.startsWith("https://corsproxy.io/")
            || src.startsWith("https://api.allorigins.win/")
            || src.startsWith("https://api.codetabs.com/")
            || (typeof ZkIsTrustedUrl === "function" && ZkIsTrustedUrl(src));
        if (!isSafe) {
            tryNext();
            return;
        }

        _tryingCandidates = true;
        aud.src = src;
        aud.load();

        $("play-ico").className = "fas fa-circle-notch fa-spin";
        $("m-ico").className = "fas fa-circle-notch fa-spin";

        aud.play().catch(err => {
            if (resolvingTrackId !== t.id) return;
            if (err.name === "AbortError") return;
            if (err.name === "NotAllowedError") {
                _tryingCandidates = false;
                toast("Tap ▶ to play");
                $("play-ico").className = "fas fa-play";
                $("m-ico").className = "fas fa-play";
                return;
            }
            console.warn(`play() error (attempt ${attempt}):`, err.name, err.message);
            tryNext();
        });
    }

    tryNext();
    saveSession();
}

function playIdx(i) {
    if (i < 0 || i >= queue.length) return;
    qi = i; playTrack(queue[i]);
}

// RESUME after refresh
function resumePos() {
    const pos = window._resumePos || 0;
    if (pos > 2 && aud.duration && isFinite(aud.duration)) {
        aud.currentTime = Math.min(pos, aud.duration - 1);
    }
    window._resumePos = 0;
}

// AUDIO EVENTS
let _st = 0;
aud.addEventListener("loadedmetadata", resumePos);
aud.addEventListener("timeupdate", () => {
    if (drag) return;
    const p = aud.duration ? (aud.currentTime / aud.duration) * 100 : 0;
    $("seek-fill").style.width = p + "%"; $("seek-thumb").style.left = p + "%"; $("mini-prog").style.width = p + "%";
    $("t-cur").textContent = fmt(aud.currentTime); $("t-tot").textContent = fmt(aud.duration);
    if (Date.now() - _st > 5000) { _st = Date.now(); saveSession(); }
});
aud.addEventListener("ended", () => {
    if (isRepeat) { aud.currentTime = 0; aud.play(); return; }
    if (isShuffle) { playIdx(Math.floor(Math.random() * queue.length)); return; }
    playIdx((qi + 1) % queue.length);
});
aud.addEventListener("play", () => {
    isPlaying = true;
    isResolvingOrLoading = false;
    $("play-ico").className = "fas fa-pause";
    $("m-ico").className = "fas fa-pause";
    updateDiscSpinState(true);
    refreshWaves();
});
aud.addEventListener("pause", () => {
    isPlaying = false;
    $("play-ico").className = "fas fa-play";
    $("m-ico").className = "fas fa-play";
    updateDiscSpinState(false);
    refreshWaves();
});
aud.addEventListener("error", () => {
    if (!aud.src || aud.src === location.href) return;
    const code = aud.error?.code;
    if (code === 1) return;
    console.warn("Audio error code:", code, aud.error?.message);
    if (_tryingCandidates || isResolvingOrLoading) return;

    isPlaying = false;
    $("play-ico").className = "fas fa-play";
    $("m-ico").className = "fas fa-play";
    updateDiscSpinState(false);

    if (code === 4 && currentTrack) {
        toast("Track unavailable \u2014 skipping\u2026");
        // Use gen-guard so this never races with a tryNext() skip already in flight
        const gen = _skipGen;
        setTimeout(() => { if (_skipGen === gen) doNext(); }, 1800);
    }
});

// CONTROLS
function togglePlay() {
    if (!currentTrack) { toast("Pick a song to play"); return; }
    if (isPlaying || isResolvingOrLoading) {
        resolvingTrackId = null;
        isResolvingOrLoading = false;
        aud.pause();
        isPlaying = false;
        $("play-ico").className = "fas fa-play";
        $("m-ico").className = "fas fa-play";
        updateDiscSpinState(false);
    } else {
        if (!aud.src || aud.src === location.href) {
            playTrack(currentTrack);
        } else {
            // Keep loader if we try to play
            $("play-ico").className = "fas fa-circle-notch fa-spin";
            $("m-ico").className = "fas fa-circle-notch fa-spin";
            aud.play().catch(() => playTrack(currentTrack));
        }
    }
}
function doPrev() { if (aud.currentTime > 3) { aud.currentTime = 0; return; } playIdx(qi - 1 < 0 ? queue.length - 1 : qi - 1); }
function doNext() { if (isShuffle) playIdx(Math.floor(Math.random() * queue.length)); else playIdx((qi + 1) % queue.length); }
function toggleShuf() { isShuffle = !isShuffle;[$("c-shuf"), $("m-shuf")].forEach(e => e.classList.toggle("on", isShuffle)); toast(isShuffle ? "Shuffle on" : "Shuffle off"); }
function toggleRep() { isRepeat = !isRepeat;[$("c-rep"), $("m-rep")].forEach(e => e.classList.toggle("on", isRepeat)); toast(isRepeat ? "Repeat on" : "Repeat off"); }

$("c-play").addEventListener("click", togglePlay); $("m-play").addEventListener("click", togglePlay);
$("c-prev").addEventListener("click", doPrev); $("c-next").addEventListener("click", doNext);
$("m-prev").addEventListener("click", doPrev); $("m-next").addEventListener("click", doNext);
$("c-shuf").addEventListener("click", toggleShuf); $("m-shuf").addEventListener("click", toggleShuf);
$("c-rep").addEventListener("click", toggleRep); $("m-rep").addEventListener("click", toggleRep);
$("np-like").addEventListener("click", () => {
    isLiked = !isLiked; $("np-like").className = (isLiked ? "fas" : "far") + " fa-heart" + (isLiked ? " on" : "");
    toast(isLiked ? "Liked!" : "Removed from likes");
});

// SEEK
const seekEl = $("seek");
function doSeek(cx) {
    const r = seekEl.getBoundingClientRect(), p = Math.max(0, Math.min((cx - r.left) / r.width, 1));
    aud.currentTime = p * (aud.duration || 0);
    $("seek-fill").style.width = p * 100 + "%"; $("seek-thumb").style.left = p * 100 + "%"; $("mini-prog").style.width = p * 100 + "%";
}
seekEl.addEventListener("mousedown", e => { drag = true; doSeek(e.clientX); });
document.addEventListener("mousemove", e => { if (drag) doSeek(e.clientX); });
document.addEventListener("mouseup", () => { drag = false; });
seekEl.addEventListener("touchstart", e => { drag = true; doSeek(e.touches[0].clientX); }, { passive: true });
document.addEventListener("touchmove", e => { if (drag) doSeek(e.touches[0].clientX); }, { passive: true });
document.addEventListener("touchend", () => { drag = false; });

// VOLUME
const volBar = $("vol-bar");
function setVol(cx) {
    const r = volBar.getBoundingClientRect();
    vol = Math.max(0, Math.min((cx - r.left) / r.width, 1)); aud.volume = vol;
    $("vol-fill").style.width = vol * 100 + "%";
    $("vol-ico").className = vol === 0 ? "fas fa-volume-mute vol-ico" : vol < .5 ? "fas fa-volume-down vol-ico" : "fas fa-volume-up vol-ico";
}
volBar.addEventListener("click", e => setVol(e.clientX));
$("vol-ico").addEventListener("click", () => {
    vol = vol > 0 ? 0 : .7; aud.volume = vol; $("vol-fill").style.width = vol * 100 + "%";
    $("vol-ico").className = vol === 0 ? "fas fa-volume-mute vol-ico" : "fas fa-volume-up vol-ico";
});

// KEYBOARD
document.addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT") return;
    if (e.code === "Space") { e.preventDefault(); togglePlay(); }
    if (e.code === "ArrowRight") aud.currentTime = Math.min(aud.currentTime + 10, aud.duration || 0);
    if (e.code === "ArrowLeft") aud.currentTime = Math.max(aud.currentTime - 10, 0);
});

function mkCard(item, type, onClick) {
    const d = document.createElement("div");
    d.className = "card" + (type === "artist" ? " artist" : "");

    const rawImg = type === "artist"
        ? (item.picture_medium || item.picture_xl || "")
        : (item.cover_medium || item.cover || item.album?.cover_medium || item.album?.cover || "");
    const safeImg = (typeof ZkIsTrustedUrl === "function" && ZkIsTrustedUrl(rawImg))
        ? rawImg : "";

    const title = item.title || item.name || "\u2013";
    const sub = type === "artist"
        ? (item.nb_fan ? item.nb_fan.toLocaleString() + " fans" : (item.genre || ""))
        : (item.artist?.name || "\u2013");

    const art = document.createElement("div");
    art.className = "card-art";
    const imgEl = document.createElement("img");
    imgEl.src = safeImg;
    imgEl.alt = "";
    imgEl.loading = "lazy";
    const playBtn = document.createElement("div");
    playBtn.className = "card-play-btn";
    playBtn.innerHTML = '<i class="fas fa-play"></i>';
    art.appendChild(imgEl);
    art.appendChild(playBtn);

    const titleEl = document.createElement("div");
    titleEl.className = "card-title";
    titleEl.textContent = title; 

    const subEl = document.createElement("div");
    subEl.className = "card-sub";
    subEl.textContent = sub;

    d.appendChild(art);
    d.appendChild(titleEl);
    d.appendChild(subEl);
    d.addEventListener("click", onClick || (() => { }));
    return d;
}

function mkRow(t, idx, tbodyId) {
    const tr = document.createElement("tr");
    tr.dataset.id = t.id;
    tr.dataset.ri = idx + 1;
    const cur = currentTrack && t.id == currentTrack.id;
    tr.classList.toggle("now", cur);

    const rawArt = t.album?.cover_small || t.album?.cover_medium || "";
    const safeArt = (typeof ZkIsTrustedUrl === "function" && ZkIsTrustedUrl(rawArt)) ? rawArt : "";

    const tdNum = document.createElement("td");
    tdNum.className = "t-num";
    if (cur) {
        const wave = document.createElement("div");
        wave.className = `wave-bars ${isPlaying ? "playing" : "paused"}`;
        wave.innerHTML = "<span></span><span></span><span></span>";
        tdNum.appendChild(wave);
    } else {
        tdNum.textContent = String(idx + 1);
    }

    const tdInfo = document.createElement("td");
    const cell = document.createElement("div");
    cell.className = "t-info-cell";
    const imgEl = document.createElement("img");
    imgEl.src = safeArt;
    imgEl.alt = "";
    imgEl.loading = "lazy";
    const meta = document.createElement("div");
    const nameEl = document.createElement("div");
    nameEl.className = "t-name";
    nameEl.textContent = t.title || "\u2013"; 
    const artistEl = document.createElement("div");
    artistEl.className = "t-artist";
    artistEl.textContent = t.artist?.name || "\u2013";
    meta.appendChild(nameEl);
    meta.appendChild(artistEl);
    cell.appendChild(imgEl);
    cell.appendChild(meta);
    tdInfo.appendChild(cell);

    const tdAlb = document.createElement("td");
    tdAlb.className = "t-alb";
    tdAlb.textContent = t.album?.title || "\u2013";

    const tdDur = document.createElement("td");
    tdDur.className = "t-dur";
    tdDur.textContent = fmt(t.duration);

    tr.appendChild(tdNum);
    tr.appendChild(tdInfo);
    tr.appendChild(tdAlb);
    tr.appendChild(tdDur);

    tr.addEventListener("click", () => {
        const rows = Array.from(document.querySelectorAll(`#${tbodyId} tr`));
        queue = rows.map(r => r._t).filter(Boolean);
        qi = queue.findIndex(x => x.id === t.id);
        if (qi < 0) qi = 0;
        playTrack(t);
    });
    tr._t = t;
    return tr;
}

function openGridDetail(title, items, type) {
    showView("detail");
    pushHist("grid:" + title, () => openGridDetail(title, items, type));
    syncArr();

    const body = $("detail-body");
    body.innerHTML = `
        <div class="grid-detail-header">
            <h1 class="grid-detail-title">${title}</h1>
            <span class="grid-detail-count">${items.length} items</span>
        </div>
        <div class="card-grid" id="grid-detail-cards"></div>`;

    const grid = $("grid-detail-cards");
    items.forEach(item => {
        if (type === "album") {
            grid.appendChild(mkCard(item, "album", () => goAlbum(item.id, item)));
        } else {
            grid.appendChild(mkCard(item, "artist", () => goArtist(item.id)));
        }
    });
}

// DETAIL
async function openDetail(restoreFn, fetchFn, renderFn) {
    showView("detail"); pushHist("d:" + Date.now(), restoreFn); syncArr();
    $("detail-body").innerHTML = spin();
    try { renderFn(await fetchFn()); } catch { $("detail-body").innerHTML = errEl(); }
}
function heroHTML(img, lbl, title, meta, btnId) {
    return `<div class="hero${lbl === "Artist" ? " art-hero" : ""}"><img src="${img}" alt=""/><div class="hero-info"><div class="hero-lbl">${lbl}</div><div class="hero-title">${title}</div><div class="hero-meta">${meta}</div><button class="hero-btn" id="${btnId}"><i class="fas fa-play"></i>Play</button></div></div>`;
}
function tblHTML() { return `<table class="tbl"><thead><tr><th class="t-num">#</th><th>Title</th><th class="t-alb">Album</th><th style="text-align:right"><i class="fas fa-clock"></i></th></tr></thead><tbody id="dtbl"></tbody></table>`; }
function wirePlay(tracks) { $("hplay").addEventListener("click", () => { queue = tracks; qi = 0; playTrack(tracks[0]); }); }

function goAlbum(id, meta) {
    openDetail(() => goAlbum(id, meta), async () => {
        const results = await itunesLookup(id, "song");
        const collectionInfo = results.find(r => r.wrapperType === "collection") || results[0] || {};
        const songs = results.filter(r => r.wrapperType === "track" && r.previewUrl);
        return { collectionInfo, songs };
    }, ({ collectionInfo, songs }) => {
        const img = (collectionInfo.artworkUrl100 || meta?.cover_medium || "").replace("100x100", "400x400");
        const year = (collectionInfo.releaseDate || "").split("-")[0] || "";
        const tracks = songs.map(itunesResultToTrack);
        $("detail-body").innerHTML = heroHTML(img, "Album",
            collectionInfo.collectionName || meta?.title || "Album",
            `${collectionInfo.artistName || ""} &bull; ${year} &bull; ${tracks.length} songs`, "hplay") + tblHTML();
        tracks.forEach((t, i) => $("dtbl").appendChild(mkRow(t, i, "dtbl")));
        wirePlay(tracks);
    });
}
function goArtist(id) {
    openDetail(() => goArtist(id), async () => {
        const results = await itunesLookup(id, "song");
        const artistInfo = results.find(r => r.wrapperType === "artist") || results[0] || {};
        const songs = results.filter(r => r.wrapperType === "track" && r.previewUrl).slice(0, 20);
        return { artistInfo, songs };
    }, ({ artistInfo, songs }) => {
        const img = (artistInfo.artworkUrl100 || "").replace("100x100", "400x400");
        const tracks = songs.map(itunesResultToTrack);
        $("detail-body").innerHTML = heroHTML(img || (tracks[0]?.album?.cover_medium || ""), "Artist",
            artistInfo.artistName || "–", `${tracks.length} top tracks`, "hplay") +
            `<h2 style="font-size:20px;font-weight:700;margin-bottom:16px">Popular</h2>` + tblHTML();
        tracks.forEach((t, i) => $("dtbl").appendChild(mkRow(t, i, "dtbl")));
        wirePlay(tracks);
        addToViewedArtists({ id, name: artistInfo.artistName || "–", picture_medium: img, nb_fan: 0 });
    });
}

// GENRES — using iTunes genre IDs
const GENRES = [
    { id: 14,  name: "Pop",         color: "#E8115B", icon: "fa-star" },
    { id: 18,  name: "Hip-Hop/Rap", color: "#BA5D07", icon: "fa-microphone" },
    { id: 21,  name: "Rock",        color: "#5A5A5A", icon: "fa-guitar" },
    { id: 17,  name: "Dance",       color: "#8D67AB", icon: "fa-headphones" },
    { id: 15,  name: "R&B/Soul",    color: "#006450", icon: "fa-heart" },
    { id: 20,  name: "Alternative", color: "#148A08", icon: "fa-bolt" },
    { id: 7,   name: "Electronic",  color: "#1E3264", icon: "fa-plug" },
    { id: 11,  name: "Jazz",        color: "#C62828", icon: "fa-music" },
    { id: 6,   name: "Country",     color: "#C84B00", icon: "fa-drum" },
    { id: 24,  name: "Reggae",      color: "#1B6B1B", icon: "fa-leaf" }
];
function buildGenres() {
    const g = $("genres"); g.innerHTML = "";
    GENRES.forEach(gn => {
        const d = document.createElement("div");
        d.className = "genre-tile"; d.style.background = gn.color;
        d.innerHTML = `<span>${gn.name}</span><i class="fas ${gn.icon}"></i>`;
        d.addEventListener("click", () => openGenre(gn.id, gn.name));
        g.appendChild(d);
    });
}
function showGenres() { $("genre-section").style.display = ""; $("search-out").innerHTML = ""; }
function hideGenres() { $("genre-section").style.display = "none"; }
const DZ_GENRE_MAP = {
    14: 132,  // Pop
    18: 116,  // Hip-Hop/Rap
    21: 152,  // Rock
    17: 129,  // Dance
    15: 165,  // R&B/Soul
    20: 85,   // Alternative
    7:  106,  // Electronic
    11: 129,  // Jazz (approx)
    6:  144,  // Country
    24: 144   // Reggae (approx)
};
async function openGenre(id, name) {
    hideGenres();
    const out = $("search-out"); out.innerHTML = spin();
    try {
        const [itunesSettle, deezerSettle] = await Promise.allSettled([
            (async () => {
                const entries = await itunesRSS("topsongs", id);
                const ids = entries.slice(0, 25).map(e => e.id?.attributes?.["im:id"]).filter(Boolean);
                if (!ids.length) return [];
                const results = await itunesLookup(ids.join(","));
                return results.filter(r => r.wrapperType === "track" && r.previewUrl).map(itunesResultToTrack);
            })(),
            (async () => {
                const dzGenre = DZ_GENRE_MAP[id] || 0;
                if (!dzGenre) return [];
                const j = await deezerFetch(`/chart/${dzGenre}/tracks?limit=40`);
                return (j.data || []).filter(r => r.preview).map(deezerResultToTrack);
            })()
        ]);
        const itunesTracks = itunesSettle.status === "fulfilled" ? itunesSettle.value : [];
        const deezerTracks = deezerSettle.status === "fulfilled" ? deezerSettle.value : [];
        const tracks = mergeTracks(itunesTracks, deezerTracks);
        if (tracks.length) renderResults(tracks, name);
        else out.innerHTML = errEl();
    } catch { out.innerHTML = errEl(); }
}

// SEARCH
let stimer;
$("q").addEventListener("input", e => {
    clearTimeout(stimer);
    const raw = e.target.value.trim();
    $("q-clear").classList.toggle("visible", !!raw);
    if (!raw) {
        if (document.querySelector("#view-search.active")) showGenres();
        return;
    }

    if (raw.length > 120) {
        e.target.value = raw.slice(0, 120);
        return;
    }
    
    const q = raw;
    hideGenres();
    if (!document.querySelector("#view-search.active")) {
        showView("search");
        document.querySelectorAll("[data-v='search']").forEach(a => a.classList.add("act"));
        document.querySelectorAll("[data-v='home'],[data-v='library']").forEach(a => a.classList.remove("act"));
    }
    $("search-out").innerHTML = spin();
    stimer = setTimeout(async () => {
        try {
            // Query iTunes + Deezer in parallel for maximum catalog coverage
            const [itunesSettle, deezerSettle] = await Promise.allSettled([
                itunesSearch({ term: q, media: "music", entity: "song", limit: 30 }),
                deezerSearch(q, 30)
            ]);
            const itunesTracks = itunesSettle.status === "fulfilled"
                ? itunesSettle.value.filter(r => r.previewUrl).map(itunesResultToTrack)
                : [];
            const deezerTracks = deezerSettle.status === "fulfilled"
                ? deezerSettle.value.map(deezerResultToTrack)
                : [];
            const tracks = mergeTracks(itunesTracks, deezerTracks);
            if (tracks.length) {
                renderResults(tracks, `Results for "${q}"`);
            } else {
                const empty = document.createElement("div");
                empty.className = "empty-state";
                empty.innerHTML = '<i class="fas fa-search"></i>';
                const msg = document.createElement("p"); msg.textContent = `No results for "${q}"`;
                empty.appendChild(msg); $("search-out").innerHTML = ""; $("search-out").appendChild(empty);
            }
        } catch {
            const r = FB_TRACKS.filter(t => [t.title, t.artist?.name, t.album?.title].join(" ").toLowerCase().includes(q.toLowerCase()));
            if (r.length) {
                renderResults(r, `Results for "${q}" (offline)`);
            } else {
                const empty = document.createElement("div");
                empty.className = "empty-state";
                empty.innerHTML = '<i class="fas fa-search"></i>';
                const msg = document.createElement("p"); msg.textContent = `No results for "${q}"`;
                empty.appendChild(msg); $("search-out").innerHTML = ""; $("search-out").appendChild(empty);
            }
        }
    }, 380);
});
$("q-clear").addEventListener("click", () => {
    $("q").value = ""; clearTimeout(stimer); $("q-clear").classList.remove("visible");
    if (document.querySelector("#view-search.active")) showGenres(); $("q").focus();
});
function renderResults(tracks, title) {
    $("search-out").innerHTML = `<h2 style="font-size:18px;font-weight:700;margin-bottom:14px">${title}</h2><table class="tbl"><thead><tr><th class="t-num">#</th><th>Title</th><th class="t-alb">Album</th><th style="text-align:right"><i class="fas fa-clock"></i></th></tr></thead><tbody id="res-tbody"></tbody></table>`;
    tracks.forEach((t, i) => $("res-tbody").appendChild(mkRow(t, i, "res-tbody")));
}

async function loadHome() {
    const aEl = $("h-albums");
    let allAlbums = [];
    try {
        const entries = await itunesRSS("topalbums");
        allAlbums = entries.map(e => {
            const id = e.id?.attributes?.["im:id"] || "";
            const img = (e["im:image"]?.[2]?.label || "").replace("170x170", "400x400");
            return {
                id, title: e["im:name"]?.label || "–",
                cover_medium: img, cover_small: img,
                artist: { name: e["im:artist"]?.label || "–" }
            };
        });
    } catch { allAlbums = FB_ALBUMS; }
    aEl.innerHTML = "";
    allAlbums.slice(0, 10).forEach(a => aEl.appendChild(mkCard(a, "album", () => goAlbum(a.id, a))));
    $("see-all-albums").onclick = () => openGridDetail("New Releases", allAlbums, "album");

    const rEl = $("h-artists");
    let allArtists = [];
    try {
        const entries = await itunesRSS("topsongs");
        const seen = new Set();
        const rawArtists = [];
        entries.forEach(e => {
            const href = e["im:artist"]?.attributes?.href || "";
            const artistId = href.split("/").pop()?.split("?")[0] || "";
            const name = e["im:artist"]?.label || "";
            if (artistId && /^\d+$/.test(artistId) && !seen.has(artistId)) {
                seen.add(artistId);
                const img = (e["im:image"]?.[2]?.label || "").replace("170x170bb", "400x400bb");
                rawArtists.push({ id: artistId, name, img });
            }
        });
        allArtists = rawArtists.slice(0, 20).map(a => ({
            id: a.id, name: a.name,
            picture_medium: a.img, picture_xl: a.img, nb_fan: 0
        }));
    } catch { allArtists = FB_ARTISTS; }
    rEl.innerHTML = "";
    allArtists.slice(0, 10).forEach(a => rEl.appendChild(mkCard(a, "artist", () => goArtist(a.id))));
    $("see-all-artists").onclick = () => openGridDetail("Popular Artists", allArtists, "artist");

    const tEl = $("h-tracks");
    if (tEl && !recentTracks.length) {
        tEl.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:16px 0;color:var(--sub)"><i class="fas fa-circle-notch fa-spin"></i></td></tr>`;
        try {
            const chartTracks = await deezerChart(20);
            const mapped = chartTracks.map(deezerResultToTrack);
            if (mapped.length) {
                tEl.innerHTML = "";
                mapped.forEach((t, i) => tEl.appendChild(mkRow(t, i, "h-tracks")));
                // Set as default queue so controls work
                if (!currentTrack) { queue = mapped; qi = 0; }
                refreshWaves();
            }
        } catch { /* silent: leave placeholder */ }
    }

    renderRecentRotation();
}

// LIBRARY
function loadLibrary() {
    renderSidebar();
    renderLibraryCards();
}

// INIT
buildGenres();
loadSession();
navTo("home");
syncArr();
loadHome();
loadLibrary();