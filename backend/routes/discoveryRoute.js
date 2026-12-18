import express from "express";
import { createLiveHandler } from "../services/discovery/live.js";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import jwtCheck from "../config/authOConfig.js";
import { getMongoDb } from "../config/prismaConfig.js";
import { requireAdminUser } from "../middleware/requireAdminUser.js";
import { isAdminUser } from "../utils/userAccess.js";
import {
  config,
  check,
  DiscoveryError,
  hash,
  dayKey,
} from "../services/discovery/provider.js";
import {
  init,
  limit,
  locked,
  log,
  current,
  transition,
  statusOf,
  validateSettings,
  cleanup,
} from "../services/discovery/store.js";
import { dashboard } from "../services/discovery/dashboard.js";
import { validateQuery } from "../services/discovery/templates.js";
import {
  batch,
  refreshAccount,
  runSearch,
} from "../services/discovery/jobs.js";
import { analyze, checkModel } from "../services/discovery/ai.js";
import {
  stages,
  nextStage,
  policy,
  resolveModels,
} from "../services/discovery/hybrid.js";
import { review } from "../services/discovery/review.js";
import {
  confirmAvailability,
  inventory,
  matches,
} from "../services/discovery/matching.js";
import { sanitize } from "../services/discovery/analysis.js";

const activeAdmin = (user) => isAdminUser(user) && user.status === "ACTIVE";
function validId(id) {
  check(typeof id === "string" && /^[a-f0-9]{64}$/.test(id));
  return id;
}
export function createDiscoveryRouter({
  jwt = jwtCheck,
  admin = requireAdminUser,
  connect = getMongoDb,
  liveProviders,
} = {}) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    req.deadline = Date.now() + 49000;
    next();
  });
  router.get("/cron/:phase", async (req, res) => {
    const cfg = config();
    check(
      process.env.CRON_SECRET &&
        timingSafeEqual(
          Buffer.from(hash(req.get("Authorization") || "")),
          Buffer.from(hash("Bearer " + process.env.CRON_SECRET)),
        ),
      "Unauthorized",
      401,
    );
    const phase = req.params.phase;
    check(["start", "resume", "classify"].includes(phase));
    if (!cfg.cron) return res.json({ disabled: true });
    const c = await init(await connect());
    await limit(c, "cron", 6);
    const result = await locked(c, async (owner) => {
      const s = await current(c);
      await cleanup(c, s.settings.retention);
      if (statusOf(s) !== "Running") return { status: statusOf(s) };
      const user = await c.db
        .collection("User")
        .findOne(
          { _id: new ObjectId(s.startedBy) },
          { projection: { status: 1, isAdmin: 1, role: 1 } },
        );
      check(activeAdmin(user), "Pilot administrator inactive", 403);
      return batch(c, owner, cfg, "cron", req.deadline, phase !== "classify");
    });
    res.json(result);
  });
  router.use(jwt, admin, async (req, res, next) => {
    check(activeAdmin(req.adminUser), "Active administrator required", 403);
    req.c = await init(await connect());
    await limit(req.c, req.adminUser.id);
    next();
  });
  router.post("/live/:action", createLiveHandler(liveProviders));
  router.get("/", async (req, res) => {
    const c = req.c;
    const state = await current(c);
    if (!state.owner && state.lastCleanup !== dayKey()) {
      try {
        await locked(c, () => cleanup(c, state.settings.retention));
      } catch (e) {
        if (e.status !== 409) throw e;
      }
    }
    res.json(await dashboard(c));
  });
  router.post("/:action", async (req, res) => {
    const c = req.c,
      actor = req.adminUser.id,
      action = req.params.action,
      b = req.body,
      cfg = config();
    check(b && typeof b === "object" && !Array.isArray(b));
    if (action === "details") {
      const record = await c.results.findOne({ _id: validId(b.id) });
      check(record, "Unknown result", 404);
      const { screening, advanced, history } = record;
      return res.json({ screening, advanced, history });
    }
    if (["stop", "pause", "resume", "start"].includes(action)) {
      await transition(c, action, cfg, new Date(), actor);
      await log(c, actor, action);
      return res.json({ ok: true });
    }
    const response = await locked(c, async (owner) => {
      const state = await current(c);
      let output = {};
      switch (action) {
        case "account":
          await limit(c, actor + "account", 6);
          output = await refreshAccount(c);
          break;
        case "settings": {
          check(
            b.settings &&
              typeof b.settings === "object" &&
              !Array.isArray(b.settings),
          );
          const settings = {
            ...state.settings,
            ...validateSettings({ ...state.settings, ...b.settings }, cfg),
          };
          check(
            b.version === state.version,
            "Settings changed. Refresh first.",
            409,
          );
          await c.state.updateOne(
            { _id: "pilot", owner },
            { $set: { settings }, $inc: { version: 1 } },
          );
          break;
        }
        case "query": {
          const query = validateQuery(b);
          if (b.id)
            check(
              (
                await c.queries.updateOne(
                  { _id: validId(b.id) },
                  { $set: query },
                )
              ).matchedCount,
              "Unknown template",
            );
          else
            await c.queries.insertOne({
              ...query,
              _id: hash(randomUUID()),
              position: Date.now(),
            });
          break;
        }
        case "run":
        case "partner": {
          const q =
            action === "partner"
              ? { partner: true, country: b.country, sector: b.sector }
              : await c.queries.findOne({ _id: validId(b.id) });
          check(q, "Unknown template");
          output = await runSearch(c, owner, q, b.page ?? 0, cfg, actor);
          if (!q.partner)
            output.analysis = await batch(
              c,
              owner,
              cfg,
              actor,
              req.deadline,
              false,
            );
          break;
        }
        case "continue":
        case "classify":
          output = await batch(
            c,
            owner,
            cfg,
            actor,
            req.deadline,
            action === "continue",
          );
          break;
        case "models":
          await limit(c, actor + "models", 6);
          await Promise.all(
            stages.map((stage) =>
              checkModel(c, resolveModels(cfg, state.settings), stage, true),
            ),
          );
          break;
        case "analyze":
        case "reanalyze": {
          const o = await c.results.findOne({ _id: validId(b.id) });
          check(
            o &&
              statusOf(state) === "Running" &&
              ["Pending", "Verified"].includes(o.status),
            "Record or pilot inactive",
          );
          const stage =
            action === "reanalyze"
              ? "advanced"
              : nextStage(o, policy(state.settings, cfg));
          check(
            stage &&
              (await analyze(
                c,
                owner,
                o,
                state.settings,
                cfg,
                undefined,
                stage,
              )),
            "Already processed, ineligible, unavailable or over limit. Check AI usage.",
            409,
          );
          break;
        }
        case "match": {
          const o = await c.results.findOne({ _id: validId(b.id) });
          check(o);
          output = {
            matches: matches(
              o,
              await inventory(c),
              !!o.liveId && b.internal === true,
            ),
          };
          break;
        }
        case "availability":
          check(
            typeof b.id === "string" &&
              ObjectId.isValid(b.id) &&
              typeof b.available === "boolean",
          );
          if (b.available)
            check(
              (await inventory(c)).some((p) => p.id === b.id && p.canConfirm),
              "Listing not available",
            );
          await confirmAvailability(
            c,
            b.id,
            actor,
            b.available,
            sanitize(b.type, 60),
            sanitize(b.paymentTerms, 80),
          );
          break;
        case "review":
          await review(c, validId(b.id), b, actor);
          break;
        case "deletePartner":
          await c.partners.deleteOne({ _id: validId(b.id) });
          break;
        case "cleanup":
          await cleanup(c, state.settings.retention);
          break;
        default:
          check(false, "Unknown action", 404);
      }
      await log(
        c,
        actor,
        action === "review" ? b.action : action,
        typeof b.id === "string" && /^[a-f0-9]{24,64}$/.test(b.id)
          ? b.id
          : null,
      );
      return output;
    });
    res.json(response);
  });
  router.use((err, req, res, _next) => {
    const known = err instanceof DiscoveryError;
    const status = known ? err.status : err.status === 401 ? 401 : 500;
    res.status(status).json({
      message: known
        ? err.message
        : status === 401
          ? "Unauthorized"
          : "Discovery request failed",
    });
  });
  return router;
}
export const discoveryRoute = createDiscoveryRouter();
