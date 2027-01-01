(function () {
    "use strict";

    var g = typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this);
    var DEFAULT_BASE_URL = "https://tv.imgcdn.kim/newtv/";
    var runtimeManifest = (typeof manifest !== "undefined" && manifest) ? manifest : {};
    var BASE_URL = String(runtimeManifest.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "") + "/";

    var REQUESTED_WITH = "NetmirrorNewTV v1.0";
    var API_USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0 /OS.GatuNewTV v1.0";
    var ID_PLACEHOLDER = "------------------";
    var MAX_EPISODE_PAGES = 80;

    var OTT_BY_PROVIDER = { netflix: "nf", prime: "pv", hotstar: "hs" };
    var OTTS = { nf: true, pv: true, hs: true };

    var RATE_MSG = "NetMirror rate limited - wait a few minutes and try again";
    var RESP_TTL = 180000;
    var CAT_GAP = 150;
    var nextSlot = 0;

    function cacheGet(key, ttl) {
        try { return g.cache ? g.cache.get(key, ttl) : null; } catch (e) { return null; }
    }

    function cacheSet(key, value) {
        try { if (g.cache) g.cache.set(key, value); } catch (e) { }
    }

    function throttleCat() {
        var now = Date.now();
        var start = Math.max(now, nextSlot);
        nextSlot = start + CAT_GAP;
        var wait = start - now;
        if (wait <= 0) return Promise.resolve();
        return new Promise(function (done) { setTimeout(done, wait); });
    }

    function pooledMap(items, limit, fn) {
        var results = new Array(items.length);
        var next = 0;
        function worker() {
            if (next >= items.length) return Promise.resolve();
            var i = next++;
            return Promise.resolve()
                .then(function () { return fn(items[i], i); })
                .then(function (r) { results[i] = r; }, function () { results[i] = null; })
                .then(worker);
        }
        var workers = [];
        for (var w = 0; w < limit && w < items.length; w++) workers.push(worker());
        return Promise.all(workers).then(function () { return results; });
    }

    function defaultOtt() {
        return OTT_BY_PROVIDER[String(runtimeManifest.providerId || "netflix").toLowerCase().trim()] || "nf";
    }

    function loose(v) {
        if (v === null || v === undefined) return "";
        if (typeof v === "string") return v.trim();
        if (typeof v === "number" || typeof v === "boolean") return String(v);
        return "";
    }

    function looseInt(v) {
        var n = parseInt(loose(v), 10);
        return isNaN(n) ? 0 : n;
    }

    function fillTemplate(tmpl, id) {
        if (!tmpl || !id) return "";
        return String(tmpl).replace(ID_PLACEHOLDER, id);
    }

    function arrayOf(v) {
        return Array.isArray(v) ? v : [];
    }

    function itemUrl(ott, id) {
        return BASE_URL + "post.php?id=" + encodeURIComponent(id) + "&ott=" + ott;
    }

    function playUrl(ott, id) {
        return BASE_URL + "player.php?id=" + encodeURIComponent(id) + "&ott=" + ott;
    }

    function parseMediaUrl(url) {
        var str = String(url || "").trim();
        var ott = defaultOtt();
        if (!str) return { id: "", ott: ott };
        if (str.charAt(0) === "{") {
            try {
                var obj = JSON.parse(str);
                if (obj && obj.id) {
                    var o = String(obj.ott || "").toLowerCase();
                    return { id: String(obj.id), ott: OTTS[o] ? o : ott };
                }
            } catch (e) {}
        }
        var idMatch = str.match(/[?&]id=([^&#]+)/i);
        var ottMatch = str.match(/[?&]ott=([^&#]+)/i);
        var id = idMatch ? decodeURIComponent(idMatch[1]) : str.replace(/^https?:\/\/[^/]+/i, "").replace(/^\/+/, "");
        var found = ottMatch ? ottMatch[1].toLowerCase() : "";
        return { id: id, ott: OTTS[found] ? found : ott };
    }

    function getJson(route, ott, query) {
        var qs = [];
        var keys = Object.keys(query || {}).sort();
        for (var i = 0; i < keys.length; i++) {
            qs.push(encodeURIComponent(keys[i]) + "=" + encodeURIComponent(query[keys[i]]));
        }
        var key = "cat:" + route + "|" + (ott || "") + "|" + qs.join("&");
        var cached = cacheGet(key, RESP_TTL);
        if (cached) {
            try { return Promise.resolve(JSON.parse(cached)); } catch (e) { }
        }
        var headers = { "x-requested-with": REQUESTED_WITH, "User-Agent": API_USER_AGENT };
        if (ott) headers["ott"] = ott;
        return throttleCat().then(function () {
            return g.nettvApiBase(BASE_URL).then(function (base) {
                return fetch(base + route + (qs.length ? "?" + qs.join("&") : ""), { method: "GET", headers: headers }).then(function (res) {
                    return res.text().then(function (text) {
                        if (res.status === 429) throw new Error(RATE_MSG);
                        if (res.status !== 200) throw new Error("upstream HTTP " + res.status + " on " + route);
                        var trimmed = String(text || "").trim();
                        if (trimmed.charAt(0) !== "{") throw new Error("unexpected body on " + route);
                        var json = JSON.parse(trimmed);
                        cacheSet(key, trimmed);
                        return json;
                    });
                });
            });
        });
    }

    function fail(cb, code, e) {
        cb({ success: false, errorCode: code, message: String(e && (e.stack || e.message) || e) });
    }

    function posterCard(ott, id, poster, landscape, extra) {
        var o = {
            title: "",
            url: itemUrl(ott, id),
            posterUrl: poster || undefined,
            type: "movie",
            landscape: landscape === true
        };
        if (extra) {
            var keys = Object.keys(extra);
            for (var i = 0; i < keys.length; i++) {
                if (extra[keys[i]]) o[keys[i]] = extra[keys[i]];
            }
        }
        return new MultimediaItem(o);
    }

    function getHome(cb) {
        var ott = defaultOtt();
        getJson("main.php", ott)
            .then(function (json) {
                var wide = loose(json.imgcdn_h) || loose(json.imgcdn);
                var tall = loose(json.imgcdn_v) || wide;
                var trays = {};

                var slides = [];
                var seenSlides = {};
                var slider = arrayOf(json.slider);
                for (var s = 0; s < slider.length; s++) {
                    var sid = slider[s] ? loose(slider[s].id) : "";
                    if (!sid || seenSlides[sid]) continue;
                    seenSlides[sid] = true;
                    var slide = slider[s];
                    var heroImg = loose(slide.img) || fillTemplate(wide, sid);
                    slides.push(posterCard(ott, sid, heroImg, true, {
                        bannerUrl: heroImg,
                        logoUrl: loose(slide.namelogo),
                        description: loose(slide.desc),
                        contentRating: loose(slide.ua)
                    }));
                }
                if (slides.length > 0) trays["Featured"] = slides;

                var rows = arrayOf(json.post);
                for (var r = 0; r < rows.length; r++) {
                    var row = rows[r];
                    if (!row) continue;
                    var tmpl = loose(row.row) === "v" ? tall : wide;
                    var landscape = loose(row.row) !== "v" && ott !== "hs";
                    var ids = loose(row.ids).split(",");
                    var items = [];
                    var seen = {};
                    for (var k = 0; k < ids.length; k++) {
                        var id = ids[k].trim();
                        if (!id || seen[id]) continue;
                        seen[id] = true;
                        items.push(posterCard(ott, id, fillTemplate(tmpl, id), landscape));
                    }
                    if (items.length === 0) continue;
                    var name = loose(row.cate) || "Featured";
                    if (trays[name]) name = name + " " + (r + 1);
                    trays[name] = items;
                }

                cb({ success: true, data: trays });
            })
            .catch(function (e) {
                fail(cb, "PARSE_ERROR", e);
            });
    }

    function search(query, cb) {
        var ott = defaultOtt();
        var q = String(query || "").trim();
        if (!q) {
            cb({ success: true, data: [] });
            return;
        }
        getJson("search.php", ott, { s: q })
            .then(function (json) {
                var tmpl = loose(json.imgcdn);
                var landscape = ott !== "hs" && tmpl.indexOf("/v/") === -1;
                var items = [];
                var list = arrayOf(json.searchResult);
                for (var i = 0; i < list.length; i++) {
                    var id = list[i] ? loose(list[i].id) : "";
                    if (!id) continue;
                    items.push(new MultimediaItem({
                        title: loose(list[i].t) || "Untitled",
                        url: itemUrl(ott, id),
                        posterUrl: fillTemplate(tmpl, id) || undefined,
                        type: "movie",
                        landscape: landscape
                    }));
                }
                cb({ success: true, data: items });
            })
            .catch(function (e) {
                fail(cb, "PARSE_ERROR", e);
            });
    }

    function parseSeasonLabel(raw, index) {
        var label = loose(raw);
        var m = label.match(/^(.*?)\s*\((\d+)\s*EP\)\s*$/);
        if (m) label = m[1].trim();
        var n = label.match(/(\d+)/);
        return { label: label, number: n ? parseInt(n[1], 10) : index + 1 };
    }

    function episodeRuntime(info) {
        var list = arrayOf(info);
        if (list.length === 0) return undefined;
        var last = loose(list[list.length - 1]).toLowerCase();
        if (!last || !/^(\d+h\s*)?(\d+m)?$/.test(last)) return undefined;
        var h = last.match(/(\d+)\s*h/);
        var m = last.match(/(\d+)\s*m/);
        var total = (h ? parseInt(h[1], 10) * 60 : 0) + (m ? parseInt(m[1], 10) : 0);
        return total > 0 ? total : undefined;
    }

    function parseRuntimeMinutes(str) {
        return episodeRuntime([str]);
    }

    function buildEpisodes(json, ott, season, stillTmpl) {
        var out = [];
        var list = arrayOf(json.episodes);
        for (var i = 0; i < list.length; i++) {
            var e = list[i];
            if (!e || typeof e !== "object") continue;
            var id = loose(e.id);
            if (!id) continue;
            var num = looseInt(e.ep) || (i + 1);
            var title = loose(e.t);
            out.push(new Episode({
                name: title || ("Episode " + num),
                url: playUrl(ott, id),
                season: season,
                episode: num,
                runtime: episodeRuntime(e.info),
                description: loose(e.ep_desc) || undefined,
                posterUrl: fillTemplate(stillTmpl, id) || undefined
            }));
        }
        return out;
    }

    function nextPageOf(json) {
        return looseInt(json.nextPageShow) === 1 ? looseInt(json.nextPage) : 0;
    }

    function fetchSeasonPages(ott, seasonId, season, stillTmpl, startPage, acc) {
        if (!startPage || startPage > MAX_EPISODE_PAGES) return Promise.resolve(acc);
        return getJson("episodes.php", ott, { id: seasonId, page: String(startPage) })
            .then(function (json) {
                var merged = acc.concat(buildEpisodes(json, ott, season, stillTmpl));
                return fetchSeasonPages(ott, seasonId, season, stillTmpl, nextPageOf(json), merged);
            })
            .then(null, function () {
                return acc;
            });
    }

    function parseCast(moreDetails) {
        var out = [];
        var list = arrayOf(moreDetails);
        for (var i = 0; i < list.length; i++) {
            var md = list[i];
            if (!md || loose(md.k).toLowerCase() !== "cast") continue;
            var names = loose(md.v).split(",");
            for (var j = 0; j < names.length; j++) {
                var name = names[j].trim();
                if (name) out.push(new Actor({ name: name }));
            }
            break;
        }
        return out;
    }

    function imdbScore(moreDetails) {
        var list = arrayOf(moreDetails);
        for (var i = 0; i < list.length; i++) {
            var md = list[i];
            if (!md || loose(md.k).toLowerCase().indexOf("imdb rating") === -1) continue;
            var m = loose(md.v).match(/[\d.]+/);
            if (m) {
                var n = parseFloat(m[0]);
                if (!isNaN(n) && n > 0) return n;
            }
        }
        return undefined;
    }

    function load(url, cb) {
        var media = parseMediaUrl(url);
        var ott = media.ott;
        if (!media.id) {
            cb({ success: false, errorCode: "LOAD_ERROR", message: "Invalid or missing media id: " + String(url) });
            return;
        }

        var json;
        var kind;
        var stillTmpl;
        var mainId;

        getJson("post.php", ott, { id: media.id })
            .then(function (res) {
                json = res;
                var type = loose(json.type);
                if (type !== "m" && type !== "t") throw new Error("title not found: " + ott + "/" + media.id);
                kind = type === "t" ? "series" : "movie";
                stillTmpl = loose(json.ep_poster);
                mainId = loose(json.main_id) || media.id;

                if (kind === "movie") {
                    return [new Episode({
                        name: loose(json.title) || "Untitled",
                        url: playUrl(ott, mainId),
                        season: 0,
                        episode: 0,
                        runtime: parseRuntimeMinutes(json.runtime),
                        description: loose(json.desc) || undefined,
                        posterUrl: fillTemplate(loose(json.morelike_poster), mainId) || undefined
                    })];
                }

                var seasons = [];
                var selectedId = "";
                var rawSeasons = arrayOf(json.season);
                for (var i = 0; i < rawSeasons.length; i++) {
                    var s = rawSeasons[i];
                    var sid = s ? loose(s.id) : "";
                    if (!sid) continue;
                    var parsed = parseSeasonLabel(s.s, i);
                    seasons.push({ id: sid, number: parsed.number });
                    if (s.selected === true && !selectedId) selectedId = sid;
                }
                if (!selectedId && seasons.length > 0) selectedId = seasons[0].id;

                var selected = null;
                for (var k = 0; k < seasons.length; k++) if (seasons[k].id === selectedId) selected = seasons[k];

                var jobs = [];
                if (selected) {
                    var first = buildEpisodes(json, ott, selected.number, stillTmpl);
                    jobs.push(fetchSeasonPages(ott, selected.id, selected.number, stillTmpl, nextPageOf(json), first));
                } else {
                    jobs.push(Promise.resolve(buildEpisodes(json, ott, 1, stillTmpl)));
                }
                for (var m = 0; m < seasons.length; m++) {
                    if (seasons[m].id === selectedId) continue;
                    jobs.push(fetchSeasonPages(ott, seasons[m].id, seasons[m].number, stillTmpl, 1, []));
                }
                return Promise.all(jobs).then(function (groups) {
                    var all = [];
                    for (var g2 = 0; g2 < groups.length; g2++) all = all.concat(groups[g2]);
                    all.sort(function (a, b) { return (a.season - b.season) || (a.episode - b.episode); });
                    return all;
                });
            })
            .then(function (episodes) {
                var morelike = loose(json.morelike_poster);
                var recommendations = [];
                var suggest = arrayOf(json.suggest);
                for (var i = 0; i < suggest.length; i++) {
                    var sid = suggest[i] ? loose(suggest[i].id) : "";
                    if (!sid) continue;
                    recommendations.push(new MultimediaItem({
                        title: "",
                        url: itemUrl(ott, sid),
                        posterUrl: fillTemplate(morelike, sid) || undefined,
                        type: "movie"
                    }));
                }

                var cast = parseCast(json.moredetails);
                var year = looseInt(json.year);
                var duration = parseRuntimeMinutes(json.runtime);
                var score = imdbScore(json.moredetails);
                var poster = fillTemplate(morelike, mainId) || fillTemplate(loose(json.main_poster), mainId);

                cb({
                    success: true,
                    data: new MultimediaItem({
                        title: loose(json.title) || "Untitled",
                        url: itemUrl(ott, mainId),
                        posterUrl: poster || undefined,
                        bannerUrl: fillTemplate(loose(json.main_poster), mainId) || undefined,
                        description: loose(json.desc) || undefined,
                        type: kind,
                        year: year > 0 ? year : undefined,
                        score: score,
                        duration: kind === "movie" && duration ? duration : undefined,
                        status: kind === "series" ? "ongoing" : "completed",
                        contentRating: loose(json.ua) || undefined,
                        cast: cast.length > 0 ? cast : undefined,
                        recommendations: recommendations.length > 0 ? recommendations : undefined,
                        episodes: episodes
                    })
                });
            })
            .catch(function (e) {
                fail(cb, "LOAD_ERROR", e);
            });
    }

    function titles(arg, cb) {
        var ids;
        try { ids = JSON.parse(arg); } catch (e) { ids = []; }
        if (!Array.isArray(ids) || ids.length === 0) {
            cb({ success: true, data: {}, types: {} });
            return;
        }
        var ott = defaultOtt();
        pooledMap(ids, 4, function (rawId) {
            var id = String(rawId);
            return getJson("post.php", ott, { id: id })
                .then(function (json) {
                    var type = loose(json.type);
                    return { id: id, title: loose(json.title), kind: type === "t" ? "series" : type === "m" ? "movie" : "" };
                })
                .then(null, function () {
                    return { id: id, title: "", kind: "" };
                });
        })
            .then(function (rows) {
                var out = {};
                var types = {};
                for (var i = 0; i < rows.length; i++) {
                    if (rows[i].title) out[rows[i].id] = rows[i].title;
                    if (rows[i].kind) types[rows[i].id] = rows[i].kind;
                }
                cb({ success: true, data: out, types: types });
            })
            .catch(function (e) {
                fail(cb, "TITLE_ERROR", e);
            });
    }

    g.getHome = getHome;
    g.search = search;
    g.load = load;
    g.titles = titles;
    if (typeof module !== "undefined" && module.exports) {
        module.exports = { getHome: getHome, search: search, load: load, titles: titles };
    }
})();
