# **NetMirror Personal** (CloudStream Extension)

__Live repo URL (CloudStream me yehi add karo):__ `https://raw.githubusercontent.com/heroankit-oss/New/builds/repo.json`

Ye ek **personal CloudStream extension** hai. Original Eclipsia collection me se sirf **NetMirror** rakha gaya hai — baaki sab extensions (Eclipsia, Eclipsia Anime, BDIX, Archive, Playz/LiveSports) delete kar diye gaye hain. Naam aur internal ID badal kar **`NetMirror Personal` / `netmirror_personal`** kiya gaya hai, taki ye public/mass NetMirror build se alag rahe aur dono ek hi app me saath install aur chal saken.

## Andar kya hai

Ek hi plugin, teen catalogs (NetMirror app ke teen sections):

| Catalog | Kya deta hai |
|---|---|
| **Netflix** | Movies + series (Netflix section) |
| **Prime Video** | Movies + series (Prime section) |
| **Disney+ Hotstar** | Movies + series (Hotstar section) |

- Streams HLS (m3u8) hain; koi WebView/Cloudflare code nahi hai.
- **Abuse protection (v13+):** API base har session me `checknewtv.php` se auto-resolve hota hai (NetMirror domain rotation handle karta hai), player requests throttle hoti hain, aur agar server "abuse warning" wala decoy video bheje to extension use play karne ke bajaye clean error dikhata hai aur naye token ke saath ek retry karta hai. "Too many requests" / 429 responses bhi clean message ke saath handle hote hain.
- **Catalog cache + throttle (v14):** browse/search/detail responses 3 min ke liye cache hote hain (repeat navigation par zero requests), saari catalog requests ke beech 150ms gap, aur title-resolution batch max 4 parallel requests - rate limit lagne ka main khatra khatam.
- **Personal token (v14):** Extension settings → Personal access → Personal token me apna usertoken paste karo (NetMirror app me apne number se login karke milta hai). Set karne par player requests aapke dedicated token se jaati hain - shared guest OTP pool ke aggregate abuse se alag. Khali chhod kar save karo to guest flow wapas.
- **Web session mode (v15):** Settings → Personal access → Web session cookies me site ke cookies paste karo (`user_token`, `cf_clearance`, `t_hash_p` - browser me site kholo, Cloudflare check pass karo, login karo, capture app se cookies copy karo). Set karne par playback site ke native flow (play.php → playlist.php → HLS + subtitles) se aapke **logged-in session** se chalta hai, aur Cloudflare challenge aane par phone me app ka built-in WebView verify popup khud solve karta hai. Fail hone par purana NewTV flow automatically use hota hai. Web domain badla ho to "Web domain" card me naya domain likh do.
- **Settings crash fix (v16):** Kuch CloudStream builds extension settings ko background thread se kholte the jisse `CalledFromWrongThreadException` se crash hota tha (Safe mode). Ab settings hamesha main/UI thread par khulti hain.
- **v17:** Settings open karne par koi bhi error ho to screen par Toast message dikhega (diagnostics) - crash screen ke bina bhi error ka reason pata chalega.
- **v18 fix:** "The specified child already has a parent" settings crash - v15 ke do naye cards ek hi subtitle text share kar rahe the; ab alag texts hain. Settings ab poore tarike se khulengi.
- **v19 failover chain:** Poora automatic fallback - Web session fail → Personal token lane → Guest (OTP 111111) lane. Personal token expire ho jaye to ab automatically guest lane chalti hai (pehle error aata tha). Playback teeno lanes me se jo bhi chal sake wo chalti hai.
- **v20 lane toggles:** Settings → Playback lanes me teeno lanes (Public guest / TV personal / Web session) ki alag-alag on/off toggles - kisi bhi lane ko disable karke baaki ka test kar sakte ho. Order: Public → TV → Web. Player me ab source naam se dikhta hai kaun si lane chali ("NetMirror Personal (Public/TV/Web)").
- **v21 web setup easy:** Cookie-Editor ka JSON export seedha paste kar sakte ho (extension khud header line bana lega). Naya "Web user-agent" card - Cloudflare cf_clearance browser se bandha hota hai, 403 aaye to apne browser ka UA paste karo.
- **v22 web lane fix (critical):** Web lane ke URLs me https:// scheme miss tha (v15 se) - is wajah se web lane kabhi chali hi nahi thi. Ab https:// automatic hai, aur agar domain www ke bina bhi dala ho to site www par ho to extension khud www variant try karta hai (working host 14 din yaad rehta hai).
- **v23 playback fix:** Player ke HLS requests me ab bhi web cookies + user-agent + referer jaate hain (3002 manifest error ka fix). Pre-flight check: extension pehle m3u8 verify karta hai - CF block kare to link dene se pehle hi next lane par fallback (dead player ki jagah video chalegi).
- **v24 smart token refresh:** Guest token ab expiry-aware hai - token ke andar ka expiry dekh kar 10 minute pehle hi naya token fetch ho jata hai (kabhi expire hua dikhega hi nahi). Settings me personal token ka expiry time bhi dikhne laga ("expires 02 Jan, 18:30").
- Extension ki settings me: catalogs on/off, short names (`Netflix` / `Prime Video` / `Disney+ Hotstar`), home rows hide/reorder, poster labels.

## Apni repo host karke install karo (recommended)

> **Note:** Ye folder (`cloudstream/`) ke **andar ki saari files** — `settings.gradle.kts`, `soryn/`, `shared/`, `tools/`, workflows — aapke repo ke **root** par honi chahiye (CI paths root-relative hain). Sirf isi folder ko repo bana kar push kar do.

1. Ye repo apne **GitHub** ya **Codeberg** account me push karo (`main` branch).
2. Push karte hi CI khud build karega — plugin `.cs3`, `plugins.json`, `repo.json`, icons aur `versions.json` **`builds` branch** me publish ho jayenge.
3. Pages enable karo:
   - **Codeberg:** Settings → Pages → Branch: `builds`, folder: `/ (root)`.
   - **GitHub:** Settings → Pages → Source: *Deploy from a branch* → Branch: `builds`, folder: `/ (root)`.
4. Ab ye URL CloudStream me add karo (Settings → Extensions → Add repository):
   - Codeberg: `https://<USERNAME>.codeberg.page/<REPO>/repo.json`
   - GitHub: `https://<USERNAME>.github.io/<REPO>/repo.json`
5. Custom domain/host ho to repo **vars** me `PLUGIN_BASE_URL` set kar do — CI wahi base `plugins.json` aur `repo.json` me likh dega.

> CI workflows: `.forgejo/workflows/build.yml` (Codeberg/Forgejo) aur `.github/workflows/build.yml` (GitHub Actions) — dono same kaam karte hain.

## Khud build karna (optional)

- JDK 25 + Android SDK (`platforms;android-35`, `build-tools;35.0.0`) chahiye.
- Build: `./gradlew make` → `soryn/build/NetMirror Personal.cs3`
- Ye `.cs3` file CloudStream me manual install (file/URL se) kar sakte ho.

## Checks (CI inhi par chalti hai)

```sh
python3 tools/validate_sources.py
python3 tools/lock_sources.py --check   # assets badle to pehle: python3 tools/lock_sources.py
bash tools/no_webview_guard.sh
bash tools/hygiene_guard.sh
node test/node/soryn/soryn_test.js
```

## Structure

- `soryn/` — NetMirror plugin module (Kotlin + JS runtime; source id: `netmirror_personal`)
- `shared/` — common core (JS engine, net, playback, UI) jo NetMirror use karta hai
- `icons/soryn.png` — repo/plugin icon
- `tools/` — validate / lock / bump / guard scripts
- `test/node/soryn/` — JS shim conformance test

## License

Project ka code original license ke hisaab se hai — details `LICENSE` me.

# **DMCA Notice**
<p align="justify">We issue this notice to clarify that these extensions operate like standard web browsers by retrieving video files from the Internet and do not, by themselves, contravene the Digital Millennium Copyright Act (17 U.S.C. §§ 1201–1205, 17 U.S.C. § 512) or other applicable law. Any content accessed through the extensions is provided by third-party websites or file hosts and is not hosted, controlled, or maintained by this repository or the CloudStream application, and users are solely responsible for ensuring their use complies with applicable copyright, licensing, contract, and other laws. Pursuant to the DMCA, copyright owners seeking removal of infringing material should follow the notice-and-takedown procedures set forth in 17 U.S.C. §§ 1201–1205, 17 U.S.C. § 512. If you believe any content accessed via the extensions infringes intellectual property rights, please direct your complaints to the hosting websites or file hosts rather than to the repository maintainers or the CloudStream application developers.</p>

# **Disclaimer**
<p align="justify">
This project is provided for educational and informational purposes only; users are solely responsible for ensuring their use complies with all applicable laws, regulations, and professional standards. The authors, contributors, and distributors make no warranties—express or implied—and disclaim liability for any direct, indirect, incidental, consequential, or other damages arising from use of the project. Before relying on the project for operational, legal, or commercial purposes, obtain independent professional advice and verify compliance with local requirements.</p>
