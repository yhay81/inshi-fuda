import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Miniflare } from "miniflare";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { app, scheduled, type Bindings } from "../src/worker";

const migrationPath = fileURLToPath(new URL("../migrations/0001_listings.sql", import.meta.url));
const appScriptPath = fileURLToPath(new URL("../public/app.js", import.meta.url));
const boardScriptPath = fileURLToPath(new URL("../public/board.js", import.meta.url));
const listingScriptPath = fileURLToPath(new URL("../public/listing.js", import.meta.url));
const ogPath = fileURLToPath(new URL("../public/og.svg", import.meta.url));
const stylesPath = fileURLToPath(new URL("../public/styles.css", import.meta.url));
const wranglerPath = fileURLToPath(new URL("../wrangler.jsonc", import.meta.url));
const origin = "http://localhost";
const sessions = [
  "a2d0e2f2-66fd-4fd4-8e87-b0ef67ad194a",
  "b3d0e2f2-66fd-4fd4-8e87-b0ef67ad194b",
  "c4d0e2f2-66fd-4fd4-8e87-b0ef67ad194c",
  "d5d0e2f2-66fd-4fd4-8e87-b0ef67ad194d",
  "e6d0e2f2-66fd-4fd4-8e87-b0ef67ad194e",
  "f7d0e2f2-66fd-4fd4-8e87-b0ef67ad194f",
];

let miniflare: Miniflare;
let bindings: Bindings;

const headers = (session = sessions[0], key = "", qa = false) => ({
  "content-type": "application/json",
  origin,
  "x-inshi-key": key,
  "x-inshi-qa": qa ? "1" : "0",
  "x-inshi-session": session,
});

const validListing = (overrides: Record<string, unknown> = {}) => ({
  blueFactor: "power",
  blueStars: 9,
  context: "champions",
  distance: "middle",
  note: "右回りもあります",
  purpose: "both",
  redFactor: "middle",
  redStars: 6,
  representative: "代表ウマ娘",
  strategy: "betweener",
  supportName: "サポートカード",
  supportStage: 4,
  trainerId: "123456789",
  uniqueFactor: "固有因子",
  uniqueStars: 3,
  website: "",
  whiteFactors: "URAシナリオ、右回り",
  ...overrides,
});

const keyFromUrl = (url: string) =>
  new URLSearchParams(new URL(url, origin).hash.slice(1)).get("key") ?? "";

const createListing = async (
  overrides: Record<string, unknown> = {},
  session = sessions[0],
  qa = false,
) => {
  const response = await app.request(
    "/api/listings",
    {
      body: JSON.stringify(validListing(overrides)),
      headers: headers(session, "", qa),
      method: "POST",
    },
    bindings,
  );
  expect(response.status).toBe(201);
  const body = await response.json<{ id: string; manageUrl: string; publicUrl: string }>();
  return { ...body, managerKey: keyFromUrl(body.manageUrl) };
};

const postEmpty = (path: string, session = sessions[1]) =>
  app.request(path, { body: "{}", headers: headers(session), method: "POST" }, bindings);

beforeEach(async () => {
  miniflare = new Miniflare({
    workers: [
      {
        config: {
          name: "",
          compatibilityDate: "2026-07-27",
          env: { DB: { type: "d1", id: "inshi-fuda-test" } },
          manifest: {
            mainModule: "index.mjs",
            modules: {
              "index.mjs": {
                type: "esm",
                contents: "export default { fetch() { return new Response('test') } }",
              },
            },
          },
        },
      },
    ],
  });
  const database = await miniflare.getD1Database("DB");
  const migration = await readFile(migrationPath, "utf8");
  for (const statement of migration
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)) {
    await database.prepare(statement).run();
  }
  bindings = {
    ASSETS: { fetch: async () => new Response("asset", { status: 404 }) } as unknown as Fetcher,
    DB: database as unknown as D1Database,
  };
});

afterEach(async () => miniflare.dispose());

describe("public pages", () => {
  it.each([
    ["/", 'class="factor-visual"', "https://inshi-fuda.yhay81.com/"],
    ["/guide", 'class="guide-cards"', "https://inshi-fuda.yhay81.com/guide"],
    ["/safety", 'class="data-grid"', "https://inshi-fuda.yhay81.com/safety"],
    ["/privacy", 'class="privacy-slots"', "https://inshi-fuda.yhay81.com/privacy"],
  ])("%s returns a product-specific surface", async (path, marker, canonical) => {
    const response = await app.request(path, undefined, bindings);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain(marker);
    expect(html).toContain(`href="${canonical}" rel="canonical"`);
    expect(html).toContain("因子札");
    expect(html).not.toMatch(/仮説|成功条件|市場スコア|移行候補/u);
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("publishes only four indexable pages and a named health response", async () => {
    const xml = await (await app.request("/sitemap.xml", undefined, bindings)).text();
    expect(xml.match(/<loc>/gu)).toHaveLength(4);
    expect(xml).not.toMatch(/\/board|\/f\/|\/m\//u);
    expect(await (await app.request("/health", undefined, bindings)).json()).toEqual({
      ok: true,
      service: "inshi-fuda",
    });
  });

  it("marks board, listing, and manager screens noindex", async () => {
    const listing = await createListing();
    for (const [path, marker] of [
      ["/board", 'data-board-results="true"'],
      [`/f/${listing.id}`, 'data-mode="public"'],
      [`/m/${listing.id}`, 'data-mode="manage"'],
    ]) {
      const html = await (await app.request(path, undefined, bindings)).text();
      expect(html).toContain('content="noindex,nofollow" name="robots"');
      expect(html).toContain(marker);
    }
  });
});

describe("listing creation and search", () => {
  it("creates a listing without leaking its manager key", async () => {
    const listing = await createListing();
    const publicResponse = await app.request(`/api/listings/${listing.id}`, undefined, bindings);
    expect(publicResponse.status).toBe(200);
    expect(await publicResponse.text()).not.toContain(listing.managerKey);
    expect(
      (await app.request(`/api/listings/${listing.id}/manage`, { headers: headers() }, bindings))
        .status,
    ).toBe(403);
    expect(
      (
        await app.request(
          `/api/listings/${listing.id}/manage`,
          { headers: headers(sessions[0], listing.managerKey) },
          bindings,
        )
      ).status,
    ).toBe(200);
  });

  it("returns exact fixed-field filters and escapes page content", async () => {
    const first = await createListing({ note: "<右回り>", trainerId: "123456789" });
    await createListing(
      {
        blueFactor: "speed",
        distance: "sprint",
        note: "短距離",
        trainerId: "987654321",
      },
      sessions[1],
    );
    const response = await app.request(
      "/api/listings?purpose=both&distance=middle&strategy=betweener&blue=power&red=middle",
      undefined,
      bindings,
    );
    const body = await response.json<{ listings: Array<{ id: string; note: string }> }>();
    expect(body.listings).toEqual([expect.objectContaining({ id: first.id, note: "<右回り>" })]);
    const home = await (await app.request("/", undefined, bindings)).text();
    expect(home).not.toContain("<右回り>");
  });

  it.each([
    [{ trainerId: "12345678A" }, "invalid_trainerId"],
    [{ blueFactor: "none", blueStars: 3 }, "invalid_factor_stars"],
    [{ note: "https://example.com" }, "unsafe_note"],
    [{ representative: "Discord: sample" }, "unsafe_representative"],
    [{ whiteFactors: "BOTで自動操作" }, "unsafe_whiteFactors"],
    [{ website: "filled" }, "invalid_request"],
  ])("rejects invalid or unsafe listing input %#", async (overrides, error) => {
    const response = await app.request(
      "/api/listings",
      {
        body: JSON.stringify(validListing(overrides)),
        headers: headers(),
        method: "POST",
      },
      bindings,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error });
  });

  it("rejects cross-origin creation and invalid filters", async () => {
    const response = await app.request(
      "/api/listings",
      {
        body: JSON.stringify(validListing()),
        headers: { ...headers(), origin: "https://evil.example" },
        method: "POST",
      },
      bindings,
    );
    expect(response.status).toBe(403);
    expect((await app.request("/api/listings?distance=ocean", undefined, bindings)).status).toBe(
      400,
    );
  });

  it("blocks a duplicate active ID and the fourth creation in 24 hours", async () => {
    await createListing();
    const duplicate = await app.request(
      "/api/listings",
      {
        body: JSON.stringify(validListing()),
        headers: headers(sessions[1]),
        method: "POST",
      },
      bindings,
    );
    expect(await duplicate.json()).toMatchObject({ error: "trainer_id_already_listed" });
    await createListing({ trainerId: "100000001" });
    await createListing({ trainerId: "100000002" });
    const limited = await app.request(
      "/api/listings",
      {
        body: JSON.stringify(validListing({ trainerId: "100000003" })),
        headers: headers(),
        method: "POST",
      },
      bindings,
    );
    expect(limited.status).toBe(429);
  });
});

describe("visitor signals", () => {
  it("returns and records a copied trainer ID", async () => {
    const listing = await createListing();
    const response = await postEmpty(`/api/listings/${listing.id}/copy`);
    expect(await response.json()).toEqual({ trainerId: "123456789" });
    const event = await bindings.DB.prepare(
      "SELECT name,listing_id,is_qa FROM product_events WHERE name = 'trainer_id_copied'",
    ).first<{ is_qa: number; listing_id: string; name: string }>();
    expect(event).toMatchObject({
      is_qa: 0,
      listing_id: listing.id,
      name: "trainer_id_copied",
    });
  });

  it("keeps followed and full signals idempotent", async () => {
    const listing = await createListing();
    for (const action of ["followed", "followed", "full", "full"]) {
      expect((await postEmpty(`/api/listings/${listing.id}/${action}`)).status).toBe(202);
    }
    const state = await (
      await app.request(`/api/listings/${listing.id}`, undefined, bindings)
    ).json<{ followedCount: number; fullCount: number }>();
    expect(state).toMatchObject({ followedCount: 1, fullCount: 1 });
  });

  it("hides a listing and erases its ID after three distinct reports", async () => {
    const listing = await createListing();
    for (let index = 1; index <= 3; index += 1) {
      const response = await app.request(
        `/api/listings/${listing.id}/report`,
        {
          body: JSON.stringify({ reason: "unsafe" }),
          headers: headers(sessions[index]),
          method: "POST",
        },
        bindings,
      );
      expect(response.status).toBe(202);
    }
    expect((await app.request(`/api/listings/${listing.id}`, undefined, bindings)).status).toBe(
      404,
    );
    const hidden = await bindings.DB.prepare("SELECT trainer_id,status FROM listings WHERE id = ?")
      .bind(listing.id)
      .first<{ status: string; trainer_id: string }>();
    expect(hidden).toEqual({ status: "hidden", trainer_id: "000000000" });
  });
});

describe("manager controls and retention", () => {
  it("changes state and allows only one extension", async () => {
    const listing = await createListing();
    const manage = (body: unknown) =>
      app.request(
        `/api/listings/${listing.id}/manage`,
        {
          body: JSON.stringify(body),
          headers: headers(sessions[0], listing.managerKey),
          method: "PATCH",
        },
        bindings,
      );
    expect(await (await manage({ status: "full" })).json()).toEqual({ status: "full" });
    expect(await (await manage({ extend: true })).json()).toMatchObject({ extensions: 1 });
    expect((await manage({ extend: true })).status).toBe(409);
  });

  it("deletes a listing with only the correct manager key", async () => {
    const listing = await createListing();
    const denied = await app.request(
      `/api/listings/${listing.id}`,
      { headers: headers(sessions[0], "0".repeat(64)), method: "DELETE" },
      bindings,
    );
    expect(denied.status).toBe(403);
    const deleted = await app.request(
      `/api/listings/${listing.id}`,
      { headers: headers(sessions[0], listing.managerKey), method: "DELETE" },
      bindings,
    );
    expect(deleted.status).toBe(200);
    expect(
      await bindings.DB.prepare("SELECT id FROM listings WHERE id = ?").bind(listing.id).first(),
    ).toBeNull();
  });

  it("keeps QA events separate and rejects unknown telemetry", async () => {
    const unknown = await app.request(
      "/api/telemetry",
      {
        body: JSON.stringify({ name: "contact_captured" }),
        headers: headers(),
        method: "POST",
      },
      bindings,
    );
    expect(unknown.status).toBe(400);
    await createListing({}, sessions[0], true);
    const rows = await bindings.DB.prepare(
      "SELECT is_qa,COUNT(*) AS count FROM product_events GROUP BY is_qa",
    ).all<{ count: number; is_qa: number }>();
    expect(rows.results).toEqual([{ count: 1, is_qa: 1 }]);
  });

  it("removes listings seven days after expiry and events after 35 days", async () => {
    const listing = await createListing();
    await bindings.DB.prepare("UPDATE listings SET expires_at = 1 WHERE id = ?")
      .bind(listing.id)
      .run();
    await bindings.DB.prepare("UPDATE product_events SET created_at = 1").run();
    await scheduled({} as ScheduledEvent, bindings, {} as ExecutionContext);
    expect(
      await bindings.DB.prepare("SELECT id FROM listings WHERE id = ?").bind(listing.id).first(),
    ).toBeNull();
    expect(await bindings.DB.prepare("SELECT id FROM product_events").first()).toBeNull();
  });

  it("keeps the static release code-safe and visually product-specific", async () => {
    const [appScript, boardScript, listingScript, styles, wrangler, og] = await Promise.all([
      readFile(appScriptPath, "utf8"),
      readFile(boardScriptPath, "utf8"),
      readFile(listingScriptPath, "utf8"),
      readFile(stylesPath, "utf8"),
      readFile(wranglerPath, "utf8"),
      stat(ogPath),
    ]);
    expect(appScript + boardScript + listingScript).not.toMatch(/innerHTML|eval\(|new Function/u);
    expect(styles).not.toMatch(/gradient/iu);
    expect(wrangler).not.toContain("TO_BE_CREATED");
    expect(og.size).toBeGreaterThan(2500);
  });
});
