import { Hono } from "hono";
import type { Context } from "hono";
import { requestId } from "hono/request-id";

import {
  blueFactors,
  daysRemaining,
  distances,
  eventContexts,
  extensionExpiry,
  isBlueFactor,
  isDistance,
  isEventContext,
  isListingPurpose,
  isRedFactor,
  isStrategy,
  isTrainerId,
  listingPurposes,
  redFactors,
  strategies,
  type BlueFactor,
  type Distance,
  type EventContext,
  type ListingPurpose,
  type RedFactor,
  type Strategy,
} from "./domain/listings";

export type Bindings = { ASSETS: Fetcher; DB: D1Database };
type Variables = { requestId: string };
type AppContext = Context<{ Bindings: Bindings; Variables: Variables }>;
type ListingStatus = "active" | "full" | "closed" | "hidden";

type ListingRow = {
  blue_factor: BlueFactor;
  blue_stars: number;
  created_at: number;
  creator_session_id: string;
  distance: Distance;
  event_context: EventContext;
  expires_at: number;
  extensions: number;
  followed_count?: number;
  full_count?: number;
  id: string;
  manager_token_hash: string;
  note: string;
  purpose: ListingPurpose;
  red_factor: RedFactor;
  red_stars: number;
  representative: string;
  status: ListingStatus;
  strategy: Strategy;
  support_name: string;
  support_stage: number;
  trainer_id: string;
  unique_factor: string;
  unique_stars: number;
  updated_at: number;
  white_factors: string;
};

class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: 400 | 403 | 404 | 409 | 413 | 415 | 429,
  ) {
    super(code);
  }
}

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();
const canonicalOrigin = "https://inshi-fuda.yhay81.com";
const idPattern = /^[0-9a-f]{32}$/u;
const tokenPattern = /^[0-9a-f]{64}$/u;
const sessionPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const contactPattern =
  /(?:https?:\/\/|www\.|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:\+?81[-\s]?|0)\d{1,4}[-\s]?\d{1,4}[-\s]?\d{3,4}|(?:line|discord|instagram|twitter|x)\s*[:＠@])/iu;
const automationPattern =
  /(?:bot|macro|マクロ|自動(?:化|送信|操作|プレイ)|代行|売買|rmt|チート|垢売|アカウント販売)/iu;
const reportReasons = new Set(["invalid", "unsafe", "spam", "other"]);
const telemetryNames = new Set([
  "board_filtered",
  "follow_confirmed",
  "listing_created",
  "listing_managed",
  "returned",
  "trainer_id_copied",
  "visited",
]);

const purposeLabels: Record<ListingPurpose, string> = {
  factor: "因子",
  support: "サポート",
  both: "因子＋サポート",
};
const contextLabels: Record<EventContext, string> = {
  daily: "普段使い",
  champions: "チャンミ",
  loh: "LoH",
  "factor-run": "因子周回",
};
const distanceLabels: Record<Distance, string> = {
  all: "指定なし",
  sprint: "短距離",
  mile: "マイル",
  middle: "中距離",
  long: "長距離",
  dirt: "ダート",
};
const strategyLabels: Record<Strategy, string> = {
  all: "指定なし",
  escape: "逃げ",
  leader: "先行",
  betweener: "差し",
  chaser: "追込",
};
const blueLabels: Record<BlueFactor, string> = {
  none: "なし",
  speed: "スピード",
  stamina: "スタミナ",
  power: "パワー",
  guts: "根性",
  wisdom: "賢さ",
};
const redLabels: Record<RedFactor, string> = {
  none: "なし",
  turf: "芝",
  dirt: "ダート",
  sprint: "短距離",
  mile: "マイル",
  middle: "中距離",
  long: "長距離",
  escape: "逃げ",
  leader: "先行",
  betweener: "差し",
  chaser: "追込",
};

const nowSeconds = () => Math.floor(Date.now() / 1000);
const jstDay = (milliseconds = Date.now()) =>
  new Date(milliseconds + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
const randomHex = (length: number) => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
const constantTimeEqual = (left: string, right: string) => {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
};
const enforceSameOrigin = (c: AppContext) => {
  const fetchSite = c.req.header("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") throw new ApiError("cross_site_request", 403);
  const origin = c.req.header("origin");
  if (origin && origin !== new URL(c.req.url).origin) throw new ApiError("cross_site_request", 403);
};
const parseJson = async (c: AppContext, maximumBytes = 6144) => {
  const contentType = c.req.header("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new ApiError("unsupported_media_type", 415);
  }
  const raw = await c.req.text();
  if (new TextEncoder().encode(raw).byteLength > maximumBytes) {
    throw new ApiError("payload_too_large", 413);
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new ApiError("invalid_json", 400);
  }
};
const objectPayload = (payload: unknown) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ApiError("invalid_request", 400);
  }
  return payload as Record<string, unknown>;
};
const cleanText = (
  payload: Record<string, unknown>,
  key: string,
  maximum: number,
  options: { allowEmpty?: boolean; blockUnsafe?: boolean } = {},
) => {
  if (typeof payload[key] !== "string") throw new ApiError("invalid_" + key, 400);
  const value = payload[key].replace(/\r\n?/gu, "\n").trim();
  if ((!options.allowEmpty && !value) || value.length > maximum) {
    throw new ApiError("invalid_" + key, 400);
  }
  if (options.blockUnsafe && (contactPattern.test(value) || automationPattern.test(value))) {
    throw new ApiError("unsafe_" + key, 400);
  }
  for (const character of value) {
    const point = character.codePointAt(0) ?? 0;
    if ((point < 32 && point !== 9 && point !== 10) || point === 127) {
      throw new ApiError("invalid_" + key, 400);
    }
  }
  return value;
};
const integerValue = (
  payload: Record<string, unknown>,
  key: string,
  minimum: number,
  maximum: number,
) => {
  const value = payload[key];
  if (!Number.isInteger(value) || (value as number) < minimum || (value as number) > maximum) {
    throw new ApiError("invalid_" + key, 400);
  }
  return value as number;
};
const enumValue = <T extends string>(
  payload: Record<string, unknown>,
  key: string,
  guard: (value: string) => value is T,
) => {
  const value = payload[key];
  if (typeof value !== "string" || !guard(value)) throw new ApiError("invalid_" + key, 400);
  return value;
};
const validateId = (value: string) => {
  if (!idPattern.test(value)) throw new ApiError("not_found", 404);
  return value;
};
const sessionId = (c: AppContext) => {
  const value = c.req.header("x-inshi-session") ?? "";
  if (!sessionPattern.test(value)) throw new ApiError("invalid_session", 400);
  return value.toLowerCase();
};
const capability = (c: AppContext) => {
  const value = c.req.header("x-inshi-key") ?? "";
  if (!tokenPattern.test(value)) throw new ApiError("invalid_capability", 403);
  return value;
};
const getListing = async (database: D1Database, id: string, includeInactive = false) => {
  const row = await database
    .prepare("SELECT * FROM listings WHERE id = ? AND expires_at > ?")
    .bind(id, nowSeconds())
    .first<ListingRow>();
  if (
    !row ||
    row.status === "hidden" ||
    (!includeInactive && !new Set(["active", "full"]).has(row.status))
  ) {
    throw new ApiError("not_found", 404);
  }
  return row;
};
const managerListing = async (c: AppContext, id: string) => {
  const listing = await getListing(c.env.DB, id, true);
  const suppliedHash = await sha256(capability(c));
  if (!constantTimeEqual(listing.manager_token_hash, suppliedHash)) {
    throw new ApiError("invalid_capability", 403);
  }
  return listing;
};
const recordEvent = async (c: AppContext, name: string, listingId = "", actor?: string) => {
  if (!telemetryNames.has(name)) return;
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO product_events (name,session_id,listing_id,day,created_at,is_qa) VALUES (?,?,?,?,?,?)",
  )
    .bind(
      name,
      actor ?? sessionId(c),
      listingId,
      jstDay(),
      nowSeconds(),
      c.req.header("x-inshi-qa") === "1" ? 1 : 0,
    )
    .run();
};
const publicListing = async (database: D1Database, listing: ListingRow) => {
  let followedCount = listing.followed_count;
  let fullCount = listing.full_count;
  if (followedCount === undefined || fullCount === undefined) {
    const rows = await database
      .prepare(
        "SELECT kind,COUNT(*) AS count FROM listing_signals WHERE listing_id = ? GROUP BY kind",
      )
      .bind(listing.id)
      .all<{ count: number; kind: string }>();
    const counts = Object.fromEntries(rows.results.map((row) => [row.kind, row.count]));
    followedCount = Number(counts.followed ?? 0);
    fullCount = Number(counts.full ?? 0);
  }
  return {
    blueFactor: listing.blue_factor,
    blueLabel: blueLabels[listing.blue_factor],
    blueStars: listing.blue_stars,
    context: listing.event_context,
    contextLabel: contextLabels[listing.event_context],
    daysRemaining: daysRemaining(listing.expires_at, nowSeconds()),
    distance: listing.distance,
    distanceLabel: distanceLabels[listing.distance],
    expiresAt: listing.expires_at,
    followedCount,
    fullCount,
    id: listing.id,
    note: listing.note,
    purpose: listing.purpose,
    purposeLabel: purposeLabels[listing.purpose],
    redFactor: listing.red_factor,
    redLabel: redLabels[listing.red_factor],
    redStars: listing.red_stars,
    representative: listing.representative,
    status: listing.status,
    strategy: listing.strategy,
    strategyLabel: strategyLabels[listing.strategy],
    supportName: listing.support_name,
    supportStage: listing.support_stage,
    trainerId: listing.trainer_id,
    uniqueFactor: listing.unique_factor,
    uniqueStars: listing.unique_stars,
    whiteFactors: listing.white_factors,
  };
};

const Layout = ({
  canonical,
  children,
  description,
  noindex = false,
  script,
  title,
}: {
  canonical: string;
  children: unknown;
  description: string;
  noindex?: boolean;
  script?: string;
  title: string;
}) => (
  <html lang="ja">
    <head>
      <meta charset="utf-8" />
      <meta content="width=device-width, initial-scale=1" name="viewport" />
      <title>{title}</title>
      <meta content={description} name="description" />
      <link href={canonical} rel="canonical" />
      <meta content={noindex ? "noindex,nofollow" : "index,follow"} name="robots" />
      <meta content="website" property="og:type" />
      <meta content={title} property="og:title" />
      <meta content={description} property="og:description" />
      <meta content={canonical} property="og:url" />
      <meta content={canonicalOrigin + "/og.svg"} property="og:image" />
      <meta content="#10172a" name="theme-color" />
      <link href="/favicon.svg" rel="icon" type="image/svg+xml" />
      <link href="/manifest.webmanifest" rel="manifest" />
      <link href="/styles.css" rel="stylesheet" />
      {script ? <script defer src={script}></script> : null}
    </head>
    <body>
      <a class="skip-link" href="#main">
        本文へ移動
      </a>
      <header class="site-header">
        <a aria-label="因子札 ホーム" class="brand" href="/">
          <span aria-hidden="true" class="brand-mark">
            <i />
            <i />
            <i />
          </span>
          <b>因子札</b>
        </a>
        <nav aria-label="主なページ">
          <a href="/board">探す</a>
          <a href="/guide">使い方</a>
          <a href="/safety">安全</a>
          <a href="/privacy">データ</a>
        </nav>
      </header>
      {children}
      <footer>
        <p>因子札は有志の非公式サービスです。ゲーム運営会社とは関係ありません。</p>
        <div>
          <a href="/safety">安全</a>
          <a href="/privacy">プライバシー</a>
          <a href="https://github.com/yhay81/inshi-fuda">GitHub</a>
        </div>
      </footer>
    </body>
  </html>
);

const FactorVisual = () => (
  <div aria-label="9桁のトレーナーIDと青・赤・固有・白の因子札" class="factor-visual" role="img">
    <div class="id-plate">
      {"123456789".split("").map((digit) => (
        <i>{digit}</i>
      ))}
    </div>
    <div class="lineage-map">
      <span class="factor-node blue">
        <i>青</i>
        <b>パワー</b>
        <small>★9</small>
      </span>
      <em />
      <span class="factor-node red">
        <i>赤</i>
        <b>中距離</b>
        <small>★6</small>
      </span>
      <em />
      <span class="factor-node green">
        <i>固</i>
        <b>固有因子</b>
        <small>★3</small>
      </span>
      <em />
      <span class="factor-node white">
        <i>白</i>
        <b>白因子</b>
        <small>メモ</small>
      </span>
    </div>
    <div class="freshness-rail">
      {Array.from({ length: 7 }, (_, index) => (
        <i class={index < 6 ? "lit" : ""} />
      ))}
    </div>
  </div>
);

const selectOptions = <T extends string>(values: readonly T[], labels: Record<T, string>) =>
  values.map((value) => <option value={value}>{labels[value]}</option>);

const Home = () => (
  <Layout
    canonical={canonicalOrigin + "/"}
    description="9桁のトレーナーIDと、継ぎたい因子・サポート条件だけを7日間置く非公式の募集札。"
    script="/app.js"
    title="因子札｜継ぎたい因子からフレンドを探す"
  >
    <main id="main">
      <section class="hero">
        <div class="hero-copy">
          <p class="eyebrow">FACTOR FRIEND BOARD</p>
          <h1>9桁と、継ぎたい因子だけ。</h1>
          <p>青・赤・固有・白因子とサポート条件を一枚の札に。連絡先もゲーム連携もいりません。</p>
          <div class="hero-actions">
            <a class="primary" href="#create-panel">
              札を置く
            </a>
            <a class="secondary-link" href="/board">
              札を探す
            </a>
          </div>
        </div>
        <FactorVisual />
      </section>
      <section aria-label="因子札で扱う情報" class="signal-strip">
        <article>
          <span class="nine-mark">9</span>
          <b>トレーナーID</b>
          <small>9桁だけ</small>
        </article>
        <article>
          <span class="node-mark">
            <i />
            <i />
            <i />
          </span>
          <b>固定条件</b>
          <small>因子・距離・脚質</small>
        </article>
        <article>
          <span class="week-mark">7</span>
          <b>短期掲載</b>
          <small>7日で期限</small>
        </article>
      </section>
      <section class="create-panel" id="create-panel">
        <div class="panel-heading">
          <span>＋</span>
          <div>
            <p class="eyebrow">MAKE A CARD</p>
            <h2>因子札を組む</h2>
          </div>
        </div>
        <form data-create-form>
          <div class="form-grid">
            <label class="field id-field">
              トレーナーID
              <input
                autocomplete="off"
                inputmode="numeric"
                maxlength={9}
                name="trainerId"
                pattern="[0-9]{9}"
                placeholder="123456789"
                required
              />
            </label>
            <label class="field">
              掲載内容
              <select name="purpose">{selectOptions(listingPurposes, purposeLabels)}</select>
            </label>
            <label class="field">
              用途<select name="context">{selectOptions(eventContexts, contextLabels)}</select>
            </label>
            <label class="field">
              距離<select name="distance">{selectOptions(distances, distanceLabels)}</select>
            </label>
            <label class="field">
              脚質<select name="strategy">{selectOptions(strategies, strategyLabels)}</select>
            </label>
            <label class="field">
              代表ウマ娘
              <input maxlength={32} name="representative" placeholder="任意・名前だけ" />
            </label>
            <label class="field factor-field blue-field">
              青因子<select name="blueFactor">{selectOptions(blueFactors, blueLabels)}</select>
            </label>
            <label class="field compact-field">
              青★
              <input inputmode="numeric" max="9" min="0" name="blueStars" type="number" value="0" />
            </label>
            <label class="field factor-field red-field">
              赤因子<select name="redFactor">{selectOptions(redFactors, redLabels)}</select>
            </label>
            <label class="field compact-field">
              赤★
              <input inputmode="numeric" max="9" min="0" name="redStars" type="number" value="0" />
            </label>
            <label class="field">
              固有因子
              <input maxlength={32} name="uniqueFactor" placeholder="任意・名前だけ" />
            </label>
            <label class="field compact-field">
              固有★
              <input
                inputmode="numeric"
                max="9"
                min="0"
                name="uniqueStars"
                type="number"
                value="0"
              />
            </label>
            <label class="field field-wide">
              白因子
              <textarea
                maxlength={100}
                name="whiteFactors"
                placeholder="例：URAシナリオ、右回り、末脚"
                rows={2}
              />
            </label>
            <label class="field">
              サポートカード
              <input maxlength={40} name="supportName" placeholder="任意・名前だけ" />
            </label>
            <label class="field">
              上限解放
              <select name="supportStage">
                <option value="0">未指定</option>
                <option value="1">1凸</option>
                <option value="2">2凸</option>
                <option value="3">3凸</option>
                <option value="4">完凸</option>
              </select>
            </label>
            <label class="field field-wide">
              補足
              <textarea
                maxlength={80}
                name="note"
                placeholder="連絡先・URL・代行や自動化の募集は書けません"
                rows={2}
              />
            </label>
            <label aria-hidden="true" class="honeypot">
              Webサイト
              <input autocomplete="off" name="website" tabindex={-1} />
            </label>
          </div>
          <div class="safety-inline">
            <span class="shield-dot" />
            <p>
              公開されるのは入力した条件と9桁だけ。名前、画像、連絡先、ゲームアカウントは受け取りません。
            </p>
          </div>
          <button class="primary" type="submit">
            7日間の札を置く
          </button>
          <p aria-live="polite" class="form-message" data-form-message />
        </form>
      </section>
      <section class="boundary-row">
        <div>
          <span class="boundary-icon lineage" />
          <b>条件で探す</b>
          <p>距離・脚質・青赤因子を固定項目で絞れます。</p>
        </div>
        <div>
          <span class="boundary-icon copy" />
          <b>9桁をコピー</b>
          <p>フォロー操作はゲーム内で行います。</p>
        </div>
        <div>
          <span class="boundary-icon timer" />
          <b>7日で期限</b>
          <p>一度だけ延長でき、古い札は残りません。</p>
        </div>
      </section>
    </main>
  </Layout>
);

const Board = () => (
  <Layout
    canonical={canonicalOrigin + "/board"}
    description="距離・脚質・因子条件から、公開されたトレーナーIDを探します。"
    noindex
    script="/board.js"
    title="因子札を探す｜因子札"
  >
    <main class="board-page" id="main">
      <section class="board-heading">
        <div>
          <p class="eyebrow">FIND A CARD</p>
          <h1>因子の並びで探す</h1>
        </div>
        <div class="mini-lineage">
          <i class="blue" />
          <em />
          <i class="red" />
          <em />
          <i class="green" />
        </div>
      </section>
      <form class="board-filter" data-board-filter>
        <label>
          掲載内容
          <select name="purpose">
            <option value="">すべて</option>
            {selectOptions(listingPurposes, purposeLabels)}
          </select>
        </label>
        <label>
          距離
          <select name="distance">
            <option value="">すべて</option>
            {selectOptions(distances, distanceLabels)}
          </select>
        </label>
        <label>
          脚質
          <select name="strategy">
            <option value="">すべて</option>
            {selectOptions(strategies, strategyLabels)}
          </select>
        </label>
        <label>
          青因子
          <select name="blue">
            <option value="">すべて</option>
            {selectOptions(
              blueFactors.filter((value) => value !== "none"),
              blueLabels,
            )}
          </select>
        </label>
        <label>
          赤因子
          <select name="red">
            <option value="">すべて</option>
            {selectOptions(
              redFactors.filter((value) => value !== "none"),
              redLabels,
            )}
          </select>
        </label>
        <button type="submit">絞り込む</button>
      </form>
      <p aria-live="polite" class="board-count" data-board-count>
        札を読み込んでいます
      </p>
      <section aria-label="公開中の因子札" class="listing-grid" data-board-results>
        <div class="empty-board">
          <div class="loader-nodes">
            <i />
            <i />
            <i />
          </div>
          <p>札を読み込んでいます</p>
        </div>
      </section>
    </main>
  </Layout>
);

const ListingShell = ({ id, mode }: { id: string; mode: "manage" | "public" }) => (
  <Layout
    canonical={`${canonicalOrigin}/f/${id}`}
    description="公開された因子札の詳細。9桁のトレーナーIDはゲーム内で使用します。"
    noindex
    script="/listing.js"
    title={mode === "manage" ? "因子札を管理｜因子札" : "因子札の詳細｜因子札"}
  >
    <main class="listing-shell" data-listing-id={id} data-mode={mode} id="main">
      <section class="loading-bay">
        <div class="loader-nodes">
          <i />
          <i />
          <i />
          <i />
        </div>
        <p>因子札を読み込んでいます</p>
      </section>
    </main>
  </Layout>
);

const Guide = () => (
  <Layout
    canonical={canonicalOrigin + "/guide"}
    description="因子札を置き、条件から探し、ゲーム内でフォローするまでの使い方。"
    title="使い方｜因子札"
  >
    <main class="info-page" id="main">
      <section class="info-heading">
        <div>
          <p class="eyebrow">HOW IT WORKS</p>
          <h1>札を置く。探す。ゲーム内で継ぐ。</h1>
          <p>因子札は公開情報の受け渡しだけを担います。</p>
        </div>
        <FactorVisual />
      </section>
      <ol class="guide-cards">
        <li>
          <span>01</span>
          <div>
            <h2>固定項目で札を組む</h2>
            <p>9桁と因子・サポート条件を入力します。</p>
          </div>
        </li>
        <li>
          <span>02</span>
          <div>
            <h2>公開盤から絞る</h2>
            <p>距離・脚質・青赤因子で探します。</p>
          </div>
        </li>
        <li>
          <span>03</span>
          <div>
            <h2>9桁をコピー</h2>
            <p>ゲーム内のフレンド検索へ貼り付けます。</p>
          </div>
        </li>
        <li>
          <span>04</span>
          <div>
            <h2>状態を返す</h2>
            <p>フォローできたら確認し、枠が埋まっていれば知らせます。</p>
          </div>
        </li>
      </ol>
    </main>
  </Layout>
);

const Safety = () => (
  <Layout
    canonical={canonicalOrigin + "/safety"}
    description="因子札が扱う情報と、禁止している募集・通報・非表示の仕組み。"
    title="安全｜因子札"
  >
    <main class="info-page" id="main">
      <section class="safety-heading">
        <div class="safety-nodes">
          <i />
          <i />
          <i />
        </div>
        <div>
          <p class="eyebrow">SAFETY BOUNDARY</p>
          <h1>検索札の外へ広げない。</h1>
          <p>連絡先、取引、代行、自動操作は扱いません。</p>
        </div>
      </section>
      <section class="data-grid">
        <article class="data-card keep">
          <h2>この場でできること</h2>
          <ul>
            <li>自己申告の条件と9桁を公開する</li>
            <li>固定項目で絞る</li>
            <li>コピーとフォロー確認を返す</li>
          </ul>
        </article>
        <article class="data-card never">
          <h2>この場でできないこと</h2>
          <ul>
            <li>ゲームへのログインや自動取得</li>
            <li>連絡先交換、チャット、画像投稿</li>
            <li>売買、代行、BOT、チートの募集</li>
          </ul>
        </article>
      </section>
      <section class="source-card">
        <h2>困った札は通報</h2>
        <p>
          異なる利用者から安全上の通報が3件届くと、札を非表示にし、9桁を消去します。掲載内容は自己申告です。ゲーム内表示と公式案内を優先してください。
        </p>
        <a href="https://umamusume.jp/terms/">公式の利用規約を確認する</a>
      </section>
    </main>
  </Layout>
);

const Privacy = () => (
  <Layout
    canonical={canonicalOrigin + "/privacy"}
    description="因子札が保存する項目、保存しない情報、削除時期。"
    title="データ｜因子札"
  >
    <main class="info-page" id="main">
      <section class="privacy-heading">
        <div class="privacy-slots">
          {Array.from({ length: 9 }, () => (
            <i />
          ))}
        </div>
        <div>
          <p class="eyebrow">DATA SLOTS</p>
          <h1>9桁と条件だけの保管枠。</h1>
          <p>アカウントもCookieも作りません。</p>
        </div>
      </section>
      <section class="data-grid">
        <article class="data-card keep">
          <h2>保存するもの</h2>
          <ul>
            <li>9桁、固定条件、短い補足</li>
            <li>匿名のブラウザー識別子</li>
            <li>コピー・フォロー確認・通報</li>
            <li>作成者用の管理鍵のハッシュ</li>
          </ul>
        </article>
        <article class="data-card never">
          <h2>保存しないもの</h2>
          <ul>
            <li>氏名、メール、電話、SNS</li>
            <li>画像、チャット、決済情報</li>
            <li>ゲームのログイン情報</li>
            <li>閲覧した他サイトの情報</li>
          </ul>
        </article>
      </section>
      <p class="retention-note">
        札は7日間。一度だけ最大7日延長できます。期限から7日後に札と反応を削除し、集計イベントは35日後に削除します。
      </p>
    </main>
  </Layout>
);

app.use("*", requestId());
app.use("*", async (c, next) => {
  await next();
  c.header(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  );
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
});

app.get("/", (c) => c.html(<Home />));
app.get("/board", (c) => c.html(<Board />));
app.get("/guide", (c) => c.html(<Guide />));
app.get("/safety", (c) => c.html(<Safety />));
app.get("/privacy", (c) => c.html(<Privacy />));
app.get("/f/:id", (c) => c.html(<ListingShell id={validateId(c.req.param("id"))} mode="public" />));
app.get("/m/:id", (c) => c.html(<ListingShell id={validateId(c.req.param("id"))} mode="manage" />));
app.get("/health", (c) => c.json({ ok: true, service: "inshi-fuda" }));
app.get("/sitemap.xml", (c) => {
  const urls = ["/", "/guide", "/safety", "/privacy"];
  return c.text(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((path) => `<url><loc>${canonicalOrigin}${path}</loc></url>`).join("")}</urlset>`,
    200,
    { "Content-Type": "application/xml; charset=utf-8" },
  );
});

app.get("/api/listings", async (c) => {
  const filters: Array<[string, string]> = [];
  const validators = {
    purpose: isListingPurpose,
    distance: isDistance,
    strategy: isStrategy,
    blue: isBlueFactor,
    red: isRedFactor,
  } as const;
  const columns = {
    purpose: "purpose",
    distance: "distance",
    strategy: "strategy",
    blue: "blue_factor",
    red: "red_factor",
  } as const;
  for (const key of Object.keys(validators) as Array<keyof typeof validators>) {
    const value = c.req.query(key);
    if (!value) continue;
    if (!validators[key](value)) throw new ApiError("invalid_filter", 400);
    filters.push([columns[key], value]);
  }
  const current = nowSeconds();
  const where = [
    "l.status IN ('active','full')",
    "l.expires_at > ?",
    ...filters.map(([column]) => `l.${column} = ?`),
  ];
  const query = `SELECT l.*, (SELECT COUNT(*) FROM listing_signals s WHERE s.listing_id=l.id AND s.kind='followed') AS followed_count, (SELECT COUNT(*) FROM listing_signals s WHERE s.listing_id=l.id AND s.kind='full') AS full_count FROM listings l WHERE ${where.join(" AND ")} ORDER BY followed_count DESC,l.updated_at DESC LIMIT 50`;
  const rows = await c.env.DB.prepare(query)
    .bind(current, ...filters.map(([, value]) => value))
    .all<ListingRow>();
  return c.json({
    listings: await Promise.all(rows.results.map((listing) => publicListing(c.env.DB, listing))),
  });
});

app.post("/api/listings", async (c) => {
  enforceSameOrigin(c);
  const actor = sessionId(c);
  const payload = objectPayload(await parseJson(c));
  if (payload.website !== "") throw new ApiError("invalid_request", 400);
  const trainerId = cleanText(payload, "trainerId", 9);
  if (!isTrainerId(trainerId)) throw new ApiError("invalid_trainerId", 400);
  const purpose = enumValue(payload, "purpose", isListingPurpose);
  const eventContext = enumValue(payload, "context", isEventContext);
  const distance = enumValue(payload, "distance", isDistance);
  const strategy = enumValue(payload, "strategy", isStrategy);
  const blueFactor = enumValue(payload, "blueFactor", isBlueFactor);
  const redFactor = enumValue(payload, "redFactor", isRedFactor);
  const representative = cleanText(payload, "representative", 32, {
    allowEmpty: true,
    blockUnsafe: true,
  });
  const uniqueFactor = cleanText(payload, "uniqueFactor", 32, {
    allowEmpty: true,
    blockUnsafe: true,
  });
  const whiteFactors = cleanText(payload, "whiteFactors", 100, {
    allowEmpty: true,
    blockUnsafe: true,
  });
  const supportName = cleanText(payload, "supportName", 40, {
    allowEmpty: true,
    blockUnsafe: true,
  });
  const note = cleanText(payload, "note", 80, { allowEmpty: true, blockUnsafe: true });
  const blueStars = integerValue(payload, "blueStars", 0, 9);
  const redStars = integerValue(payload, "redStars", 0, 9);
  const uniqueStars = integerValue(payload, "uniqueStars", 0, 9);
  const supportStage = integerValue(payload, "supportStage", 0, 4);
  if (
    (blueFactor === "none") !== (blueStars === 0) ||
    (redFactor === "none") !== (redStars === 0) ||
    (!uniqueFactor && uniqueStars !== 0)
  ) {
    throw new ApiError("invalid_factor_stars", 400);
  }
  const current = nowSeconds();
  const rate = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM listings WHERE creator_session_id = ? AND created_at >= ?",
  )
    .bind(actor, current - 86400)
    .first<{ count: number }>();
  if ((rate?.count ?? 0) >= 3) throw new ApiError("create_rate_limited", 429);
  const duplicate = await c.env.DB.prepare(
    "SELECT id FROM listings WHERE trainer_id = ? AND status IN ('active','full') AND expires_at > ?",
  )
    .bind(trainerId, current)
    .first();
  if (duplicate) throw new ApiError("trainer_id_already_listed", 409);
  const id = randomHex(16);
  const token = randomHex(32);
  const managerTokenHash = await sha256(token);
  const expiresAt = current + 7 * 86400;
  await c.env.DB.prepare(
    "INSERT INTO listings (id,manager_token_hash,creator_session_id,trainer_id,purpose,event_context,distance,strategy,representative,blue_factor,blue_stars,red_factor,red_stars,unique_factor,unique_stars,white_factors,support_name,support_stage,note,status,extensions,created_at,updated_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',0,?,?,?)",
  )
    .bind(
      id,
      managerTokenHash,
      actor,
      trainerId,
      purpose,
      eventContext,
      distance,
      strategy,
      representative,
      blueFactor,
      blueStars,
      redFactor,
      redStars,
      uniqueFactor,
      uniqueStars,
      whiteFactors,
      supportName,
      supportStage,
      note,
      current,
      current,
      expiresAt,
    )
    .run();
  await recordEvent(c, "listing_created", id, actor);
  return c.json(
    {
      id,
      publicUrl: `${canonicalOrigin}/f/${id}`,
      manageUrl: `${canonicalOrigin}/m/${id}#key=${token}`,
    },
    201,
  );
});

app.get("/api/listings/:id", async (c) =>
  c.json(await publicListing(c.env.DB, await getListing(c.env.DB, validateId(c.req.param("id"))))),
);
app.get("/api/listings/:id/manage", async (c) => {
  const listing = await managerListing(c, validateId(c.req.param("id")));
  return c.json({ ...(await publicListing(c.env.DB, listing)), extensions: listing.extensions });
});

app.post("/api/listings/:id/copy", async (c) => {
  enforceSameOrigin(c);
  objectPayload(await parseJson(c));
  const listing = await getListing(c.env.DB, validateId(c.req.param("id")));
  await recordEvent(c, "trainer_id_copied", listing.id);
  return c.json({ trainerId: listing.trainer_id });
});

for (const action of ["followed", "full"] as const) {
  app.post(`/api/listings/:id/${action}`, async (c) => {
    enforceSameOrigin(c);
    objectPayload(await parseJson(c));
    const actor = sessionId(c);
    const listing = await getListing(c.env.DB, validateId(c.req.param("id")));
    await c.env.DB.prepare(
      "INSERT OR IGNORE INTO listing_signals (listing_id,session_id,kind,created_at) VALUES (?,?,?,?)",
    )
      .bind(listing.id, actor, action, nowSeconds())
      .run();
    if (action === "followed") await recordEvent(c, "follow_confirmed", listing.id, actor);
    return c.json({ ok: true }, 202);
  });
}

app.post("/api/listings/:id/report", async (c) => {
  enforceSameOrigin(c);
  const actor = sessionId(c);
  const listing = await getListing(c.env.DB, validateId(c.req.param("id")));
  const payload = objectPayload(await parseJson(c));
  const reason = payload.reason;
  if (typeof reason !== "string" || !reportReasons.has(reason))
    throw new ApiError("invalid_reason", 400);
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO content_reports (listing_id,session_id,reason,created_at) VALUES (?,?,?,?)",
  )
    .bind(listing.id, actor, reason, nowSeconds())
    .run();
  const count = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM content_reports WHERE listing_id = ?",
  )
    .bind(listing.id)
    .first<{ count: number }>();
  if ((count?.count ?? 0) >= 3) {
    await c.env.DB.prepare(
      "UPDATE listings SET status = 'hidden', trainer_id = '000000000', updated_at = ? WHERE id = ?",
    )
      .bind(nowSeconds(), listing.id)
      .run();
  }
  return c.json({ ok: true }, 202);
});

app.patch("/api/listings/:id/manage", async (c) => {
  enforceSameOrigin(c);
  const id = validateId(c.req.param("id"));
  const listing = await managerListing(c, id);
  const payload = objectPayload(await parseJson(c));
  const keys = Object.keys(payload);
  if (keys.length !== 1) throw new ApiError("invalid_request", 400);
  if (keys[0] === "status") {
    const status = payload.status;
    if (status !== "active" && status !== "full" && status !== "closed")
      throw new ApiError("invalid_status", 400);
    await c.env.DB.prepare("UPDATE listings SET status = ?,updated_at = ? WHERE id = ?")
      .bind(status, nowSeconds(), id)
      .run();
    await recordEvent(c, "listing_managed", id, listing.creator_session_id);
    return c.json({ status });
  }
  if (keys[0] === "extend" && payload.extend === true) {
    if (listing.extensions >= 1) throw new ApiError("extension_used", 409);
    const expiresAt = extensionExpiry(listing.created_at, nowSeconds());
    await c.env.DB.prepare(
      "UPDATE listings SET extensions = 1,expires_at = ?,updated_at = ? WHERE id = ?",
    )
      .bind(expiresAt, nowSeconds(), id)
      .run();
    await recordEvent(c, "listing_managed", id, listing.creator_session_id);
    return c.json({
      daysRemaining: daysRemaining(expiresAt, nowSeconds()),
      expiresAt,
      extensions: 1,
    });
  }
  throw new ApiError("invalid_request", 400);
});

app.delete("/api/listings/:id", async (c) => {
  enforceSameOrigin(c);
  const id = validateId(c.req.param("id"));
  await managerListing(c, id);
  await c.env.DB.prepare("DELETE FROM listings WHERE id = ?").bind(id).run();
  return c.json({ deleted: true });
});

app.post("/api/telemetry", async (c) => {
  enforceSameOrigin(c);
  const payload = objectPayload(await parseJson(c));
  const name = payload.name;
  if (
    typeof name !== "string" ||
    !telemetryNames.has(name) ||
    name === "listing_created" ||
    name === "trainer_id_copied" ||
    name === "follow_confirmed" ||
    name === "listing_managed"
  ) {
    throw new ApiError("invalid_event", 400);
  }
  await recordEvent(c, name);
  return c.json({ ok: true }, 202);
});

app.onError((error, c) => {
  if (error instanceof ApiError)
    return c.json({ error: error.code, requestId: c.get("requestId") }, error.status);
  console.error(
    JSON.stringify({
      error: error instanceof Error ? error.message : "unknown",
      requestId: c.get("requestId"),
    }),
  );
  return c.json({ error: "internal_error", requestId: c.get("requestId") }, 500);
});

app.notFound(async (c) => {
  if (c.req.path.startsWith("/api/")) return c.json({ error: "not_found" }, 404);
  const response = await c.env.ASSETS.fetch(c.req.raw);
  if (response.status !== 404) return response;
  return c.html(
    <Layout
      canonical={canonicalOrigin + c.req.path}
      description="ページが見つかりません。"
      noindex
      title="見つかりません｜因子札"
    >
      <main class="not-found" id="main">
        <FactorVisual />
        <h1>札が見つかりません</h1>
        <a class="primary" href="/board">
          公開盤へ戻る
        </a>
      </main>
    </Layout>,
    404,
  );
});

export const scheduled = async (
  _controller: ScheduledEvent,
  env: Bindings,
  _context: ExecutionContext,
) => {
  const current = nowSeconds();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM listings WHERE expires_at < ?").bind(current - 7 * 86400),
    env.DB.prepare("DELETE FROM product_events WHERE created_at < ?").bind(current - 35 * 86400),
  ]);
};

export { app };
export default { fetch: app.fetch, scheduled };
