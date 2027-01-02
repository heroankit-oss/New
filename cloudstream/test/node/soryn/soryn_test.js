'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.resolve(__dirname, '..', '..', '..');
const shimDir = path.join(root, 'shared/src/soryn/main/assets/shim');
const assetDir = path.join(root, 'soryn/src/main/assets/core');
const commonDir = path.join(root, 'shared/assets/shim');
const SHIMS = [['shim-common.js', commonDir], ['contract-soryn.js', shimDir]].map(([f, d]) => [f, fs.readFileSync(path.join(d, f), 'utf8')]);
const source = JSON.parse(fs.readFileSync(path.join(assetDir, 'source.json'), 'utf8'));

const TPL = 'https://imgcdn.kim/poster/341/------------------.jpg';
const HOME = { imgcdn_h: TPL, imgcdn_v: 'https://imgcdn.kim/poster/v/------------------.jpg', slider: [{ id: '900', img: 'https://imgcdn.kim/poster/h/900.jpg', namelogo: 'https://imgcdn.kim/logo/900.png', desc: 'Hero plot', ua: 'U/A 16+' }], post: [{ ids: '111,222', cate: 'Trending', row: 'h' }, { ids: '333', cate: 'Top 10', row: 'v' }] };
const POST_MOVIE = { status: 'ok', type: 'm', main_id: '111', title: ' Movie X ', desc: 'plot', year: '2020', runtime: '1h 40m', ua: 'U/A 13+', main_poster: 'https://imgcdn.kim/poster/h/------------------.jpg', morelike_poster: TPL, ep_poster: '', moredetails: [{ k: 'Cast', v: 'A, B' }, { k: 'IMDb Rating', v: '7.5' }], suggest: [{ id: '333' }], episodes: [null] };
const POST_SERIES = { status: 'ok', type: 't', main_id: '222', title: 'Show Y', desc: 'plot', year: '2021', main_poster: 'https://imgcdn.kim/poster/h/------------------.jpg', morelike_poster: TPL, ep_poster: 'https://imgcdn.kim/epimg/150/------------------.jpg', season: [{ s: 'Season 1 (3 EP)', id: '91' }, { s: 'Season 2 (1 EP)', id: '92', selected: true }], episodes: [{ id: '601', t: 'Opener', ep: '1', ep_desc: 'd', info: ['E1', 'S2', '45m'] }], nextPageShow: 1, nextPage: 2 };
const SEASON_PAGES = {
  '92:2': { episodes: [{ id: '602', t: 'Two', ep: '2', info: ['E2', 'S2', '44m'] }], nextPageShow: 0, nextPage: 0 },
  '91:1': { episodes: [{ id: '501', t: 'Pilot', ep: '1', info: ['E1', 'S1', '45m'] }, { id: '502', t: 'Next', ep: '2', info: ['E2', 'S1', '40m'] }], nextPageShow: 0, nextPage: 0 }
};
const TOKEN = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa::bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb::1790701931::ni';

function respond(url, headers, state, method) {
  const q = (name) => { const m = url.match(new RegExp('[?&]' + name + '=([^&#]*)')); return m ? decodeURIComponent(m[1]) : ''; };
  if (/checknewtv\.php/.test(url)) return { status: 200, body: JSON.stringify({ token_hash: Buffer.from('https://tv.imgcdn.kim').toString('base64'), doms: 'false', var: '1.0' }) };
  if (/\/play\.php/.test(url)) {
    if (!state.web) return { status: 404, body: '{}' };
    return { status: 200, body: JSON.stringify({ h: 'webtoken1234567890123456789012' }) };
  }
  if (/\/playlist\.php/.test(url)) {
    if (!state.web) return { status: 404, body: '{}' };
    state.lastWebHeaders = headers;
    if (state.web403) return { status: 403, body: '' };
    if (state.webWwwOnly && url.indexOf('//www.') === -1) return { status: 403, body: '' };
    return { status: 200, body: JSON.stringify({ sources: [{ file: '/hls/abc/111.m3u8', label: '1080p' }, { file: '//cdn.example/sub.m3u8', label: 'Low HD' }], tracks: [{ kind: 'captions', label: 'English', file: '/subs/en.vtt' }] }) };
  }
  if (/\.m3u8/i.test(url)) {
    if (!state.web) return { status: 200, body: '#EXTM3U' };
    return { status: 200, body: state.m3u8Html ? '<html>cf challenge</html>' : '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nseg1.ts' };
  }
  if (/otp\.php/.test(url)) {
    state.otp = (state.otp || 0) + 1;
    if (state.guestFail) return { status: 200, body: JSON.stringify({ status: 'error', error_msg: 'no guest tokens' }) };
    return { status: 200, body: JSON.stringify(headers.otp === '111111' ? { status: 'ok', usertoken: state.freshToken || TOKEN } : { status: 'error', error_msg: 'bad' }) };
  }
  if (/main\.php/.test(url)) return { status: 200, body: JSON.stringify(HOME) };
  if (/search\.php/.test(url)) return { status: 200, body: JSON.stringify(q('s') === 'none' ? { imgcdn: TPL, searchResult: 'No Result Found!' } : { imgcdn: TPL, searchResult: [{ id: '777', t: 'Found' }] }) };
  if (/post\.php/.test(url)) {
    const id = q('id');
    if (id === '222') return { status: 200, body: JSON.stringify(POST_SERIES) };
    if (id === '404') return { status: 200, body: JSON.stringify({ status: 'ok', title: null, type: null }) };
    return { status: 200, body: JSON.stringify(Object.assign({}, POST_MOVIE, { title: id === '333' ? 'Third' : POST_MOVIE.title })) };
  }
  if (/episodes\.php/.test(url)) return { status: 200, body: JSON.stringify(SEASON_PAGES[q('id') + ':' + q('page')] || { episodes: [] }) };
  if (/player\.php/.test(url)) {
    state.player++;
    if (state.abuse) return { status: 200, body: JSON.stringify({ status: 'ok', video_link: 'https://tv.imgcdn.kim/newtv/hls/nf/ABUSEWARNING.m3u8?in=abc::def::1790701931::ni', referer: 'https://net52.cc', msg: 'dont abuse our api' }) };
    if (state.mismatch && state.player === 1) return { status: 200, body: JSON.stringify({ status: 'ok', video_link: 'https://tv.imgcdn.kim/newtv/hls/nf/999.m3u8?in=abc::def::1790701931::ni', referer: 'https://net52.cc' }) };
    const good = !state.expired && (headers.usertoken === TOKEN || (state.customToken && headers.usertoken === state.customToken) || (state.freshToken && headers.usertoken === state.freshToken));
    return { status: 200, body: JSON.stringify(good ? { status: 'ok', video_link: 'https://tv.imgcdn.kim/newtv/hls/' + headers.ott + '/' + q('id') + '.m3u8?in=abc::def::1790701931::ni::t', referer: 'https://net52.cc' } : { status: 'otp', video_link: 'https://tv.imgcdn.kim/newtv/hls/nf/' + q('id') + '.m3u8' }) };
  }
  return { status: 404, body: '{}' };
}

function run(file, variant, fn, arg, cache, state, manifestExtra) {
  state = state || { player: 0 };
  return new Promise((resolve) => {
    const queue = [];
    let inflight = 0, finished = false, result = null;
    const timers = new Map();
    const manifest = Object.assign({}, source.config, variant.config, { id: variant.id, baseUrl: source.baseUrl }, manifestExtra || {});
    const calls = [];
    const host = {
      meta: () => JSON.stringify({ id: variant.id }),
      settings: () => JSON.stringify({ manifest, cache: cache || {} }),
      fetch: (id, url, method, headersJson, body, hasBody, follow) => {
        calls.push(url);
        const hdrs = JSON.parse(headersJson);
        inflight++;
        const r = respond(url, hdrs, state, method);
        queue.push(() => {
          inflight--;
          const b = Buffer.from(r.body, 'utf8');
          ctx.__onFetch(id, JSON.stringify({ status: r.status, statusText: '', url, headers: r.headers || {}, b64: b.toString('base64'), charset: 'utf-8', truncated: false }));
        });
      },
      decode: (b64) => Buffer.from(b64, 'base64').toString('utf8'),
      encodeUtf8: (s) => Buffer.from(s, 'utf8').toString('base64'),
      arrayBuffer: () => { throw new Error('force JS fallback'); },
      timer: (id, ms) => { timers.set(id, Date.now() + ms); queue.push(() => {}); },
      clearTimer: (id) => timers.delete(id),
      done: (json) => { if (!finished) { finished = true; result = json; } },
    };
    const ctx = vm.createContext({ Host: host });
    vm.runInContext('delete this.Promise', ctx);
    for (const [n, c] of SHIMS) vm.runInContext(c, ctx, { filename: n });
    vm.runInContext('delete this.Host', ctx);
    vm.runInContext('(function(){\n' + fs.readFileSync(path.join(assetDir, file), 'utf8') + '\n}).call(this);', ctx, { filename: file });
    ctx.__call('run', JSON.stringify({ fn, arg: arg === undefined ? null : arg }));
    const t0 = Date.now();
    (function pump() {
      ctx.__drainMicrotasks();
      while (queue.length) { queue.shift()(); ctx.__drainMicrotasks(); }
      for (const [id, at] of [...timers]) if (at <= Date.now()) { timers.delete(id); ctx.__onTimer(id); ctx.__drainMicrotasks(); }
      if (finished || Date.now() - t0 > 5000 || (!queue.length && !inflight && !timers.size)) {
        return resolve({ result: result && JSON.parse(result), calls });
      }
      setTimeout(pump, 1);
    })();
  });
}

(async () => {
  const nf = source.variants.find(v => v.id === 'netflix');
  const hs = source.variants.find(v => v.id === 'hotstar');

  let r = await run('catalog.js', nf, 'getHome');
  assert(r.result && r.result.res.success, 'getHome failed: ' + JSON.stringify(r.result));
  const home = r.result.res.data;
  assert(home.Featured.length === 1 && home.Trending.length === 2 && home['Top 10'].length === 1, 'home rows');
  assert(/\/poster\/v\/333\.jpg$/.test(home['Top 10'][0].posterUrl), 'tall template for v rows');
  assert(/post\.php\?id=111&ott=nf$/.test(home.Trending[0].url), 'item url');
  assert(home.Featured[0].posterUrl === 'https://imgcdn.kim/poster/h/900.jpg' && home.Featured[0].landscape === true, 'hero landscape img');
  assert(home.Featured[0].logoUrl && home.Featured[0].description === 'Hero plot' && home.Featured[0].contentRating === 'U/A 16+', 'hero meta');
  assert(home.Trending[0].landscape === true && home['Top 10'][0].landscape === false, 'row orientation');

  r = await run('catalog.js', nf, 'search', 'found');
  assert(r.result.res.success && r.result.res.data[0].title === 'Found', 'search');
  r = await run('catalog.js', nf, 'search', 'none');
  assert(r.result.res.success && r.result.res.data.length === 0, 'search miss string');

  r = await run('catalog.js', nf, 'load', 'https://tv.imgcdn.kim/newtv/post.php?id=111&ott=nf');
  const movie = r.result.res.data;
  assert(r.result.res.success && movie.type === 'movie' && movie.episodes.length === 1, 'load movie');
  assert(movie.title === 'Movie X' && movie.duration === 100 && movie.score === 7.5, 'movie meta');
  assert(movie.cast.length === 2 && movie.recommendations.length === 1, 'cast/recs');
  assert(/player\.php\?id=111&ott=nf$/.test(movie.episodes[0].url), 'movie play url');

  r = await run('catalog.js', nf, 'load', 'https://tv.imgcdn.kim/newtv/post.php?id=222&ott=nf');
  const series = r.result.res.data;
  assert(r.result.res.success && series.type === 'series' && series.episodes.length === 4, 'load series: ' + JSON.stringify(r.result));
  assert(series.episodes[0].season === 1 && series.episodes[3].season === 2 && series.episodes[3].episode === 2, 'season ordering');
  assert(series.episodes[0].runtime === 45, 'episode runtime');

  r = await run('catalog.js', nf, 'load', 'https://tv.imgcdn.kim/newtv/post.php?id=404&ott=nf');
  assert(r.result.res.success === false, 'unknown title fails');

  let state = { player: 0 };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=pv', undefined, state);
  assert(r.result.res.success && r.result.res.data[0].type === 'hls' && /hls\/pv\/111\.m3u8\?in=/.test(r.result.res.data[0].url), 'stream ok');
  assert(r.result.res.data[0].headers.Referer === 'https://net52.cc', 'stream referer');
  assert(r.result.cache.newtv_usertoken && r.result.cache.newtv_usertoken.v === TOKEN, 'token cached');

  state = { player: 0 };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', { newtv_usertoken: { v: 'stale', t: Date.now() } }, state);
  assert(r.result.res.success && state.player === 1 && state.otp === 1, 'unreadable cached token refreshes upfront: ' + JSON.stringify(r.result));

  state = { player: 0, otp: 0, freshToken: 'cccccccc::dddddddd::' + (Math.floor(Date.now() / 1000) + 7200) + '::ni' };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', { newtv_usertoken: { v: state.freshToken, t: Date.now() } }, state);
  assert(r.result.res.success && state.player === 1 && state.otp === 0, 'valid cached token with future expiry is reused: ' + JSON.stringify(r.result));

  state = { player: 0, expired: true };
  r = await run('stream.js', hs, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=hs', undefined, state);
  assert(r.result.res.success === false && r.result.res.errorCode === 'STREAM_ERROR', 'stream failure surfaces as errorCode');

  state = { player: 0, abuse: true };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state);
  assert(r.result.res.success === false, 'abuse decoy is not surfaced: ' + JSON.stringify(r.result));
  assert(/abuse/i.test(r.result.res.message || ''), 'abuse message surfaced: ' + JSON.stringify(r.result.res));
  assert(state.player === 2, 'abuse triggers one fresh-token retry');

  state = { player: 0, mismatch: true };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state);
  assert(r.result.res.success && /hls\/nf\/111\.m3u8/.test(r.result.res.data[0].url), 'mismatched link retried and replaced: ' + JSON.stringify(r.result));
  assert(state.player === 2, 'mismatch triggers one fresh-token retry');

  state = { player: 0, customToken: 'mytoken::personal::1790701931::ni' };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { personalToken: 'mytoken::personal::1790701931::ni', lanes: { public: false } });
  assert(r.result.res.success && /hls\/nf\/111\.m3u8/.test(r.result.res.data[0].url), 'personal token flow works: ' + JSON.stringify(r.result));
  assert(r.result.res.data[0].name === 'NetMirror Personal (TV)', 'tv lane tag: ' + r.result.res.data[0].name);
  assert(!r.calls.some(u => /otp\.php/.test(u)), 'personal token skips OTP');

  state = { player: 0, otp: 0 };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { personalToken: 'expired::token::111::ni' });
  assert(r.result.res.success && /hls\/nf\/111\.m3u8/.test(r.result.res.data[0].url), 'expired personal token falls back to guest: ' + JSON.stringify(r.result.res));
  assert(r.result.res.data[0].name === 'NetMirror Personal (Public)', 'public lane tag: ' + r.result.res.data[0].name);
  assert(state.otp === 1, 'guest OTP fetched after personal failed');

  state = { player: 0, otp: 0, guestFail: true, customToken: 'mytoken::personal::1790701931::ni' };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { personalToken: 'mytoken::personal::1790701931::ni' });
  assert(r.result.res.success && /hls\/nf\/111\.m3u8/.test(r.result.res.data[0].url), 'public fail falls back to tv personal: ' + JSON.stringify(r.result.res));
  assert(r.result.res.data[0].name === 'NetMirror Personal (TV)', 'tv tag after public fail: ' + r.result.res.data[0].name);
  assert(state.otp === 1, 'public lane attempted before tv');

  state = { player: 0 };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { lanes: { public: false, tv: false, web: false } });
  assert(r.result.res.success === false && /All playback lanes are disabled/.test(r.result.res.message || ''), 'all lanes disabled error: ' + JSON.stringify(r.result.res));

  state = { player: 0, guestFail: true };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { personalToken: 'expired::token::111::ni' });
  assert(r.result.res.success === false && /All lanes failed/.test(r.result.res.message || '') && /Personal token expired/.test(r.result.res.message || ''), 'both lanes fail message: ' + JSON.stringify(r.result.res));

  state = { player: 0, web: true };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { webDomain: 'net90.cc', webCookie: JSON.stringify([{ name: 'user_token', value: 'abc' }, { name: 'cf_clearance', value: 'xyz' }]), webUa: 'KiwiUA/1.0', lanes: { public: false, tv: false } });
  assert(r.result.res.success, 'web session flow works: ' + JSON.stringify(r.result.res));
  assert(r.result.res.data[0].name === 'NetMirror Personal (Web)', 'web lane tag: ' + r.result.res.data[0].name);
  assert(String(state.lastWebHeaders.cookie) === 'user_token=abc; cf_clearance=xyz', 'cookie-editor JSON export converted: ' + state.lastWebHeaders.cookie);
  assert(state.lastWebHeaders['user-agent'] === 'KiwiUA/1.0', 'custom web UA sent: ' + state.lastWebHeaders['user-agent']);

  state = { player: 0, otp: 0, web: true, m3u8Html: true };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { webDomain: 'net11.cc', webCookie: 'user_token=abc' });
  assert(r.result.res.success && /hls\/nf\/111\.m3u8/.test(r.result.res.data[0].url), 'blocked m3u8 preflight falls back to public lane: ' + JSON.stringify(r.result.res));
  assert(state.player === 1, 'preflight failure used public player once');

  state = { player: 0, web: true };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { webDomain: 'net90.cc', webCookie: JSON.stringify([{ name: 'user_token', value: 'abc' }, { name: 'cf_clearance', value: 'xyz' }]), webUa: 'KiwiUA/1.0', lanes: { public: false, tv: false } });
  assert(r.result.res.success, 'web session flow works: ' + JSON.stringify(r.result.res));
  assert(state.player === 0, 'web flow skips NewTV player');
  const ws = r.result.res.data[0];
  assert(r.result.res.data[0].name === 'NetMirror Personal (Web)', 'web lane tag: ' + r.result.res.data[0].name);
  assert(/net90\.cc\/hls\/abc\/111\.m3u8/.test(ws.url), 'web stream url: ' + ws.url);
  assert(ws.quality === '1080p', 'web quality from label: ' + ws.quality);
  assert(ws.subtitles.length === 1 && /subscdn\.top\/subs\/en\.vtt/.test(ws.subtitles[0].url), 'web subtitles: ' + JSON.stringify(ws.subtitles));
  assert(r.calls.some(u => /\/play\.php/.test(u)), 'play.php called');
  assert(r.calls.some(u => /\/playlist\.php\?id=111&.*h=webtoken/.test(u)), 'playlist called with h token: ' + JSON.stringify(r.calls));
  assert(String((state.lastWebHeaders || {}).cookie || '').includes('user_token=abc'), 'cookies sent on playlist call');
  assert(String(ws.headers.Cookie || '').indexOf('user_token=abc') !== -1, 'cookies attached to link for player: ' + JSON.stringify(ws.headers));
  assert(ws.headers['User-Agent'] === 'KiwiUA/1.0', 'UA attached to link for player');
  assert(ws.subtitles.length === 1 && /subscdn\.top\/subs\/en\.vtt/.test(ws.subtitles[0].url), 'web subtitles: ' + JSON.stringify(ws.subtitles));
  assert(r.calls.some(u => /\/play\.php/.test(u)), 'play.php called');
  assert(r.calls.some(u => /\/playlist\.php\?id=111&.*h=webtoken/.test(u)), 'playlist called with h token: ' + JSON.stringify(r.calls));
  assert(String((state.lastWebHeaders || {}).cookie || '').includes('user_token=abc'), 'cookies sent on playlist call');

  state = { player: 0, otp: 0, web: true, web403: true };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { webDomain: 'net90.cc', webCookie: 'user_token=abc' });
  assert(r.result.res.success && /hls\/nf\/111\.m3u8/.test(r.result.res.data[0].url), 'web fail falls back to public guest: ' + JSON.stringify(r.result.res));
  assert(state.player === 1, 'fallback used NewTV player once');

  state = { player: 0, otp: 0, web: true, web403: true, customToken: 'mytoken::personal::1790701931::ni' };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { webDomain: 'net90.cc', webCookie: 'user_token=abc', personalToken: 'mytoken::personal::1790701931::ni', lanes: { public: false } });
  assert(r.result.res.success && /hls\/nf\/111\.m3u8/.test(r.result.res.data[0].url), 'web fail falls back to personal token: ' + JSON.stringify(r.result.res));
  assert(r.result.res.data[0].name === 'NetMirror Personal (TV)', 'tv tag after web fail: ' + r.result.res.data[0].name);
  assert(state.otp === 0, 'guest OTP not needed when personal works');

  state = { player: 0, web: true, web403: true };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { webDomain: 'net90.cc', webCookie: 'user_token=abc', lanes: { public: false, tv: false } });
  assert(r.result.res.success === false && /All lanes failed/.test(r.result.res.message || ''), 'web-only lane failure surfaces: ' + JSON.stringify(r.result.res));

  state = { player: 0, otp: 0, web: true, webWwwOnly: true };
  r = await run('stream.js', nf, 'loadStreams', 'https://tv.imgcdn.kim/newtv/player.php?id=111&ott=nf', undefined, state, { webDomain: 'net11.cc', webCookie: 'user_token=abc', lanes: { public: false, tv: false } });
  assert(r.result.cache && r.result.cache.web_base && r.result.cache.web_base.v === 'https://www.net11.cc', 'working base remembered: ' + JSON.stringify(r.result.cache));

  r = await run('catalog.js', nf, 'titles', JSON.stringify(['111', '333']));
  assert(r.result.res.success && r.result.res.data['111'] === 'Movie X' && r.result.res.data['333'] === 'Third', 'titles: ' + JSON.stringify(r.result));
  assert(r.result.res.types['111'] === 'movie', 'movie type');
  r = await run('catalog.js', nf, 'titles', JSON.stringify(['222']));
  assert(r.result.res.types['222'] === 'series', 'series type: ' + JSON.stringify(r.result));

  r = await run('catalog.js', nf, 'titles', '[]');
  assert(r.result.res.success && Object.keys(r.result.res.data).length === 0 && r.calls.length === 0, 'empty batch makes no requests');

  const bad = await run('catalog.js', nf, 'nope');
  assert(bad.result.res.success === false, 'unknown fn fails cleanly');

  let homeCached = await run('catalog.js', nf, 'getHome');
  homeCached = await run('catalog.js', nf, 'getHome', undefined, homeCached.result.cache);
  assert(homeCached.calls.length === 0, 'home served from cache: ' + JSON.stringify(homeCached.calls));

  let loaded = await run('catalog.js', nf, 'load', 'https://tv.imgcdn.kim/newtv/post.php?id=111&ott=nf');
  const cached = await run('catalog.js', nf, 'titles', JSON.stringify(['111']), loaded.result.cache);
  assert(cached.result.res.success && cached.result.res.data['111'] === 'Movie X', 'titles value ok');
  assert(cached.calls.length === 0, 'titles reuse cached post: ' + JSON.stringify(cached.calls));

  console.log('soryn shim OK');
})().catch(e => { console.error(e); process.exit(1); });
