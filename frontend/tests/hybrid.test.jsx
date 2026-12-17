import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MantineProvider } from "@mantine/core";
import i18next from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { HybridPanel } from "../src/pages/finder/Hybrid.jsx";
import { Settings, Details } from "../src/pages/finder/Forms.jsx";

globalThis.React = React;
const models = ["screening", "advanced"].map((stage, i) => ({
  stage,
  model: i ? "gpt-6.3-astra" : "gpt-6-luna",
  used: 0,
  quotaUsed: 2,
  pricing: i
    ? { input: 8, cached: 0.4, output: 40, write: 10, longWrite: 20 }
    : { input: 0.1, cached: 0.01, output: 0.5, write: 0.125, longWrite: 0.25 },
  limit: i ? 5 : 20,
  remaining: 3,
  maximum: i ? 0.21088 : 0.001524,
  enabled: true,
  totals: { amount: 0, input: 0, output: 0 },
  status: {
    available: !i,
    checkedAt: "2026-12-17",
    shutdown: null,
  },
}));
const item = {
  _id: "buyer",
  score: 81,
  title: "Looking for a flat",
  url: "https://example.org/post",
  status: "Pending",
  workflow: "Pending review",
  queue: "advanced",
  matchCount: 0,
  reasons: [],
  analysisCost: 0.05,
  screening: { score: 80, translationTr: "Daire arıyorum" },
  advanced: {
    score: 87,
    translationEn: "I need a flat",
    responseDraft: "Which area works for you?",
  },
  history: [
    { stage: "advanced", model: models[1].model, output: { score: 87 } },
  ],
};
const data = {
  pilot: { status: "Idle" },
  cfg: { aiReady: true, screeningLimit: 20, advancedLimit: 5, budget: 5 },
  settings: {
    weights: {},
    allocation: {},
    sources: [],
    domains: [],
    mode: "hybrid",
    budget: 5,
    threshold: 75,
  },
  metrics: { pendingAdvanced: 1, verified: 0 },
  reviews: [],
  consultants: [],
  results: [item],
  usage: { models, monthlyCost: 1.5, remaining: 3.5, reported: 1 },
};
for (const [lng, heading, action] of [
  ["en", "Hybrid AI control panel", "Reanalyze with Astra"],
  ["tr", "Hibrit yapay zekâ kontrol paneli", "Astra ile yeniden analiz et"],
  ["ru", "Управление гибридным ИИ", "Повторить анализ с Astra"],
]) {
  test(
    "renders control panel, settings and buyer comparison in " + lng,
    async () => {
      const i18n = i18next.createInstance();
      await i18n
        .use(initReactI18next)
        .init({ lng, resources: { [lng]: { translation: {} } } });
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <MantineProvider>
            <HybridPanel data={data} />
            <Settings data={data} />
            <Details data={data} item={item} />
          </MantineProvider>
        </I18nextProvider>,
      );
      for (const s of [
        heading,
        action,
        "gpt-6-luna",
        "gpt-6.3-astra",
        'value="gpt-6-luna"',
        'value="gpt-6.3-astra"',
        "$0.001524",
        "0.125 / 0.25",
        "10 / 20",
        ...(lng === "en"
          ? [
              "GPT-6 Luna — Initial Screening",
              "GPT-6.3 Astra — Advanced Intelligence",
              "Not verified",
              "Available",
              "Unavailable",
            ]
          : []),
        "$3.5",
        "Daire arıyorum",
        "Which area works",
        "https://example.org/post",
      ])
        assert.ok(html.includes(s), s);
      assert.ok(html.includes('disabled="">' + action));
      assert.doesNotMatch(html, /wa\.me|api_key|Bearer |NaN/);
    },
  );
}
