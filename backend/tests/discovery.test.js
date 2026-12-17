import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { MongoClient, ObjectId } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import {
  config,
  account,
  hash,
  DAY,
  dayKey,
} from "../services/discovery/provider.js";
import {
  init,
  locked,
  transition,
  current,
  statusOf,
  reserveSearch,
  reserveAI,
  reserveEvaluation,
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
import { batch, runSearch, storeResults } from "../services/discovery/jobs.js";
import { schemaFor } from "../services/discovery/classification.js";
import { ceiling } from "../services/discovery/hybrid.js";
import { analyzeSample, cohort, shortlist } from "../evaluation/controlled.js";
import { mockResponse } from "../evaluation/mock.js";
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
const mockScreen = {
  ...Object.fromEntries(schemaFor("screening").required.map((k) => [k, null])),
  ...analysis,
  classification: "AGENT_SEEKER",
  language: "en",
  score: 80,
  evidence: "Looking for an agent",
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
  process.env.HB_AI_MODE = "screening";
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
          ...responsesResult(mockScreen),
          usage: { input_tokens: 100, output_tokens: 50 },
        };
      },
    );
    assert.equal(ok, true);
  });
  const o = await c.results.findOne();
  assert.equal(evaluate(o).score, 70);
  assert.equal(o.status, "Pending");
  assert.equal((await c.ai.findOne()).amount, 35000);
  assert.equal((await c.ai.findOne()).pricing.input, 0.1);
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
    if (path === "/v1/models/gpt-6-luna")
      return Response.json({ id: "gpt-6-luna" });
    if (path === "/v1/responses")
      return Response.json({
        ...responsesResult(mockScreen),
        usage: { input_tokens: 1340, output_tokens: 200 },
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
      "/v1/models/gpt-6-luna",
      "/v1/responses",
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
const deepReply = {
  ...mockScreen,
  suitableOptions: [],
  professionalAgent: false,
  misleadingAd: false,
  preferredDistricts: ["Üsküdar", "Şişli"],
  readiness: "Review timeline",
  commercialRelevance: "Residential purchase",
  missingInformation: "Budget",
  nextAction: "Confirm dates",
  responseDraft: "When do you plan to move?",
};
const responsesResult = (output = deepReply) => ({
  model: output.suitableOptions ? cfg.advancedModel : cfg.model,
  status: "completed",
  output: [
    {
      type: "message",
      content: [{ type: "output_text", text: JSON.stringify(output) }],
    },
  ],
  usage: {
    input_tokens: 1100,
    output_tokens: 380,
    input_tokens_details: { cached_tokens: 400, cache_write_tokens: 200 },
    output_tokens_details: { reasoning_tokens: 120 },
  },
});

test("hybrid integration ranks pending candidates and preserves both outputs and manual workflow", async () => {
  const c = await pilot(),
    real = global.fetch;
  const orig = process.env.HB_AI_MODE;
  process.env.HB_AI_MODE = "hybrid";
  process.env.HB_AI_ENABLED = "true";
  const calls = [];
  global.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (path.startsWith("/v1/models/"))
      return Response.json({ id: path.split("/").pop() });
    const body = JSON.parse(options.body);
    assert.equal(body.store, false);
    assert.equal(path, "/v1/responses");
    assert.equal(body.text.format.strict, true);
    assert.equal(body.text.format.type, "json_schema");
    assert.equal(body.service_tier, "default");
    assert.ok(!body.messages && !body.response_format);
    if (body.model === "gpt-6-luna") {
      assert.equal(body.reasoning.effort, "none");
      assert.equal(body.max_output_tokens, 1000);
      const score = body.input.includes("villa") ? 92 : 80;
      return Response.json({
        ...responsesResult({ ...mockScreen, score }),
        usage: { input_tokens: 550, output_tokens: 200 },
      });
    }
    assert.equal(body.model, "gpt-6.3-astra");
    assert.equal(body.reasoning.effort, "low");
    assert.match(body.input, /villa/);
    assert.doesNotMatch(body.input, /555|facebook|example.com|@/);
    return Response.json(responsesResult());
  };
  try {
    const configOne = { ...cfg, advancedLimit: 1 };
    await storeResults(
      c,
      q,
      settings,
      [
        post,
        {
          ...post,
          title: "Private villa needed",
          snippet: "Can anyone help buy a villa near Esenyurt?",
          link: post.link.replace("123", "321"),
        },
      ],
      "jobs",
    );
    const run = () =>
      locked(c, (owner) =>
        batch(c, owner, configOne, "tester", Date.now() + 48000, false),
      );
    assert.equal((await run()).classified, 3);
    assert.equal((await run()).classified, 0);
    assert.equal(calls.filter((p) => p === "/v1/responses").length, 3);
    const d = await dashboard(c);
    assert.equal(d.metrics.pendingAdvanced, 1);
    assert.ok(d.results.every((x) => !x.history && !x.advanced));
    const analyzed = await c.results.findOne({ advanced: { $exists: true } });
    assert.equal(analyzed.history.length, 2);
    assert.equal(analyzed.screening.score, 92);
    assert.equal(analyzed.advanced.nextAction, "Confirm dates");
    assert.equal(analyzed.status, "Pending");
    assert.equal(d.usage.models[1].totals.reasoning, 120);
    assert.equal(d.metrics.verified, 0);
    assert.ok(d.usage.models[1].lastSuccess);
    assert.equal(await c.db.collection("ContactMessage").countDocuments(), 0);
    for (const [action, workflow] of [
      ["potential", "Potential buyer"],
      ["followup", "Follow-up"],
      ["pending", "Pending review"],
    ]) {
      await review(c, analyzed._id, { action }, "tester");
      assert.equal(
        (await c.results.findOne({ _id: analyzed._id })).workflow,
        workflow,
      );
    }
    await review(
      c,
      analyzed._id,
      { action: "verify", checked: true },
      "tester",
    );
    await review(
      c,
      analyzed._id,
      { action: "requirements", requirements: { city: "Istanbul" } },
      "tester",
    );
    const revised = await c.results.findOne({ _id: analyzed._id });
    await locked(c, async (owner) => {
      assert.equal(
        await analyze(
          c,
          owner,
          revised,
          settings,
          cfg,
          async () => responsesResult(),
          "advanced",
        ),
        true,
      );
      assert.equal(
        await analyze(
          c,
          owner,
          revised,
          settings,
          cfg,
          async () => responsesResult(),
          "advanced",
        ),
        false,
      );
    });
    const after = await c.results.findOne({ _id: analyzed._id });
    assert.equal(after.history.length, 3);
    assert.equal(after.status, "Verified");
  } finally {
    global.fetch = real;
    process.env.HB_AI_MODE = orig;
    process.env.HB_AI_ENABLED = "false";
  }
});

test("parallel fingerprint claims, errors and ambiguous timeouts cannot double charge", async () => {
  const c = await pilot();
  await c.results.insertOne({ ...result });
  let calls = 0;
  await locked(c, async (owner) => {
    const send = async () => {
      calls++;
      throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
    };
    await Promise.all(
      Array.from({ length: 10 }, () =>
        analyze(c, owner, result, settings, cfg, send),
      ),
    );
    assert.equal(calls, 1);
    const r = await c.ai.findOne();
    assert.equal(r.amount, r.reserved);
    assert.equal(r.status, "Failed");
    assert.equal(await analyze(c, owner, result, settings, cfg, send), false);
    assert.equal(calls, 1);
    const bad = async () => ({
      ...responsesResult(),
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: "{invalid" }],
        },
      ],
    });
    assert.equal(
      await analyze(c, owner, result, settings, cfg, bad, "advanced"),
      false,
    );
    assert.equal((await c.results.findOne()).advanced, undefined);
    const failed = await c.ai.findOne({ stage: "advanced" });
    assert.ok(failed.reported && failed.amount < failed.reserved);
    const d = await dashboard(c);
    assert.equal(
      Math.round(d.usage.monthlyCost * 1e9),
      r.amount + failed.amount,
    );
  });
});

test("unavailable Astra stays queued, no substitution and no paid request", async () => {
  const c = await pilot(),
    real = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push([url, options.method]);
    return Response.json({ error: { message: "not found" } }, { status: 404 });
  };
  try {
    await c.results.insertOne({ ...result, screening: mockScreen, analysis });
    await locked(c, (owner) =>
      batch(c, owner, cfg, "tester", Date.now() + 48000, false),
    );
    const d = await dashboard(c);
    assert.equal(d.metrics.pendingAdvanced, 1);
    assert.equal(d.usage.models[1].status.available, false);
    assert.equal(d.ai.length, 0);
    assert.deepEqual(calls, [
      ["https://api.openai.com/v1/models/gpt-6.3-astra", "GET"],
    ]);
    assert.doesNotMatch(JSON.stringify(d), /Bearer|apiKey|OPENAI_API_KEY/);
  } finally {
    global.fetch = real;
  }
});

test("parallel model limits and shared budget stop atomically with all warning levels", async () => {
  const c = await pilot(),
    month = dayKey().slice(0, 7);
  await locked(c, async (owner) => {
    const outcomes = await Promise.all(
      Array.from({ length: 15 }, () =>
        reserveAI(
          c,
          owner,
          settings,
          100,
          new Date(),
          "advanced",
          undefined,
          cfg,
        ),
      ),
    );
    assert.equal(outcomes.filter(Boolean).length, 5);
    for (const n of [50, 75, 90, 100]) {
      await c.state.updateOne(
        { _id: "pilot" },
        { $set: { ["cost." + month]: n * 5e7 } },
      );
      assert.equal((await dashboard(c)).usage.warnings.at(-1), n);
    }
    assert.equal(await reserveAI(c, owner, settings, 1), null);
    await c.state.updateOne(
      { _id: "pilot" },
      { $set: { ["cost." + month]: 5e9 - 100, advancedCalls: {} } },
    );
    const competing = await Promise.all(
      ["advanced", "screening"].map((stage) =>
        reserveAI(c, owner, settings, 100, new Date(), stage, undefined, cfg),
      ),
    );
    assert.equal(competing.filter(Boolean).length, 1);
    assert.equal((await dashboard(c)).usage.remaining, 0);
  });
});

test("all new actions enforce the active-admin gate, with no provider requests", async () => {
  const server = express();
  server.use(express.json());
  server.use(
    router({
      jwt: (_req, _res, next) => next(),
      admin: (req, _res, next) => {
        req.adminUser = {
          id: "012345678901234567890123",
          role: "ADMIN",
          status: "SUSPENDED",
        };
        next();
      },
      connect: () => {
        throw Error("Unauthorized database access");
      },
    }),
  );
  const http = server.listen(0, "127.0.0.1");
  await new Promise((resolve) => http.once("listening", resolve));
  try {
    for (const path of ["models", "analyze", "reanalyze", "settings"]) {
      const r = await fetch(
        "http://127.0.0.1:" + http.address().port + "/" + path,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        },
      );
      assert.equal(r.status, 403);
    }
  } finally {
    http.close();
  }
});
test("Astra receives only confirmed, compatible options, without identities, and ranking expires", async () => {
  const c = await pilot();
  const confirmed = { ...home, _id: new ObjectId() };
  const other = { ...confirmed, _id: new ObjectId(), price: 999999 };
  await c.db.collection("Residency").insertMany([confirmed, other]);
  await confirmAvailability(
    c,
    String(confirmed._id),
    "tester",
    true,
    "apartment",
  );
  const o = {
    ...result,
    analysis: { ...analysis, propertyType: "apartment" },
    screening: mockScreen,
  };
  await c.results.insertOne(o);
  await locked(c, (owner) =>
    analyze(
      c,
      owner,
      o,
      settings,
      cfg,
      async (body) => {
        const data = JSON.parse(body.input);
        assert.equal(data.options.length, 1);
        assert.equal(data.options[0].price, home.price);
        assert.ok(!body.input.includes(String(confirmed._id)));
        return responsesResult({
          ...deepReply,
          suitableOptions: ["P0"],
          propertyType: "apartment",
        });
      },
      "advanced",
    ),
  );
  const updated = await c.results.findOne();
  assert.equal(matches(updated, await inventory(c))[0].astraRank, 1);
  await confirmAvailability(c, String(confirmed._id), "tester", false);
  assert.deepEqual(matches(updated, await inventory(c)), []);
});

test("active admin can check both models and read details while idle, but never infer", async () => {
  const db = client.db("idleAdmin");
  const c = await init(db);
  await c.results.insertOne({
    ...result,
    history: [{ stage: "screening", output: mockScreen }],
    screening: mockScreen,
  });
  const server = express();
  server.use(express.json());
  server.use(
    router({
      jwt: (_req, _res, next) => next(),
      admin: (req, _res, next) => {
        req.adminUser = {
          id: "012345678901234567890123",
          role: "ADMIN",
          status: "ACTIVE",
        };
        next();
      },
      connect: async () => db,
    }),
  );
  const http = server.listen(0, "127.0.0.1");
  await new Promise((resolve) => http.once("listening", resolve));
  const real = global.fetch,
    calls = [];
  global.fetch = async (url, options) => {
    calls.push(options.method);
    return Response.json({ id: url.split("/").pop() });
  };
  const action = (path, body = { id: result._id }) =>
    real("http://127.0.0.1:" + http.address().port + "/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  try {
    assert.equal((await action("models")).status, 200);
    assert.equal((await (await action("details")).json()).history.length, 1);
    assert.equal((await action("analyze")).status, 400);
    assert.equal((await action("reanalyze")).status, 400);
    assert.equal(
      (
        await action("settings", {
          version: 0,
          settings: { ...settings, budget: 10 },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await action("settings", {
          version: 0,
          settings: {
            ...settings,
            mode: "hybrid",
            advancedLimit: 3,
            threshold: 82,
          },
        })
      ).status,
      200,
    );
    const state = await current(c);
    assert.equal(state.status, "Idle");
    assert.equal(state.settings.threshold, 82);
    await c.state.updateOne(
      { _id: "pilot" },
      { $set: { "settings.unrelated": 42 } },
    );
    const saved = {
      screeningModel: "gpt-6-luna",
      advancedModel: "gpt-6.3-astra",
    };
    assert.equal(
      (
        await action("settings", {
          version: state.version,
          settings: { screeningModel: "gpt-4o-mini" },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await action("settings", {
          version: state.version,
          settings: { ...saved, unrelated: 0 },
        })
      ).status,
      200,
    );
    assert.deepEqual((await current(c)).settings, {
      ...state.settings,
      ...saved,
      unrelated: 42,
    });
    assert.equal(
      (await action("settings", { version: state.version, settings: saved }))
        .status,
      409,
    );
    assert.deepEqual(calls, ["GET", "GET"]);
  } finally {
    http.close();
    global.fetch = real;
  }
});
test("old usage retains its price, monthly debit and daily quota independently of Luna", async () => {
  const c = await init(client.db("historical"));
  const createdAt = new Date(),
    day = dayKey(createdAt);
  const old = {
    model: "gpt-4o-mini",
    input: 100,
    output: 50,
    amount: 45000,
    createdAt,
    reported: true,
  };
  await c.ai.insertOne(old);
  await c.state.updateOne(
    { _id: "pilot" },
    {
      $set: {
        ["candidates." + day]: 1,
        ["cost." + day.slice(0, 7)]: 45000,
        "models.screening": { model: old.model, available: true },
        "lastSuccess.screening": { model: old.model, at: createdAt },
      },
    },
  );
  const { usage } = await dashboard(c);
  const luna = usage.models[0];
  assert.equal(luna.model, "gpt-6-luna");
  assert.equal(luna.quotaUsed, 1);
  assert.equal(luna.used, 0);
  assert.equal(luna.totals.amount, 0);
  assert.equal(luna.status, null);
  assert.equal(luna.lastSuccess, null);
  assert.equal(usage.reported, 0.000045);
  assert.equal(usage.monthlyCost, 0.000045);
  assert.deepEqual(await c.ai.findOne(), old);
});

test("unavailable Luna leaves unscreened posts queued without fallback", async () => {
  const c = await pilot();
  const real = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push([url, options.method]);
    return Response.json({}, { status: 403 });
  };
  try {
    await c.results.insertOne({ ...result });
    await locked(c, (owner) =>
      batch(c, owner, cfg, "tester", Date.now() + 48000, false),
    );
    const d = await dashboard(c);
    assert.equal(d.results[0].queue, "screening");
    assert.equal(d.usage.models[0].status.available, false);
    assert.equal(d.ai.length, 0);
    assert.deepEqual(calls, [
      ["https://api.openai.com/v1/models/gpt-6-luna", "GET"],
    ]);
  } finally {
    global.fetch = real;
  }
});

test("only one concurrent Luna reservation fits the final monthly balance", async () => {
  const c = await pilot();
  const now = new Date();
  const month = dayKey(now).slice(0, 7);
  const remaining = ceiling(cfg, "screening");
  await c.state.updateOne(
    { _id: "pilot" },
    { $set: { ["cost." + month]: 5e9 - remaining } },
  );
  await locked(c, async (owner) => {
    const stages = ["advanced", ...Array(10).fill("screening")];
    const outcomes = await Promise.all(
      stages.map((stage) =>
        reserveAI(
          c,
          owner,
          settings,
          ceiling(cfg, stage),
          now,
          stage,
          undefined,
          cfg,
        ),
      ),
    );
    assert.equal(outcomes[0], null);
    assert.equal(outcomes.filter(Boolean).length, 1);
    assert.equal((await current(c)).cost[month], 5e9);
  });
});
test("isolated evaluation shares monetary and daily limits, locks attempts and never activates the pilot", async () => {
  const c = await init(client.db("controlled"));
  const env = { ...process.env },
    real = global.fetch;
  const rows = cohort(settings);
  const now = new Date(),
    day = dayKey(now),
    cost = "cost." + day.slice(0, 7);
  let calls = 0;
  process.env.HB_AI_MODE = "hybrid";
  process.env.HB_AI_ENABLED = "true";
  global.fetch = async (url, opt) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(opt.body),
      data = JSON.parse(body.input);
    assert.deepEqual(
      Object.keys(data).sort(),
      calls ? ["options", "request", "title"] : ["request", "title"],
    );
    assert.equal(data.request, rows[2].post.description);
    calls++;
    return Response.json(
      mockResponse("", calls === 1 ? "screening" : "advanced", body),
    );
  };
  try {
    const record = await analyzeSample(c, rows[2], "screening", day, () => {});
    assert.equal(record.amount, 270000);
    assert.equal((await current(c)).buyerEvalV1.amount, 270000);
    await assert.rejects(
      analyzeSample(c, cohort(settings)[2], "screening", day, () => {}),
    );
    // Synthetic reply above uses keywords and may not qualify. Supply a positive fixture for routing.
    rows[2].post.screening = mockScreen;
    rows[2].post.analysis = analysis;
    assert.equal(shortlist(rows, cfg)[0].id, rows[2].id);
    await analyzeSample(c, rows[2], "advanced", day, () => {});
    const s = await current(c);
    assert.equal(s.status, "Idle");
    assert.equal(s.aiTotal, undefined);
    assert.equal(s.cost[day.slice(0, 7)], 44670000);
    assert.equal(s.candidates[day], 1);
    assert.equal(s.advancedCalls[day], 1);
    assert.equal(await c.results.countDocuments(), 0);
    assert.equal(calls, 2);
    await locked(c, async (owner) => {
      assert.equal(await reserveAI(c, owner, settings, 1), null);
      const reserve = (i) =>
        reserveEvaluation(
          c,
          owner,
          settings,
          now,
          "screening",
          hash("test" + i),
          cfg,
        );
      await c.state.updateOne({ _id: "pilot" }, { $set: { [cost]: 5e9 - 1 } });
      assert.equal(await reserve(0), null);
      await c.state.updateOne(
        { _id: "pilot" },
        { $set: { [cost]: 0, ["candidates." + day]: 20 } },
      );
      assert.equal(await reserve(1), null);
      await c.state.updateOne(
        { _id: "pilot" },
        {
          $set: {
            ["candidates." + day]: 1,
            "buyerEvalV1.amount": 1e9 - ceiling(cfg, "screening"),
          },
        },
      );
      const race = await Promise.all(
        Array.from({ length: 8 }, (_, i) => reserve(i + 5)),
      );
      assert.equal(race.filter(Boolean).length, 1);
      assert.equal((await current(c)).buyerEvalV1.amount, 1e9);
    });
  } finally {
    global.fetch = real;
    for (const k of ["HB_AI_MODE", "HB_AI_ENABLED"])
      if (env[k] === undefined) delete process.env[k];
      else process.env[k] = env[k];
  }
});
test("uncertain leads stay visible to manual reviewers if Astra cannot run", async () => {
  const c = await init(client.db("manualReview"));
  await c.state.updateOne(
    { _id: "pilot" },
    { $set: { "settings.advancedLimit": 0 } },
  );
  await c.results.insertOne({
    ...result,
    screening: { ...mockScreen, classification: "UNCERTAIN" },
    analysis: { ...analysis, classification: "INSUFFICIENT_INFORMATION" },
    aiState: "Failed",
  });
  const [row] = (await dashboard(c)).results;
  assert.equal(row.queue, null);
  assert.equal(row.manualReview, true);
  assert.equal(row.workflow, "Manual review");
  assert.equal(row.qualified, false);
  await review(c, result._id, { action: "reject" }, "tester");
  assert.equal((await dashboard(c)).results[0].manualReview, false);
});
