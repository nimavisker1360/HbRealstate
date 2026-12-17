import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { MongoClient, ObjectId } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { config, account, hash, DAY } from "../services/discovery/provider.js";
import {
  init,
  locked,
  transition,
  current,
  statusOf,
  reserveSearch,
  reserveAI,
  defaults,
  cleanup,
} from "../services/discovery/store.js";
import {
  seeds,
  paramsFor,
  dailyPlan,
} from "../services/discovery/templates.js";
import {
  candidate,
  evaluate,
  schema,
  validateAnalysis,
  sanitize,
  safeUrl,
} from "../services/discovery/analysis.js";
import {
  confirmAvailability,
  inventory,
  inventoryRow,
  matches,
} from "../services/discovery/matching.js";
import { runSearch, storeResults } from "../services/discovery/jobs.js";
import { analyze } from "../services/discovery/ai.js";
import { review } from "../services/discovery/review.js";
import { dashboard } from "../services/discovery/dashboard.js";

let mongo, client, router, app;
const cfg = { ...config({}), ai: true, enabled: true };
const q = seeds[0],
  settings = defaults(cfg);
const post = {
  link: "https://www.facebook.com/groups/a/posts/123/?fbclid=abc",
  title: "Looking for a professional real estate agent.",
  snippet: "I am planning to buy a house in Istanbul. +90 555 123 4567",
};
const analysis = {
  ...Object.fromEntries(schema.required.map((k) => [k, null])),
  classification: "AGENT_REQUEST",
  confidence: 85,
  purchaseIntent: true,
  agentRequested: true,
  city: "Istanbul",
  propertyType: "House",
  requiresVerification: true,
  reason: "Explicit request",
};
const result = candidate(post, q, settings);
const provider = { remaining: 242, renewal: null };
before(async () => {
  mongo = await MongoMemoryServer.create({
    instance: { launchTimeout: 60000 },
  });
  process.env.DATABASE_URL_DIRECT = mongo.getUri("test");
  process.env.SERPAPI_API_KEY = "mock";
  process.env.OPENAI_API_KEY = "mock";
  process.env.HB_AI_MODEL = cfg.model;
  process.env.HB_CRON_ENABLED = "false";
  client = await MongoClient.connect(mongo.getUri());
  router = (await import("../routes/discoveryRoute.js")).createDiscoveryRouter;
  app = (await import("../app.js")).default;
});
after(async () => {
  await client?.close();
  await mongo?.stop();
});
let n = 0;
async function pilot() {
  const c = await init(client.db("test" + n++));
  await transition(c, "start", cfg);
  return c;
}
test("missing key", () => assert.rejects(account(""), /missing/));
test("invalid key", () =>
  assert.rejects(
    account("mock", async () => ({ status: 401 })),
    /rejected/,
  ));
test("free account only and allowlist", async () => {
  const info = await account("secret", async (u) => {
    assert.equal(u.pathname, "/account.json");
    return {
      ok: true,
      json: async () => ({
        api_key: "secret",
        account_email: "private",
        plan_name: "Free",
        total_searches_left: 41,
      }),
    };
  });
  assert.equal(info.remaining, 41);
  assert.doesNotMatch(JSON.stringify(info), /private|secret/);
});
for (const [key, value] of [
  ["daily", 3],
  ["monthly", 2],
  ["total", 4],
]) {
  test(key + " atomic concurrent quota", async () => {
    const c = await pilot();
    await locked(c, async (owner) => {
      const requests = Array.from({ length: 12 }, (_, i) =>
        reserveSearch(
          c,
          owner,
          hash(String(i)),
          { ...cfg, [key]: value },
          provider,
        ),
      );
      assert.equal(
        (await Promise.allSettled(requests)).filter(
          (r) => r.status === "fulfilled",
        ).length,
        value,
      );
    });
  });
}
test("provider exhaustion and simultaneous job locks", async () => {
  const c = await pilot();
  await locked(c, async (owner) => {
    await assert.rejects(
      locked(c, () => {}),
      /running/,
    );
    await assert.rejects(reserveSearch(c, owner, "k", cfg, { remaining: 0 }));
    await reserveSearch(c, owner, "k", cfg, { remaining: 1 });
    await assert.rejects(reserveSearch(c, owner, "k2", cfg, { remaining: 1 }));
  });
});
test("templates, rotation and language settings", () => {
  assert.equal(seeds.length, 37);
  assert.equal(dailyPlan(seeds, settings, 0).length, 7);
  assert.notEqual(dailyPlan(seeds, settings, 1)[0], q);
  for (const seed of seeds)
    assert.equal(paramsFor(seed, settings).hl, seed.language);
  assert.throws(() => paramsFor({ partner: true }, settings));
});
test("same post ID, different URL and possible cross-post", async () => {
  const c = await pilot();
  let calls = 0;
  const providers = {
    account: async () => provider,
    search: async () => {
      calls++;
      return [
        post,
        { ...post, link: "https://m.facebook.com/groups/b/permalink/123/" },
        { ...post, link: post.link.replace("123", "124") },
      ];
    },
  };
  await locked(c, async (owner) => {
    const counts = await runSearch(c, owner, q, 0, cfg, "admin", providers);
    assert.equal(counts.duplicates, 1);
    assert.equal(counts.added, 2);
    assert.equal(
      await c.results.countDocuments({ possibleDuplicate: result._id }),
      1,
    );
    await assert.rejects(runSearch(c, owner, q, 0, cfg, "admin", providers));
    await runSearch(c, owner, q, 1, cfg, "admin", providers);
    assert.equal(calls, 2);
  });
  assert.equal((await dashboard(c)).metrics.duplicates, 4);
});
test("contact sanitization, unsafe URL and private group", () => {
  assert.doesNotMatch(sanitize("a@b.com ۰۹۱۲۳۴۵۶۷۸۹"), /@|۰/);
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(
    candidate({ ...post, snippet: "Private group" }, q, settings),
    undefined,
  );
  assert.equal(
    candidate(
      { ...post, link: "https://facebook.com.attacker.org/groups/a/posts/123" },
      q,
      settings,
    ),
    undefined,
  );
});
for (const [snippet, classification] of [
  ["Selling my house", "PROPERTY_SELLER"],
  ["Ev alacağım için arabamı satıyorum", "UNRELATED"],
  ["Esenyurtta sahibinden satılık daire arıyorum", "OWNER_ONLY"],
]) {
  test(classification + " excluded", () => {
    const o = candidate({ ...post, snippet }, q, settings);
    const e = evaluate({ ...o, analysis });
    assert.equal(e.classification, classification);
    assert.equal(e.qualified, false);
  });
}
test("structured buyer classification, usage reconciliation and score", async () => {
  const c = await pilot();
  await storeResults(c, q, settings, [post], "job");
  await locked(c, async (owner) => {
    const ok = await analyze(
      c,
      owner,
      result,
      settings,
      cfg,
      async (payload) => {
        assert.doesNotMatch(JSON.stringify(payload), /555|facebook.com/);
        return {
          choices: [{ message: { content: JSON.stringify(analysis) } }],
          usage: { prompt_tokens: 100, completion_tokens: 50 },
        };
      },
    );
    assert.equal(ok, true);
  });
  const o = await c.results.findOne();
  assert.equal(evaluate(o).score, 70);
  assert.equal(o.status, "Pending");
  assert.equal((await c.ai.findOne()).amount, 45000);
  assert.throws(() => validateAnalysis({ ...analysis, confidence: 105 }));
  assert.throws(() => validateAnalysis({ ...analysis, extra: true }));
});
test("AI budget and candidate cap", async () => {
  const c = await pilot();
  await locked(c, async (owner) => {
    assert.equal(await reserveAI(c, owner, settings, 6e9), null);
    const outcomes = await Promise.all(
      Array.from({ length: 25 }, () => reserveAI(c, owner, settings, 1)),
    );
    assert.equal(outcomes.filter(Boolean).length, 20);
  });
});
test("pause, resume, expiry and terminal stop", async () => {
  const c = await pilot();
  assert.equal(
    statusOf(await current(c), new Date(Date.now() + 15 * DAY)),
    "Expired",
  );
  await transition(c, "pause");
  await locked(c, (owner) =>
    assert.rejects(reserveSearch(c, owner, "key", cfg, provider)),
  );
  await transition(c, "resume");
  await transition(c, "stop");
  await assert.rejects(transition(c, "start", cfg));
});
const p = {
  _id: "1",
  title: "House",
  price: 100,
  currency: "USD",
  published: true,
  propertyType: "sale",
  category: "house",
  updatedAt: new Date(Date.now() - 5000),
  city: "Istanbul",
};
const row = inventoryRow(p, {
  expires: new Date(Date.now() + DAY),
  checkedAt: new Date(),
});
test("currency mismatch and unknown currency", () => {
  for (const currency of ["EUR", null])
    assert.equal(
      matches(
        { ...result, analysis: { ...analysis, budgetMax: 150, currency } },
        [row],
      ).length,
      0,
    );
});
test("verified property matching maximum five", () =>
  assert.equal(matches({ ...result, analysis }, Array(7).fill(row)).length, 5));
test("missing availability", () =>
  assert.deepEqual(matches({ ...result, analysis }, [inventoryRow(p)]), []));

const home = {
  ...p,
  _id: "abcdef0123456789abcdef01",
  title: "Garden residence",
  category: "apartment",
  price: 315000,
  country: "Turkey TR",
  city: "İstanbul",
  address: "Üsküdar / Altunizade Mh.",
  rooms: "2+1",
  area: { net: 92, gross: 115 },
  buildingAge: 0,
  image: "https://example.com/home.jpg",
};
const checked = { checkedAt: new Date(), expires: new Date(Date.now() + DAY) };
const buyer = (requirements) => ({
  analysis: { classification: "DIRECT_BUYER", purchaseIntent: true },
  requirements,
});
const findHomes = (a, listings) =>
  matches(
    buyer(a),
    listings.map((listing) => inventoryRow(listing, checked)),
  );

test("inventory reads legacy public records, drafts and rentals without changing Residency", async () => {
  const c = await init(client.db("inventory"));
  const collection = c.db.collection("Residency");
  const legacy = {
    ...home,
    _id: new ObjectId(),
    userEmail: "private@example.com",
  };
  delete legacy.published;
  await collection.insertMany([
    legacy,
    { ...home, _id: new ObjectId(), published: false },
    { ...home, _id: new ObjectId(), propertyType: "rent" },
  ]);
  const before = await collection.find().toArray();
  const rows = await inventory(c);
  assert.equal(rows.length, 3);
  assert.equal(rows.filter((r) => r.published).length, 2);
  assert.equal(
    rows.filter((r) => r.availability === "Awaiting confirmation").length,
    3,
  );
  assert.equal(await c.inventory.countDocuments(), 0);
  assert.doesNotMatch(JSON.stringify(rows), /private@example/);
  const id = String(legacy._id);
  await confirmAvailability(c, id, "admin", true, "apartment");
  const manual = await c.inventory.findOne({ _id: id });
  assert.equal(manual.validUntil - manual.checkedAt, DAY);
  assert.equal(
    matches(buyer({ city: "Istanbul" }), await inventory(c))[0].id,
    id,
  );
  await c.inventory.updateOne(
    { _id: id },
    { $set: { validUntil: new Date(Date.now() - DAY) } },
  );
  await cleanup(c, 30);
  assert.equal(
    (await inventory(c)).find((r) => r.id === id).availability,
    "Expired",
  );
  await confirmAvailability(c, id, "admin", false);
  assert.deepEqual(await collection.find().toArray(), before);
  assert.equal((await current(c)).status, "Idle");
});

test("multilingual names, nested location, media and zero building age", () => {
  const r = inventoryRow({
    ...home,
    title: { en: "  ", tr: "Bahçeli daire" },
    title_ru: "Квартира",
    addressDetails: {
      city: "Bursa",
      district: "Nilüfer",
      neighborhood: "Görükle",
    },
    image: "javascript:alert(1)",
    images: ["https://example.com/a.jpg"],
  });
  assert.equal(r.title, "Bahçeli daire");
  assert.equal(r.titles.ru, "Квартира");
  assert.equal(r.city, "Bursa");
  assert.equal(r.district, "Nilüfer");
  assert.equal(r.neighborhood, "Görükle");
  assert.equal(r.image, "https://example.com/a.jpg");
  assert.equal(r.buildingAge, 0);
  assert.equal(r.quality, "Complete");
  assert.equal(r.url, "/listing/" + home._id);
  assert.equal(r.available, false);
});

test("unknown fields remain null, bedroom counts and unit codes never invent layouts", () => {
  const r = inventoryRow({
    title: {},
    rooms: " ",
    price: "0",
    facilities: { bedrooms: 2 },
    area: { net: 0 },
    dairePlanlari: [{ tip: "V6" }, { tip: "Garden" }],
  });
  for (const k of [
    "id",
    "title",
    "rooms",
    "currency",
    "price",
    "area",
    "buildingAge",
    "url",
    "image",
  ])
    assert.equal(r[k], null, k);
  assert.equal(r.bedrooms, 2);
  assert.equal(r.quality, "Missing information");
  assert.ok(r.missingPrice && r.missingFields.includes("rooms"));
});

test("Istanbul apartment buyer requires the right district, net area, layout and currency", () => {
  const needs = {
    country: "Türkiye",
    city: "Istanbul",
    district: "Uskudar",
    neighborhood: "Altunizade Mh.",
    propertyType: "flat",
    rooms: "2 + 1",
    budgetMax: 320000,
    currency: "USD",
    minArea: 90,
  };
  assert.equal(findHomes(needs, [home]).length, 1);
  for (const change of [
    { price: 0 },
    { price: null },
    { price: 330000 },
    { currency: "TRY" },
    { currency: null },
    { address: "Şişli" },
    { rooms: null },
    { category: "residential" },
    { area: { net: 80, gross: 120 } },
  ])
    assert.deepEqual(findHomes(needs, [{ ...home, ...change }]), []);
});

test("villa, office, commercial and land searches respect the requested category", () => {
  const listings = ["villa", "office", "commercial", "land"].map(
    (category) => ({
      ...home,
      category,
      rooms: category === "villa" ? "4+1" : null,
      currency: "TRY",
      price: 21000000,
      area: { gross: 260 },
    }),
  );
  for (const propertyType of ["villa", "office", "commercial", "land"]) {
    const found = findHomes(
      {
        propertyType,
        city: "Istanbul",
        currency: "TRY",
        budgetMax: 23000000,
        minArea: 250,
      },
      listings,
    );
    assert.deepEqual(
      found.map((r) => r.type),
      propertyType === "commercial" ? ["office", "commercial"] : [propertyType],
    );
  }
  assert.equal(inventoryRow(listings[3]).quality, "Complete");
});

const project = {
  ...home,
  propertyType: "local-project",
  category: "residential",
  projectName: "Park Towers",
  title: "",
  rooms: null,
  price: 0,
  area: { gross: 0, net: 0 },
  dairePlanlari: [
    { tip: "OFFICE", metrekare: 50, fiyatUSD: 165000 },
    { tip: "1+1", metrekare: 70, fiyatUSD: 210000 },
    { tip: "2+1 DBX", metrekare: 120, fiyatUSD: 420000, fiyatEUR: 385000 },
  ],
  projeHakkinda: {
    specialOffers: [
      { enabled: true, roomType: "3+1", areaM2: 160, priceGBP: 470000 },
      { enabled: false, roomType: "5+1", areaM2: 500, priceGBP: 500000 },
    ],
  },
};
test("project layouts, plan prices and offers are separate from a zero listing price", () => {
  const r = inventoryRow(project);
  assert.equal(r.title, "Park Towers");
  assert.equal(r.rooms, "1+1, 2+1, 3+1");
  assert.equal(r.areaMin, 50);
  assert.equal(r.areaMax, 160);
  assert.equal(r.price, null);
  assert.equal(r.url, "/projects/" + home._id);
  assert.equal(r.missingPrice, true);
  const needs = {
    propertyType: "investment project",
    city: "Istanbul",
    rooms: "2+1",
    minArea: 100,
    budgetMax: 400000,
    currency: "EUR",
  };
  const [unit] = findHomes(needs, [project]);
  assert.equal(unit.price, 385000);
  assert.equal(unit.area, 120);
  assert.equal(unit.rooms, "2+1");
  assert.equal(unit.priceSource, "Floor plan");
  assert.deepEqual(findHomes({ ...needs, currency: "USD" }, [project]), []);
  assert.deepEqual(
    findHomes({ ...needs, rooms: "1+1", currency: "USD" }, [project]),
    [],
  );
  assert.equal(
    findHomes({ ...needs, rooms: "3+1", currency: "GBP", budgetMax: 480000 }, [
      project,
    ])[0].priceSource,
    "Special offer",
  );
  assert.equal(
    findHomes({ propertyType: "office", budgetMax: 180000, currency: "USD" }, [
      project,
    ])[0].area,
    50,
  );
});

test("publication, commercial checks and buyer eligibility are independent", () => {
  for (const change of [{ published: false }, { propertyType: "rent" }]) {
    const r = inventoryRow({ ...home, ...change }, checked);
    assert.equal(r.availability, "Available");
    assert.deepEqual(matches(buyer({ city: "Istanbul" }), [r]), []);
  }
  for (const change of [
    { sold: true },
    { available: false },
    { updatedAt: new Date(Date.now() + 1000) },
  ])
    assert.deepEqual(
      findHomes({ city: "Istanbul" }, [{ ...home, ...change }]),
      [],
    );
  const expired = inventoryRow(home, {
    ...checked,
    type: "villa",
    expires: new Date(0),
  });
  assert.equal(expired.availability, "Expired");
  assert.equal(expired.type, "apartment");
  assert.equal(expired.available, false);
});
test("CRM permission and idempotency, retention preserves customer", async () => {
  const c = await pilot();
  await c.results.insertOne({
    ...result,
    status: "Verified",
    analysis,
    createdAt: new Date(0),
  });
  const b = {
    action: "convert",
    terms: true,
    processing: true,
    basis: "Documented permission",
  };
  await assert.rejects(review(c, result._id, b, "admin"));
  await review(c, result._id, { ...b, contact: true }, "admin");
  await assert.rejects(review(c, result._id, { ...b, contact: true }, "admin"));
  await cleanup(c, 1);
  assert.equal(await c.results.countDocuments(), 0);
  assert.equal(await c.db.collection("ContactMessage").countDocuments(), 1);
});
async function get(server, path) {
  const listener = server.listen(0, "127.0.0.1");
  await new Promise((resolve) => listener.once("listening", resolve));
  try {
    return (await fetch("http://127.0.0.1:" + listener.address().port + path))
      .status;
  } finally {
    listener.close();
  }
}
test("unauthorized including cron", async () => {
  for (const path of [
    "/api/discovery",
    "/api/discovery/cron/start",
    "/api/user/admin/allUsers",
  ])
    assert.equal(await get(app, path), 401);
});
test("suspended administrator", async () => {
  const server = express();
  server.use(
    router({
      jwt: (_r, _s, next) => next(),
      admin: (req, _s, next) => {
        req.adminUser = { isAdmin: true, status: "SUSPENDED" };
        next();
      },
    }),
  );
  assert.equal(await get(server, "/"), 403);
});
test("existing sales agent scoring and route", async () => {
  const { scoreLead } = await import(
    "../services/aiSalesAgent/leadScoringService.js"
  );
  assert.equal(scoreLead({}).qualified, false);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const res = await fetch(
      "http://127.0.0.1:" +
        server.address().port +
        "/api/ai-agent/chat/message",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      },
    );
    assert.equal(res.status, 400);
  } finally {
    server.close();
  }
});
test("manual review when AI disabled and source denial", async () => {
  const c = await pilot();
  await c.results.insertOne(result);
  await review(
    c,
    result._id,
    {
      action: "requirements",
      requirements: { city: "Istanbul", budgetMax: "150", currency: "usd" },
    },
    "tester",
  );
  await review(c, result._id, { action: "verify", checked: true }, "tester");
  assert.equal(matches(await c.results.findOne(), [row]).length, 1);
  const permitted = { ...settings, sources: ["Public", "Expat"] };
  assert.throws(
    () =>
      paramsFor(
        { ...q, source: "Public" },
        { ...settings, sources: ["Public"] },
      ),
    /No permitted/,
  );
  assert.doesNotMatch(
    paramsFor({ ...q, source: "Public" }, permitted).q,
    /facebook/,
  );
  assert.equal(
    candidate(post, { ...q, source: "Public" }, permitted),
    undefined,
  );
});
test("active admin API from activation through search, AI, history and pause with mocked HTTP", async () => {
  const db = client.db("http");
  const server = express();
  server.use(express.json());
  server.use(
    router({
      connect: async () => db,
      jwt: (_r, _s, next) => next(),
      admin: (req, _s, next) => {
        req.adminUser = {
          id: "012345678901234567890123",
          role: "ADMIN",
          status: "ACTIVE",
        };
        next();
      },
    }),
  );
  const http = server.listen(0, "127.0.0.1");
  await new Promise((resolve) => http.once("listening", resolve));
  const base = "http://127.0.0.1:" + http.address().port + "/";
  const real = global.fetch;
  const calls = [];
  process.env.SERPAPI_ENABLED = "true";
  process.env.HB_AI_ENABLED = "true";
  process.env.OPENAI_BASE_URL = "https://api.openai.com/v1";
  global.fetch = async (url) => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (path === "/account.json")
      return Response.json({ total_searches_left: 8, api_key: "hidden" });
    if (path === "/search.json")
      return Response.json({ organic_results: [post] });
    if (path === "/v1/chat/completions")
      return Response.json({
        choices: [{ message: { content: JSON.stringify(analysis) } }],
        usage: { prompt_tokens: 1340, completion_tokens: 200 },
      });
    throw Error("Unexpected provider");
  };
  const action = (path, b = {}) =>
    real(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(b),
    });
  try {
    assert.equal((await action("run", { id: q._id })).status, 409);
    assert.equal((await action("start")).status, 200);
    assert.equal((await action("run", { id: q._id })).status, 200);
    const response = await (await real(base)).json();
    assert.equal(response.results[0].classification, "AGENT_REQUEST");
    assert.equal(response.results[0].status, "Pending");
    assert.equal(response.jobs.length, 1);
    assert.doesNotMatch(JSON.stringify(response), /hidden|555 123/);
    assert.equal((await action("pause")).status, 200);
    assert.equal((await action("run", { id: seeds[1]._id })).status, 409);
    assert.deepEqual(calls, [
      "/account.json",
      "/search.json",
      "/v1/chat/completions",
    ]);
  } finally {
    global.fetch = real;
    http.close();
  }
});
test("cron checks activation, starter status and replays without extra calls", async () => {
  const db = client.db("scheduled");
  const c = await init(db);
  const server = express();
  server.use(router({ connect: async () => db }));
  const http = server.listen(0, "127.0.0.1");
  await new Promise((resolve) => http.once("listening", resolve));
  const real = global.fetch;
  const starter = new ObjectId();
  let calls = 0;
  process.env.CRON_SECRET = "local-mock-only";
  process.env.HB_CRON_ENABLED = "true";
  process.env.HB_AI_ENABLED = "false";
  process.env.SERPAPI_ENABLED = "true";
  process.env.SERPAPI_DAILY_LIMIT = "7";
  process.env.SERPAPI_MONTHLY_LIMIT = "240";
  global.fetch = async (url) => {
    if (url.pathname === "/account.json")
      return Response.json({ total_searches_left: 100 });
    assert.equal(url.pathname, "/search.json");
    calls++;
    return Response.json({ organic_results: [] });
  };
  const call = () =>
    real("http://127.0.0.1:" + http.address().port + "/cron/start", {
      headers: { Authorization: "Bearer local-mock-only" },
    });
  try {
    assert.equal((await call()).status, 200);
    assert.equal(calls, 0);
    await transition(c, "start", cfg, new Date(), String(starter));
    await db
      .collection("User")
      .insertOne({ _id: starter, isAdmin: true, status: "SUSPENDED" });
    assert.equal((await call()).status, 403);
    assert.equal(calls, 0);
    await db
      .collection("User")
      .updateOne({ _id: starter }, { $set: { status: "ACTIVE" } });
    assert.equal((await (await call()).json()).searches, 7);
    assert.equal((await (await call()).json()).searches, 0);
    assert.equal(calls, 7);
  } finally {
    global.fetch = real;
    http.close();
    process.env.HB_CRON_ENABLED = "false";
  }
});
test("Maps opt-in, shared limit and separate storage", async () => {
  const c = await pilot();
  const query = {
    partner: true,
    sector: "Relocation agency",
    country: "Turkey",
  };
  await c.state.updateOne(
    { _id: "pilot" },
    { $set: { "settings.partners": true } },
  );
  await locked(c, (owner) =>
    runSearch(c, owner, query, 0, cfg, "tester", {
      account: async () => provider,
      search: async (params) => {
        assert.equal(params.engine, "google_maps");
        return [
          {
            title: "Business",
            phone: "+90 555 000 00 00",
            website: "javascript:alert(0)",
          },
        ];
      },
    }),
  );
  assert.equal((await current(c)).total, 1);
  assert.equal((await c.partners.findOne()).website, null);
  assert.equal(await c.results.countDocuments(), 0);
});
