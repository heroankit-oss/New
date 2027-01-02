(function () {
    "use strict";

    var g = typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this);
    var DEFAULT_BASE_URL = "https://tv.imgcdn.kim/newtv/";
    var runtimeManifest = (typeof manifest !== "undefined" && manifest) ? manifest : {};
    var BASE_URL = String(runtimeManifest.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "") + "/";

    var STREAM_REFERER = "https://net52.cc";
    var REQUESTED_WITH = "NetmirrorNewTV v1.0";
    var API_USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0 /OS.GatuNewTV v1.0";
    var TOKEN_TTL = 3600000;

    var OTT_BY_PROVIDER = { netflix: "nf", prime: "pv", hotstar: "hs" };
    var OTTS = { nf: true, pv: true, hs: true };

    function cacheGet(key, ttl) {
        try { return g.cache ? g.cache.get(key, ttl) : null; } catch (e) { return null; }
    }

    function cacheSet(key, value) {
        try { if (g.cache) g.cache.set(key, value); } catch (e) { }
    }

    function getJson(route, query, headers) {
        var qs = [];
        var keys = Object.keys(query || {});
        for (var i = 0; i < keys.length; i++) {
            qs.push(encodeURIComponent(keys[i]) + "=" + encodeURIComponent(query[keys[i]]));
        }
        var all = { "x-requested-with": REQUESTED_WITH, "User-Agent": API_USER_AGENT };
        var extra = Object.keys(headers || {});
        for (var j = 0; j < extra.length; j++) all[extra[j]] = headers[extra[j]];
        return g.nettvApiBase(BASE_URL).then(function (base) {
            return fetch(base + route + (qs.length ? "?" + qs.join("&") : ""), { method: "GET", headers: all })
                .then(function (res) {
                    return res.text().then(function (text) {
                        if (res.status === 429) throw new Error(RATE_MSG);
                    if (res.status !== 200) throw new Error("upstream HTTP " + res.status + " on " + route);
                        var trimmed = String(text || "").trim();
                        if (trimmed.charAt(0) !== "{") throw new Error("unexpected body on " + route);
                        return JSON.parse(trimmed);
                    });
                });
        });
    }

    function hasValidStreamToken(link) {
        var value = String(link || "").trim();
        if (!value) return false;
        var m = value.match(/[?&]in=([^&#]*)/);
        if (!m) return false;
        var token = m[1].trim();
        if (!token) return false;
        return token.toLowerCase().indexOf("unknown") !== 0;
    }

    function customToken() {
        try { return String((runtimeManifest && runtimeManifest.personalToken) || "").trim(); } catch (e) { return ""; }
    }

    var PLAYER_GAP = 1000;
    var lastPlayerAt = null;
    var ABUSE_MSG = "NetMirror rate limited (abuse warning) - wait a few minutes and try again";
    var RATE_MSG = "NetMirror rate limited - wait a few minutes and try again";

    function throttlePlayer() {
        if (lastPlayerAt === null) {
            lastPlayerAt = Date.now();
            return Promise.resolve();
        }
        var wait = PLAYER_GAP - (Date.now() - lastPlayerAt);
        if (wait <= 0) {
            lastPlayerAt = Date.now();
            return Promise.resolve();
        }
        return new Promise(function (done) {
            setTimeout(function () {
                lastPlayerAt = Date.now();
                done();
            }, wait);
        });
    }

    function abuseText(json) {
        try {
            var t = JSON.stringify(json).toLowerCase();
            return t.indexOf("abuse") !== -1 || t.indexOf("too many requests") !== -1 || t.indexOf("rate limit") !== -1;
        } catch (e) {
            return false;
        }
    }

    function linkMatchesId(link, id) {
        var m = String(link || "").match(/\/hls\/[a-z0-9]+\/([^\/?#]+)\.(?:m3u8|mp4)/i);
        return !m || String(m[1]).toLowerCase() === String(id).toLowerCase();
    }

    function parseMediaUrl(url) {
        var str = String(url || "").trim();
        var defaultOtt = OTT_BY_PROVIDER[String(runtimeManifest.providerId || "netflix").toLowerCase()] || "nf";
        if (str.charAt(0) === "{") {
            try {
                var obj = JSON.parse(str);
                if (obj && obj.id) {
                    var o = String(obj.ott || "").toLowerCase();
                    return { id: String(obj.id), ott: OTTS[o] ? o : defaultOtt };
                }
            } catch (e) { }
        }
        var idMatch = str.match(/[?&]id=([^&#]+)/i);
        var ottMatch = str.match(/[?&]ott=([^&#]+)/i);
        var id = idMatch ? decodeURIComponent(idMatch[1]) : str.replace(/^https?:\/\/[^/]+/i, "").replace(/^\/+/, "");
        var found = ottMatch ? ottMatch[1].toLowerCase() : "";
        return { id: id, ott: OTTS[found] ? found : defaultOtt };
    }

    var WEB_UA = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36";

    function webDomain() {
        var d = String(runtimeManifest.webDomain || "").trim();
        if (!d) return "";
        d = d.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
        return "https://" + d;
    }

    function webEnabled() {
        return !!webDomain() && !!String(runtimeManifest.webCookie || "").trim();
    }

    function laneOn(name) {
        var l = runtimeManifest.lanes;
        return !l || typeof l !== "object" || l[name] !== false;
    }

    function webCookieLine() {
        var raw = String(runtimeManifest.webCookie || "").trim();
        if (raw.charAt(0) === "[") {
            try {
                var arr = JSON.parse(raw);
                return arr.map(function (c) { return String(c.name) + "=" + String(c.value); }).join("; ");
            } catch (e) {
                return raw;
            }
        }
        return raw.replace(/\r?\n/g, " ");
    }

    function webUa() {
        return String(runtimeManifest.webUa || "").trim() || WEB_UA;
    }

    function webHeaders(base) {
        return {
            "accept": "application/json, text/javascript, */*; q=0.01",
            "accept-language": "en-IN,en-US;q=0.9,en;q=0.8",
            "x-requested-with": "XMLHttpRequest",
            "user-agent": webUa(),
            "referer": base + "/home",
            "cookie": webCookieLine()
        };
    }

    function webRaw(url, method, body, base) {
        var opts = { method: method, headers: webHeaders(base) };
        if (body) {
            opts.body = body;
            opts.headers["content-type"] = "application/x-www-form-urlencoded; charset=UTF-8";
        }
        return fetch(url, opts).then(function (res) {
            return res.text().then(function (text) {
                return { status: res.status, text: String(text || "").trim() };
            });
        });
    }

    function webExtractToken(text) {
        var body = String(text || "").trim();
        if (!body) return null;
        var json = null;
        if (body.charAt(0) === "[" || body.charAt(0) === "{") {
            try {
                json = JSON.parse(body);
                if (Object.prototype.toString.call(json) === "[object Array]") json = json.length ? json[0] : null;
            } catch (e) {
                json = null;
            }
        }
        if (json) {
            var keys = ["h", "in", "token", "link"];
            for (var i = 0; i < keys.length; i++) {
                var v = String(json[keys[i]] || "").trim();
                if (v && v.indexOf("http") !== 0) return v;
            }
        }
        var m = body.match(/[?&](?:in|h)=([A-Za-z0-9:._-]{20,})/);
        return m ? m[1] : null;
    }

    function webQuality(label) {
        var l = String(label || "").toLowerCase();
        if (l.indexOf("1080") !== -1 || l.indexOf("full hd") !== -1) return "1080p";
        if (l.indexOf("720") !== -1 || l.indexOf("mid hd") !== -1) return "720p";
        if (l.indexOf("480") !== -1 || l.indexOf("low hd") !== -1) return "480p";
        if (l.indexOf("360") !== -1) return "360p";
        return "Auto";
    }

    function webFixUrl(file, base) {
        var f = String(file || "").trim();
        if (f.indexOf("http") === 0) return f;
        if (f.indexOf("//") === 0) return "https:" + f;
        return base + f;
    }

    function webTry(base, media, cb, laneName) {
        var now = Math.floor(Date.now() / 1000);
        return webRaw(base + "/play.php", "POST", "id=" + encodeURIComponent(media.id), base)
            .then(null, function () { return { status: 0, text: "" }; })
            .then(function (post) {
                return webExtractToken(post.text) || webRaw(base + "/play.php?id=" + encodeURIComponent(media.id), "GET", null, base)
                    .then(null, function () { return { status: 0, text: "" }; })
                    .then(function (get) { return webExtractToken(get.text); });
            })
            .then(function (token) {
                if (!token) return false;
                var q = "id=" + encodeURIComponent(media.id) + "&t=" + encodeURIComponent(media.title || "Play") + "&tm=" + now + "&h=" + encodeURIComponent(token);
                return webRaw(base + "/playlist.php?" + q, "GET", null, base).then(function (resp) {
                    if (resp.status === 403 || resp.status === 503) return false;
                    var body = resp.text;
                    if (!body || (body.charAt(0) !== "{" && body.charAt(0) !== "[")) return false;
                    var json;
                    try {
                        json = JSON.parse(body);
                        if (Object.prototype.toString.call(json) === "[object Array]") json = json.length ? json[0] : null;
                    } catch (e) {
                        json = null;
                    }
                    if (!json) return false;
                    var out = [];
                    var subs = [];
                    var sources = Array.isArray(json.sources) ? json.sources : [];
                    for (var i = 0; i < sources.length; i++) {
                        var s = sources[i];
                        var file = String((s && s.file) || "").trim();
                        if (!file) continue;
                        out.push({
                            url: webFixUrl(file, base),
                            quality: webQuality(s.label),
                            name: laneName || "NetMirror Personal (Web)",
                            title: String((s && s.label) || "").trim() || undefined,
                            type: /\.mpd/i.test(file) ? "dash" : /\.mp4/i.test(file) ? "mp4" : "hls",
                            headers: {
                                "Referer": base + "/home",
                                "Cookie": webCookieLine(),
                                "User-Agent": webUa()
                            },
                            subtitles: []
                        });
                    }
                    if (!out.length) return false;
                    var tracks = Array.isArray(json.tracks) ? json.tracks : [];
                    for (var j = 0; j < tracks.length; j++) {
                        var t = tracks[j];
                        var kind = String((t && t.kind) || "").toLowerCase();
                        if (kind !== "captions" && kind !== "subtitles") continue;
                        var f = String((t && t.file) || "").trim();
                        if (!f) continue;
                        var su = f.indexOf("http") === 0 ? f : f.indexOf("//") === 0 ? "https:" + f : "https://subscdn.top" + f;
                        subs.push({ name: String((t && t.label) || (t && t.name) || "Subtitles"), url: su, headers: {} });
                    }
                    function emit() {
                        cacheSet(WEB_BASE_KEY, base);
                        cb({
                            success: true,
                            data: out.map(function (s) {
                                s.subtitles = subs;
                                return s;
                            }),
                            cache: {}
                        });
                        return true;
                    }
                    var first = out[0];
                    if (first.type === "hls") {
                        return webRaw(first.url, "GET", null, base).then(function (pf) {
                            var body = String(pf.text || "");
                            if (pf.status !== 200 || body.indexOf("#EXTM3") === -1) return false;
                            return emit();
                        }, function () { return false; });
                    }
                    return Promise.resolve(emit());
                }, function () { return false; });
            });
    }

    var WEB_BASE_KEY = atob("d2ViX2Jhc2U=");
    var WEB_BASE_TTL = 14 * 86400 * 1000;

    function webBases() {
        var d = webDomain();
        if (!d) return [];
        var bare = d.replace(/^https?:\/\//i, "");
        var list = [d];
        if (!/^www\./.test(bare)) list.push("https://www." + bare);
        return list;
    }

    function webFlow(media, cb, laneName) {
        var bases = webBases();
        var cached = cacheGet(WEB_BASE_KEY, WEB_BASE_TTL);
        if (cached && bases.indexOf(cached) !== -1) {
            bases = [cached].concat(bases.filter(function (b) { return b !== cached; }));
        }
        function attempt(i) {
            if (i >= bases.length) return Promise.resolve(false);
            return webTry(bases[i], media, cb, laneName).then(function (ok) {
                if (ok) return true;
                return attempt(i + 1);
            }, function () {
                return attempt(i + 1);
            });
        }
        return attempt(0);
    }

    function tokenExpiryMs(token) {
        var p = String(token || "").split("::");
        var secs = parseInt(p[2], 10);
        return isNaN(secs) ? 0 : secs * 1000;
    }

    function newTvRunner(media, cb, isPersonal, done) {
        function usable(json) {
            return json && json.status !== "otp" && hasValidStreamToken(json.video_link);
        }

        function settled(json) {
            return usable(json) && !abuseText(json);
        }

        function failMessage(first, fresh) {
            if (usable(first) || usable(fresh)) return ABUSE_MSG;
            if (isPersonal) return "Personal token expired or invalid - update it in NetMirror Personal settings";
            return "no valid usertoken - OTP login required";
        }

        function token(force) {
            if (isPersonal) return Promise.resolve(customToken());
            if (!force) {
                var cached = cacheGet(atob("bmV3dHZfdXNlcnRva2Vu"), TOKEN_TTL);
                if (cached) {
                    var exp = tokenExpiryMs(cached);
                    if (exp && exp > Date.now() + 600000) return Promise.resolve(cached);
                }
            }
            return getJson("otp.php", {}, { "otp": atob("MTExMTEx") }).then(function (json) {
                var token = json && json.usertoken ? String(json.usertoken).trim() : "";
                if (json && json.status === "ok" && token) {
                    cacheSet(atob("bmV3dHZfdXNlcnRva2Vu"), token);
                    return token;
                }
                throw new Error((json && json.error_msg) ? String(json.error_msg) : "Failed to obtain usertoken");
            });
        }

        function one(force) {
            return throttlePlayer().then(function () {
                return token(force).then(function (t) {
                    return getJson("player.php", { id: media.id }, { "ott": media.ott, "usertoken": t });
                });
            });
        }

        one(false).then(function (first) {
            if (settled(first) && linkMatchesId(first.video_link, media.id)) return first;
            return one(true).then(function (fresh) {
                if (settled(fresh)) return fresh;
                if (settled(first)) return first;
                throw new Error(failMessage(first, fresh));
            });
        }).then(function (json) {
            if (abuseText(json)) throw new Error(ABUSE_MSG);
            if (!usable(json)) throw new Error("no valid usertoken - OTP login required");
            var referer = json.referer ? String(json.referer).trim() : "";
            cb({
                success: true,
                data: [{
                    url: String(json.video_link).trim(),
                    quality: "Auto",
                    name: isPersonal ? "NetMirror Personal (TV)" : "NetMirror Personal (Public)",
                    type: "hls",
                    headers: { "Referer": referer || STREAM_REFERER },
                    subtitles: []
                }]
            });
            done(true, "");
        }).catch(function (e) {
            done(false, String(e && (e.message || e)));
        });
    }

    function loadStreams(url, cb) {
        var media = parseMediaUrl(url);
        if (!media.id) {
            cb({ success: false, errorCode: "STREAM_ERROR", message: "Invalid or missing media id: " + String(url) });
            return;
        }
        var runners = [];
        if (laneOn("public")) {
            runners.push(function (done) { newTvRunner(media, cb, false, done); });
        }
        if (laneOn("tv") && customToken()) {
            runners.push(function (done) { newTvRunner(media, cb, true, done); });
        }
        if (laneOn("web") && webEnabled()) {
            runners.push(function (done) {
                webFlow(media, cb, "NetMirror Personal (Web)").then(function (ok) {
                    done(ok === true, ok ? "" : "web session failed");
                }, function () {
                    done(false, "web session error");
                });
            });
        }
        if (!runners.length) {
            cb({ success: false, errorCode: "STREAM_ERROR", message: "All playback lanes are disabled or unconfigured - enable one in NetMirror Personal settings" });
            return;
        }
        var errors = [];
        (function next(i) {
            runners[i](function (ok, msg) {
                if (ok) return;
                errors.push(msg);
                if (i + 1 < runners.length) {
                    next(i + 1);
                    return;
                }
                cb({ success: false, errorCode: "STREAM_ERROR", message: "All lanes failed: " + errors.join(" | ") });
            });
        })(0);
    }

    g.loadStreams = loadStreams;
    if (typeof module !== "undefined" && module.exports) {
        module.exports = { loadStreams: loadStreams };
    }
})();