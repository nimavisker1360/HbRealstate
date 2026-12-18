import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MantineProvider } from "@mantine/core";
import i18next from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import Live, { SearchPlan } from "../src/pages/finder/Live.jsx";
import LivePerformance from "../src/pages/finder/LivePerformance.jsx";
import { initial, data, plan } from "./liveFixture.js";

globalThis.React = React;
for (const [lng, preview, find, stop, verify, rate] of [
  [
    "en",
    "Preview Searches",
    "Find Buyers Now",
    "Stop Discovery",
    "Verify Buyer",
    "Duplicate rate",
  ],
  [
    "tr",
    "Aramaları önizle",
    "Şimdi alıcı bul",
    "Aramayı durdur",
    "Alıcıyı doğrula",
    "Tekrar oranı",
  ],
  [
    "ru",
    "Предпросмотр запросов",
    "Найти покупателей",
    "Остановить поиск",
    "Проверить покупателя",
    "Доля повторов",
  ],
]) {
  test(
    "live controls, buyer card, limits and source metrics in " + lng,
    async () => {
      const i = i18next.createInstance();
      await i
        .use(initReactI18next)
        .init({ lng, resources: { [lng]: { translation: {} } } });
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i}>
          <MantineProvider>
            <Live data={data} initial={initial} />
            <SearchPlan plan={plan} />
            <LivePerformance panel={initial} data={data} />
          </MantineProvider>
        </I18nextProvider>,
      );
      for (const text of [
        preview,
        find,
        stop,
        verify,
        rate,
        "دنبال خرید",
        "Satın almak",
        "85",
        "92%",
        "$0.003345",
        "site:facebook.com",
        "$0.5",
      ])
        assert.ok(html.includes(text), text);
      assert.doesNotMatch(html, /NaN|undefined|mailto:|wa\.me/);
    },
  );
}
