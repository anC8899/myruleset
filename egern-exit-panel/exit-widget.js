/**
 * 出口 + 解锁检测 · Egern 原生小组件版
 *
 * 真 iOS 卡片：SF Symbols 图标、系统色、深浅色自适应，
 * 支持小/中/大尺寸和锁屏矩形。检测逻辑与面板版 exit-panel.js 相同，
 * 判据参考 HotKids/Rules 的 media-check。
 * 结果缓存 5 分钟，避免小组件频繁刷新时反复检测。
 */

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const TIMEOUT = 8;

let CTX = null;

async function request({ url, method = "GET", headers = {}, body = null, timeout = TIMEOUT }) {
  const opts = {
    headers: { "User-Agent": UA, "Accept-Language": "en", ...headers },
    timeout: timeout * 1000,
    credentials: "omit",
  };
  if (body != null) opts.body = body;
  const res =
    method === "POST"
      ? await CTX.http.post(url, opts)
      : await CTX.http.get(url, opts);
  const hdrs = {};
  try {
    const origin = res.headers.get("x-originating-url");
    if (origin) hdrs["x-originating-url"] = origin;
  } catch (_) {}
  return { status: res.status, headers: hdrs, body: await res.text() };
}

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

// 状态：ok 可用 / partial 部分可用 / no 不可用 / unknown 没测出来
const ok = (region) => ({ state: "ok", text: region || "" });
const partial = (text) => ({ state: "partial", text });
const no = () => ({ state: "no", text: "" });
const unknown = () => ({ state: "unknown", text: "" });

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
  let main = null;
  try {
    const res = await request({
      url: "http://ip-api.com/json/?fields=status,countryCode,country,city,isp,org,proxy,hosting,mobile,query",
      timeout: 6,
    });
    const d = JSON.parse(res.body);
    if (d.status === "success") main = d;
  } catch (_) {}

  let who = null;
  try {
    const res = await request({ url: "https://ipwho.is/", timeout: 6 });
    const d = JSON.parse(res.body);
    if (d.success) who = d;
  } catch (_) {}

  const exit = { cc: "", city: "", ip: "", type: "", isp: "", v6: null };
  if (main) {
    exit.cc = country(main.countryCode);
    exit.city = main.city || "";
    exit.ip = main.query;
    exit.type = main.hosting ? "机房" : main.mobile ? "移动网络" : main.proxy ? "代理" : "宽带";
    exit.isp = main.isp || "";
  } else if (who) {
    exit.cc = country(who.country_code);
    exit.city = who.city || "";
    exit.ip = who.ip;
    exit.isp = who.connection?.isp || "";
  }
  if (main && who && who.ip && who.ip.includes(":") && main.query !== who.ip) {
    exit.v6 = {
      cc: country(who.country_code),
      city: who.city || "",
      ip: who.ip.length > 22 ? who.ip.slice(0, 22) + "…" : who.ip,
    };
  }
  return exit;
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

// ---------- 渲染（苹果风卡片）----------

const C = {
  bg: { light: "#FFFFFF", dark: "#1C1C1E" },
  text: { light: "#1C1C1E", dark: "#FFFFFF" },
  sub: { light: "#8E8E93", dark: "#98989F" },
  divider: { light: "#E5E5EA", dark: "#38383A" },
  ok: "#34C759",
  partial: "#FF9500",
  no: "#FF3B30",
  unknown: "#AEAEB2",
  blue: "#007AFF",
};

const SERVICES = [
  { key: "netflix", name: "Netflix", sf: "film.fill", color: "#E50914" },
  { key: "disney", name: "Disney+", sf: "sparkles", color: "#5E5CE6" },
  { key: "chatgpt", name: "ChatGPT", sf: "message.fill", color: "#10A37F" },
  { key: "claude", name: "Claude", sf: "brain.head.profile", color: "#D97757" },
  { key: "gemini", name: "Gemini", sf: "wand.and.stars", color: "#4285F4" },
  { key: "youtube", name: "YouTube", sf: "play.circle.fill", color: "#FF0000" },
];

const text = (t, size, weight, color, extra = {}) => ({
  type: "text",
  text: t,
  font: { size, weight },
  textColor: color,
  maxLines: 1,
  minScale: 0.7,
  ...extra,
});

const sf = (name, size, color) => ({
  type: "image",
  src: "sf-symbol:" + name,
  width: size,
  height: size,
  color,
});

function serviceCell(svc, r, compact) {
  return {
    type: "stack",
    direction: "row",
    alignItems: "center",
    gap: 5,
    flex: 1,
    children: [
      sf(svc.sf, compact ? 12 : 14, svc.color),
      text(svc.name, compact ? "caption1" : "footnote", "medium", C.text),
      { type: "spacer" },
      sf("circle.fill", 7, C[r.state]),
      ...(r.text
        ? [text(r.text, "caption2", "semibold", C.sub)]
        : []),
    ],
  };
}

function render(data, family) {
  const { exit, results, ts } = data;
  const good = SERVICES.filter((s) => results[s.key].state === "ok").length;
  const title = exit.cc
    ? `${flag(exit.cc)} ${exit.city || exit.cc} · ${exit.cc}`
    : "出口检测";
  const subtitle = exit.ip
    ? `${exit.ip}${exit.type ? " · " + exit.type : ""}`
    : "出口没测出来";
  const refreshAfter = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  if (family === "accessoryRectangular" || family === "accessoryInline") {
    return {
      type: "widget",
      refreshAfter,
      children: [
        text(`${title} · ${good}/6 可用`, "headline", "semibold", C.text),
        text(subtitle, "caption1", "regular", C.sub, { textAlign: "left" }),
      ],
    };
  }

  const compact = family === "systemSmall";
  const rows = [];
  for (let i = 0; i < SERVICES.length; i += 2) {
    rows.push({
      type: "stack",
      direction: "row",
      gap: compact ? 8 : 14,
      children: [
        serviceCell(SERVICES[i], results[SERVICES[i].key], compact),
        serviceCell(SERVICES[i + 1], results[SERVICES[i + 1].key], compact),
      ],
    });
  }

  const badgeColor = good === 6 ? C.ok : good >= 3 ? C.partial : C.no;

  return {
    type: "widget",
    backgroundColor: C.bg,
    padding: compact ? 12 : 16,
    gap: compact ? 6 : 8,
    refreshAfter,
    children: [
      {
        type: "stack",
        direction: "row",
        alignItems: "center",
        gap: 10,
        children: [
          {
            type: "stack",
            backgroundColor: C.blue,
            borderRadius: 9,
            padding: 6,
            children: [sf("globe", compact ? 16 : 20, "#FFFFFF")],
          },
          {
            type: "stack",
            direction: "column",
            alignItems: "start",
            gap: 1,
            flex: 1,
            children: [
              text(title, compact ? "headline" : "title3", "bold", C.text, { textAlign: "left" }),
              text(subtitle, "caption1", "regular", C.sub, { textAlign: "left" }),
            ],
          },
          {
            type: "stack",
            backgroundColor: badgeColor + "26",
            borderRadius: 10,
            padding: [3, 9],
            children: [
              text(`${good}/6`, "footnote", "bold", badgeColor),
            ],
          },
        ],
      },
      {
        type: "stack",
        height: 1,
        backgroundColor: C.divider,
        children: [{ type: "spacer", length: 1 }],
      },
      ...rows,
      { type: "spacer" },
      {
        type: "stack",
        direction: "row",
        alignItems: "center",
        gap: 4,
        children: [
          sf("clock", 10, C.sub),
          {
            type: "date",
            date: new Date(ts).toISOString(),
            format: "relative",
            font: { size: "caption2" },
            textColor: C.sub,
            maxLines: 1,
          },
          text("更新", "caption2", "regular", C.sub),
          ...(exit.v6
            ? [
                { type: "spacer" },
                text(
                  `IPv6 ${flag(exit.v6.cc)} ${exit.v6.cc} ${exit.v6.city}`,
                  "caption2",
                  "medium",
                  C.sub
                ),
              ]
            : exit.isp && !compact
              ? [
                  { type: "spacer" },
                  text(exit.isp, "caption2", "regular", C.sub),
                ]
              : []),
        ],
      },
    ],
  };
}

// ---------- 主流程 ----------

export default async function (ctx) {
  CTX = ctx;
  const family = ctx.widgetFamily || "systemMedium";
  const CACHE_KEY = "exit-widget-cache-v1";

  // 5 分钟内用缓存，避免小组件刷新预算里反复全量检测
  try {
    const cached = ctx.storage.getJSON(CACHE_KEY);
    if (cached && Date.now() - cached.ts < 5 * 60 * 1000) {
      return render(cached, family);
    }
  } catch (_) {}

  const withRetry = async (fn) => {
    const first = await fn();
    return first.state === "unknown" ? fn() : first;
  };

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
    const data = {
      exit,
      results: { netflix, disney, chatgpt, claude, gemini, youtube },
      ts: Date.now(),
    };
    try {
      ctx.storage.setJSON(CACHE_KEY, data);
    } catch (_) {}
    return render(data, family);
  } catch (e) {
    try {
      const cached = ctx.storage.getJSON(CACHE_KEY);
      if (cached) return render(cached, family);
    } catch (_) {}
    return {
      type: "widget",
      backgroundColor: C.bg,
      padding: 16,
      gap: 6,
      children: [
        sf("exclamationmark.triangle.fill", 22, C.no),
        text("检测失败", "headline", "bold", C.text),
        text("打开 Egern 刷新面板再试", "caption1", "regular", C.sub),
      ],
    };
  }
}
