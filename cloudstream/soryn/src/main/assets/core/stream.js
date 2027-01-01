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

    function getUserToken(force) {
        var custom = customToken();
        if (custom) return Promise.resolve(custom);
        if (!force) {
            var cached = cacheGet(atob("bmV3dHZfdXNlcnRva2Vu"), TOKEN_TTL);
            if (cached) return Promise.resolve(cached);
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

    function loadStreams(url, cb) {
        var media = parseMediaUrl(url);
        if (!media.id) {
            cb({ success: false, errorCode: "STREAM_ERROR", message: "Invalid or missing media id: " + String(url) });
            return;
        }

        function resolve(force) {
            return throttlePlayer().then(function () {
                return getUserToken(force).then(function (token) {
                    return getJson("player.php", { id: media.id }, { "ott": media.ott, "usertoken": token });
                });
            });
        }

        function usable(json) {
            return json && json.status !== "otp" && hasValidStreamToken(json.video_link);
        }

        function settled(json) {
            return usable(json) && !abuseText(json);
        }

        function failMessage(first, fresh) {
            if (usable(first) || usable(fresh)) return ABUSE_MSG;
            if (customToken() && ((first && first.status === "otp") || (fresh && fresh.status === "otp")))
                return "Personal token expired or invalid - update it in NetMirror Personal settings";
            return "no valid usertoken - OTP login required";
        }

        resolve(false)
            .then(function (first) {
                if (settled(first) && linkMatchesId(first.video_link, media.id)) return first;
                return resolve(true).then(function (fresh) {
                    if (settled(fresh)) return fresh;
                    if (settled(first)) return first;
                    throw new Error(failMessage(first, fresh));
                });
            })
            .then(function (json) {
                if (abuseText(json)) throw new Error(ABUSE_MSG);
                if (!usable(json)) throw new Error("no valid usertoken - OTP login required");
                var referer = json.referer ? String(json.referer).trim() : "";
                cb({
                    success: true,
                    data: [{
                        url: String(json.video_link).trim(),
                        quality: "Auto",
                        name: "NetMirror Personal",
                        type: "hls",
                        headers: { "Referer": referer || STREAM_REFERER },
                        subtitles: []
                    }]
                });
            })
            .catch(function (e) {
                cb({ success: false, errorCode: "STREAM_ERROR", message: String(e && (e.stack || e.message) || e) });
            });
    }

    g.loadStreams = loadStreams;
    if (typeof module !== "undefined" && module.exports) {
        module.exports = { loadStreams: loadStreams };
    }
})();