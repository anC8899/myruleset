/**
 * 出口 + 解锁 二合一简洁面板（Surge / Egern）
 *
 * 顶部：当前出口 IP、国家/城市、宽带/机房类型（IPv6 出口不同时多一行）
 * 下面：Netflix、Disney+、ChatGPT、Claude、Gemini、YouTube 六项，
 *       ✅ 可用（带地区）/ 🟡 部分可用 / ❌ 不可用 / ❓ 没测出来
 *
 * 测的是当前分流的结果：每个服务走你规则里给它的那条线。
 * 想测某个具体节点，先把对应策略组切到那个节点再刷新面板。
 *
 * 检测判据参考 HotKids/Rules 的 media-check（持续维护的公开实现），
 * 这里只保留六个服务并改成简洁排版。
 */

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const TIMEOUT = 8; // 秒，单个请求

const CLAUDE_REGIONS = new Set(
  "AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA TD CL CO KM CG CR CI HR CY CZ DK DJ DM DO EC EG SV GQ EE SZ FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LI LT LU MG MW MY MV MT MH MR MU MX FM MD MC MN ME MA MZ NA NR NP NL NZ NE NG MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB ZA KR ES LK SR SE CH TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VN ZM ZW".split(
    " "
  )
);

const GEMINI_REGIONS = new Set(
  "AX AL DZ AS AD AO AI AQ AG AR AM AW AU AT AZ BH BD BB BE BZ BJ BM BT BO BA BW BR IO VG BN BG BF BI CV KH CM CA BQ KY CF TD CL CX CC CO KM CK CR CI HR CW CZ CD DK DJ DM DO EC EG SV GQ ER EE SZ ET FK FO FJ FI FR GF PF TF GA GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT HM HN HK HU IS IN ID IQ IE IM IL IT JM JP JE JO KZ KE KI XK KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC NZ NI NE NG NU NF MK MP NO OM PK PW PS PA PG PY PE PH PN PL PT PR QA CY CG RE RO RW BL SH KN LC MF PM VC WS SM ST SA SN RS SC SL SG SX SK SI SB SO ZA GS KR SS ES LK SD SR SJ SE CH TW TJ TZ TH BS GM TL TG TK TO TT TN TR TM TC TV VI UG UA AE GB US UM UY UZ VU VA VE VN WF EH YE ZM ZW".split(
    " "
  )
);

// ---------- 基础工具 ----------

function request({ url, method = "GET", headers = {}, body = null, timeout = TIMEOUT }) {
  return new Promise((resolve, reject) => {
    const opts = {
      url,
      headers: { "User-Agent": UA, "Accept-Language": "en", ...headers },
      timeout,
    };
    if (body != null) opts.body = body;
    const done = (error, response, data) => {
      if (error) return reject(error);
      const hdrs = {};
      for (const [k, v] of Object.entries(response.headers || {})) {
        hdrs[k.toLowerCase()] = v;
      }
      resolve({ status: response.status, headers: hdrs, body: data || "" });
    };
    if (method === "POST") $httpClient.post(opts, done);
    else $httpClient.get(opts, done);
  });
}

// 状态点：🟢 可用 / 🟡 部分可用 / 🔴 不可用 / ⚪ 没测出来
const ok = (region) => ({ icon: "🟢", text: region || "" });
const partial = (text) => ({ icon: "🟡", text });
const no = () => ({ icon: "🔴", text: "" });
const unknown = () => ({ icon: "⚪", text: "" });

function flag(cc) {
  if (!cc || !/^[A-Z]{2}$/.test(cc)) return "🌐";
  return String.fromCodePoint(
    ...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)
  );
}

function country(code) {
  if (!code) return "";
  const cc = String(code).trim().toUpperCase();
  return /^[A-Z]{2}$/.test(cc) ? cc : "";
}

function traceRegion(res) {
  if (!res || res.status !== 200) return "";
  return country(res.body.match(/^loc=([A-Z]{2})$/m)?.[1]);
}

function isChallenge(res) {
  return /just a moment|attention required|cf-challenge|challenge-platform/i.test(
    res.body
  );
}

// ---------- 出口 IP ----------

async function checkExit() {
  const lines = [];
  let title = "🌐 出口检测";

  // 主出口：ip-api 带 hosting/proxy/mobile 标记，能分宽带/机房
  let main = null;
  try {
    const res = await request({
      url: "http://ip-api.com/json/?fields=status,countryCode,country,city,isp,org,proxy,hosting,mobile,query",
      timeout: 6,
    });
    const d = JSON.parse(res.body);
    if (d.status === "success") main = d;
  } catch (_) {}

  // 兜底 / IPv6 出口：ipwho.is（双栈时可能返回 IPv6）
  let who = null;
  try {
    const res = await request({ url: "https://ipwho.is/", timeout: 6 });
    const d = JSON.parse(res.body);
    if (d.success) who = d;
  } catch (_) {}

  if (main) {
    const cc = country(main.countryCode);
    const type = main.hosting
      ? "🏢 机房"
      : main.mobile
        ? "📱 移动网络"
        : main.proxy
          ? "🛡️ 代理"
          : "🏠 宽带";
    title = `${flag(cc)} ${main.city || cc} · ${cc}`;
    lines.push(`🛜 ${main.query}`);
    lines.push(`${type}${main.isp ? " · " + (main.isp.length > 26 ? main.isp.slice(0, 26) + "…" : main.isp) : ""}`);
  } else if (who) {
    const cc = country(who.country_code);
    title = `${flag(cc)} ${who.city || cc} · ${cc}`;
    lines.push(`🛜 ${who.ip}`);
    if (who.connection?.isp) lines.push(`🏢 ${who.connection.isp}`);
  } else {
    lines.push("🛜 出口 IP 没测出来，刷新再试");
  }

  // IPv6 出口和主出口不是同一个时，多显示一行
  if (main && who && who.ip && who.ip.includes(":") && main.query !== who.ip) {
    const cc = country(who.country_code);
    const short =
      who.ip.length > 22 ? who.ip.slice(0, 22) + "…" : who.ip;
    lines.push(`🌐 IPv6 ${flag(cc)} ${cc}${who.city ? " " + who.city : ""} · ${short}`);
  }

  return { title, lines };
}

// ---------- 六个服务 ----------

async function checkNetflix() {
  const probe = async (id) => {
    try {
      const res = await request({ url: `https://www.netflix.com/title/${id}` });
      if (/not available in your country|proxy or unblocker/i.test(res.body))
        return { blocked: true };
      if (res.status === 404 || res.status === 410 || /Oh no!/.test(res.body))
        return { available: false };
      if (res.status !== 200) return { error: true };
      const origin = res.headers["x-originating-url"] || "";
      const jsonRegion =
        res.body.match(/"requestCountry"\s*:\s*\{\s*"id"\s*:\s*"([a-z]{2})"/i)?.[1] ||
        res.body.match(/"geo"\s*:\s*\{[^}]*"country"\s*:\s*"([a-z]{2})"/i)?.[1];
      const regionPath = origin.match(/netflix\.com\/([a-z]{2})(?:-[a-z]+)?\/title\//i)?.[1];
      const region =
        country(jsonRegion || regionPath) ||
        (/^https?:\/\/www\.netflix\.com\/title\//i.test(origin) ? "US" : "");
      const titlePage =
        /<title>\s*Watch\b|"@type"\s*:\s*"(?:Movie|TVSeries|TVEpisode)"|"isPlayable"\s*:\s*true/i.test(
          res.body
        ) || origin.includes(`/title/${id}`);
      return titlePage ? { available: true, region } : { error: true };
    } catch (_) {
      return { error: true };
    }
  };

  const [a, b] = await Promise.all([probe(81280792), probe(70143836)]);
  for (const r of [a, b]) {
    if (r.blocked) return no();
    if (r.available) return ok(r.region);
  }
  if (a.error && b.error) {
    // 影片页在脚本环境里被挡/超时时，用首页兜底确认地区（黄点：只确认地区，未验证片库）
    try {
      const home = await request({ url: "https://www.netflix.com/", timeout: 6 });
      if (/not available in your country|proxy or unblocker/i.test(home.body)) return no();
      if (home.status === 200) {
        const region = country(
          home.body.match(/"requestCountry"\s*:\s*\{\s*"id"\s*:\s*"([a-z]{2})"/i)?.[1]
        );
        if (region) return partial(region);
      }
    } catch (_) {}
    return unknown();
  }
  const original = await probe(80197526);
  if (original.available) return partial("仅自制剧");
  if (original.error) return unknown();
  return no();
}

async function checkDisney() {
  try {
    const res = await request({
      url: "https://disney.api.edge.bamgrid.com/graph/v1/device/graphql",
      method: "POST",
      headers: {
        Authorization:
          "ZGlzbmV5JmJyb3dzZXImMS4wLjA.Cu56AgSfBTDag5NiRA81oLHkDZfu5L3CKadnefEAY84",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query:
          "mutation registerDevice($input: RegisterDeviceInput!) { registerDevice(registerDevice: $input) { grant { grantType assertion } } }",
        variables: {
          input: {
            applicationRuntime: "chrome",
            attributes: {
              browserName: "chrome",
              browserVersion: "131.0.6778",
              operatingSystem: "macintosh",
              operatingSystemVersion: "10.15.7",
            },
            deviceFamily: "browser",
            deviceLanguage: "en",
            deviceProfile: "macosx",
          },
        },
      }),
    });
    if (/forbidden-location|unsupported_country/i.test(res.body)) return no();
    const session = JSON.parse(res.body)?.extensions?.sdk?.session;
    if (session?.inSupportedLocation === true || session?.inSupportedLocation === "true")
      return ok(country(session?.location?.countryCode));
    if (session?.inSupportedLocation === false || session?.inSupportedLocation === "false")
      return no();
    return unknown();
  } catch (_) {
    return unknown();
  }
}

async function checkChatGPT() {
  const probe = async (url) => {
    try {
      const res = await request({ url });
      if (/unsupported_country|disallowed isp|been blocked/i.test(res.body))
        return "no";
      if (res.status >= 500) return "unknown";
      return "ok";
    } catch (_) {
      return "unknown";
    }
  };
  const [web, app, trace] = await Promise.all([
    probe("https://api.openai.com/compliance/cookie_requirements"),
    probe("https://ios.chat.openai.com/"),
    request({ url: "https://chatgpt.com/cdn-cgi/trace", timeout: 4 }).catch(() => null),
  ]);
  const region = traceRegion(trace);
  if (web === "ok" && app === "ok") return ok(region);
  if (web === "no" && app === "no") return no();
  if (web === "ok" && app === "no") return partial("仅网页");
  if (web === "no" && app === "ok") return partial("仅 App");
  if (web === "ok" || app === "ok") return ok(region);
  return unknown();
}

async function checkClaude() {
  try {
    const [login, trace] = await Promise.all([
      request({ url: "https://claude.ai/login" }),
      request({ url: "https://claude.ai/cdn-cgi/trace", timeout: 4 }).catch(() => null),
    ]);
    if (login.status === 451 || /app-unavailable-in-region/i.test(login.body))
      return no();
    const region = traceRegion(trace);
    if (isChallenge(login)) {
      return CLAUDE_REGIONS.has(region) ? ok(region) : unknown();
    }
    if (login.status >= 500) return unknown();
    return ok(region);
  } catch (_) {
    return unknown();
  }
}

async function checkGemini() {
  // 先看首页：能明确判可用/地区限制就直接返回
  try {
    const res = await request({ url: "https://gemini.google.com", timeout: 5 });
    if (/unsupported_country|not (?:currently )?available in (?:your|this) (?:country|region)/i.test(res.body))
      return no();
    if (res.status === 200) {
      const region = country(res.body.match(/,\s*2,\s*1,\s*200,\s*"([A-Z]{2,3})"/)?.[1]);
      const available = /456(?:31641|17354),\s*null,\s*true/.test(res.body);
      if (GEMINI_REGIONS.has(region) || available) return ok(region);
    }
  } catch (_) {}
  // 首页在脚本环境里常因响应头过大/超时拿不到（浏览器里打开却正常），
  // 改用匿名 RPC 真发一句话验证：让 Gemini 回复一个随机校验词。
  // 判据参考 HotKids/Rules media-check 的匿名兜底，免登录、免密钥。
  return checkGeminiAnonymous();
}

async function checkGeminiAnonymous() {
  const origin = "https://gemini.google.com";
  const token =
    "CHECK_" +
    Math.floor(Math.random() * 0x100000000)
      .toString(16)
      .padStart(8, "0")
      .toUpperCase();

  const rpc = (path, payload, headers = {}, timeout = 12) =>
    request({
      url: origin + path,
      method: "POST",
      timeout,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
        ...headers,
      },
      body: "f.req=" + encodeURIComponent(JSON.stringify(payload)),
    }).catch(() => null);

  const framesOf = (res) => {
    if (!res || res.status !== 200 || res.body.length > 524288) return [];
    const frames = [];
    for (const line of res.body.split(/\r?\n/)) {
      if (!line.trim().startsWith("[[")) continue;
      try {
        const chunk = JSON.parse(line);
        if (Array.isArray(chunk))
          frames.push(
            ...chunk.filter((f) => Array.isArray(f) && f[0] === "wrb.fr")
          );
      } catch (_) {}
    }
    return frames;
  };

  const input = Array(97).fill(null);
  input[0] = [
    "Reply with exactly " + token + " and nothing else.",
    0,
    null,
    [],
    null,
    null,
    0,
  ];
  input[1] = ["en"];
  input[2] = ["", "", "", null, null, null, null, null, null, ""];
  const fields = {
    6: [1], 7: 1, 10: 1, 11: 0, 17: [[0]], 18: 0, 27: 1, 30: [4],
    41: [1], 53: 0, 61: [], 68: 2, 79: 1, 80: 1, 91: 0, 96: 1,
  };
  for (const key of Object.keys(fields)) input[Number(key)] = fields[key];
  input[59] = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx"
    .replace(/[xy]/g, (c) => {
      const r = Math.floor(Math.random() * 16);
      return (c === "x" ? r : (r & 3) | 8).toString(16);
    })
    .toUpperCase();

  const [reply, geo] = await Promise.all([
    rpc(
      "/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate?hl=en&rt=c&_reqid=" +
        (Date.now() % 1000000),
      [null, JSON.stringify(input)],
      { Referer: origin + "/", "X-Same-Domain": "1" }
    ),
    rpc(
      "/_/BardChatUi/data/batchexecute?rpcids=K4WWud&hl=en&rt=c&source-path=%2Fapp",
      [[["K4WWud", JSON.stringify([[0], ["en-US"]]), null, "generic"]]],
      {},
      4
    ),
  ]);

  let matched = false;
  const errors = [];
  for (const frame of framesOf(reply)) {
    if (Array.isArray(frame[5]))
      errors.push(...frame[5].filter(Number.isInteger));
    if (frame[1] !== null || typeof frame[2] !== "string") continue;
    try {
      const data = JSON.parse(frame[2]);
      if (!Array.isArray(data) || !Array.isArray(data[4])) continue;
      for (const candidate of data[4]) {
        if (
          Array.isArray(candidate) &&
          typeof candidate[0] === "string" &&
          /^rc_[a-zA-Z0-9_-]+$/.test(candidate[0]) &&
          Array.isArray(candidate[1]) &&
          typeof candidate[1][0] === "string" &&
          candidate[1][0].trim() === token
        )
          matched = true;
      }
    } catch (_) {}
  }
  if (!matched || errors.length) return unknown();

  // 地区仅用于显示：从地区 RPC 的国家名映射 ISO 码
  let region = "";
  const locations = framesOf(geo).filter((f) => f[1] === "K4WWud");
  if (
    locations.length === 1 &&
    typeof locations[0][2] === "string" &&
    !locations[0][5]?.length
  ) {
    try {
      const data = JSON.parse(locations[0][2]);
      const row = Array.isArray(data) && data[0];
      if (
        Array.isArray(row) &&
        row[1] === "SWML_DESCRIPTION_FROM_YOUR_INTERNET_ADDRESS" &&
        typeof row[0] === "string" &&
        row[0].length <= 160
      ) {
        const name = row[0].split(",").pop().trim();
        region =
          country(name) ||
          {
            "united states": "US",
            usa: "US",
            "united states of america": "US",
            "united kingdom": "GB",
            uk: "GB",
            "hong kong": "HK",
            japan: "JP",
            singapore: "SG",
            taiwan: "TW",
          }[name.toLowerCase()] ||
          "";
        if (!region && typeof Intl !== "undefined" && Intl.DisplayNames) {
          const names = new Intl.DisplayNames(["en"], { type: "region" });
          region =
            [...GEMINI_REGIONS].find(
              (code) => names.of(code).toLowerCase() === name.toLowerCase()
            ) || "";
        }
      }
    } catch (_) {}
  }
  return ok(region);
}

async function checkYouTube() {
  try {
    const res = await request({
      url: "https://www.youtube.com/premium",
      headers: { Cookie: "SOCS=CAI" },
    });
    if (/premium is not available in your country/i.test(res.body)) return no();
    if (res.body.includes("www.google.cn")) return no();
    if (/ad-free|premiumPurchaseButton|Start trial/i.test(res.body)) {
      const region = country(
        res.body.match(/"(?:countryCode|contentRegion|INNERTUBE_CONTEXT_GL)"\s*:\s*"([A-Z]{2})"/)?.[1]
      );
      return ok(region);
    }
    return unknown();
  } catch (_) {
    return unknown();
  }
}

// 没测出来时自动重试一次（线路抖动很常见），明确可用/不可用不重试
async function withRetry(fn) {
  const first = await fn();
  return first.icon === "⚪" ? fn() : first;
}

// ---------- 主流程 ----------

(async () => {
  try {
    const [exit, netflix, disney, chatgpt, claude, gemini, youtube] =
      await Promise.all([
        checkExit(),
        checkNetflix(),
        withRetry(checkDisney),
        withRetry(checkChatGPT),
        withRetry(checkClaude),
        checkGemini(),
        withRetry(checkYouTube),
      ]);

    const all = [netflix, disney, chatgpt, claude, gemini, youtube];
    const good = all.filter((r) => r.icon === "🟢").length;

    // 苹果风排版：图标 + 名称左对齐，状态点 + 地区右置，细分隔线分段
    const row = (emoji, name, r) =>
      `${emoji} ${name.padEnd(8, " ")}${r.icon}${r.text ? " " + r.text : ""}`;
    const now = new Date();
    const clock = `${String(now.getHours()).padStart(2, "0")}:${String(
      now.getMinutes()
    ).padStart(2, "0")}`;

    const content = [
      ...exit.lines,
      "──────────────────",
      row("🎬", "Netflix", netflix),
      row("🏰", "Disney+", disney),
      row("🤖", "ChatGPT", chatgpt),
      row("🧠", "Claude", claude),
      row("✨", "Gemini", gemini),
      row("▶️", "YouTube", youtube),
      "──────────────────",
      `🕐 ${clock} 更新 · ${good}/6 可用`,
    ].join("\n");

    $done({
      title: exit.title,
      content,
      // SF Symbol 地球图标 + 苹果系统色（绿/橙/红）
      icon: "globe",
      "icon-color":
        good === all.length ? "#34C759" : good >= 3 ? "#FF9500" : "#FF3B30",
    });
  } catch (e) {
    $done({
      title: "出口检测失败",
      content: "刷新面板再试一次",
      icon: "exclamationmark.triangle.fill",
      "icon-color": "#FF3B30",
    });
  }
})();
