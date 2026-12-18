/* Run with CHROME_PATH set to a local Chrome executable. The fixture never loads the app API. */
import assert from "node:assert/strict";
import process from "node:process";
import { build } from "esbuild";
import puppeteer from "puppeteer";

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "jsx",
    contents: `
    import React from "react";
    import {createRoot} from "react-dom/client";
    import {MantineProvider} from "@mantine/core";
    import "@mantine/core/styles.css";
    import i18next from "i18next";
    import {initReactI18next} from "react-i18next";
    import Live from "./src/pages/finder/Live.jsx";
    import "./src/pages/finder/style.css";
    import "./src/pages/finder/live.css";
    import {initial,data,plan} from "./tests/liveFixture.js";
    window.calls=[];
    let live=null;
    const request=async(action,b)=>{
      window.calls.push(action);
      if(action==="live/dashboard")return {...initial,live};
      if(action==="live/preview")return {plan};
      if(action==="live/quote")return {id:"mock",expires:new Date().toISOString(),plan};
      if(action==="live/start" && b.confirmed && b.permissions && b.idempotencyKey===b.id){
        live={id:"mock",active:true,owner:true,stage:"Queued",revision:0,plan,spent:0,counts:{completed:0},errors:[]};return {};
      }
      if(action==="live/stop"){live={...live,active:false,stage:"Cancelled"};return {live}}
      if(action==="live/step")return {live};
      throw Error(action);
    };
    i18next.use(initReactI18next).init({lng:"en",resources:{en:{translation:{}}}}).then(()=>{
      createRoot(document.getElementById("app")).render(<MantineProvider><div className="lf lf-layout"><aside>HB Real Estate</aside><main><Live data={data} request={request} refresh={()=>{}}/></main></div></MantineProvider>);
    });
  `,
  },
  outdir: "unused",
  bundle: true,
  jsx: "automatic",
  write: false,
  define: { "process.env.NODE_ENV": '"production"' },
});
const browser = await puppeteer.launch({
  headless: true,
  executablePath:
    process.env.CHROME_PATH ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--disable-background-networking"],
});
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewport({ width, height: 900 });
    await page.setContent(
      '<style>*{box-sizing:border-box}body{margin:0}</style><div id="app"></div>',
    );
    await page.addStyleTag({
      content: bundle.outputFiles.find((x) => x.path.endsWith(".css")).text,
    });
    await page.addScriptTag({
      content: bundle.outputFiles.find((x) => x.path.endsWith(".js")).text,
    });
    const wait = async (text) => {
      try {
        await page.waitForFunction(
          (t) =>
            document.body.innerText.toLowerCase().includes(t.toLowerCase()),
          { timeout: 5000 },
          text,
        );
      } catch (e) {
        console.error(
          text,
          errors,
          await page.evaluate(() => [
            window.calls,
            document.body.innerText.slice(0, 1200),
          ]),
        );
        throw e;
      }
    };
    const click = async (text) => {
      await wait(text);
      const ok = await page.evaluate((t) => {
        const b = [...document.querySelectorAll("button")].find(
          (x) => x.innerText.trim() === t,
        );
        if (!b || b.disabled) return false;
        b.click();
        return true;
      }, text);
      assert.ok(ok, text);
    };
    const fits = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    await wait("Verify Buyer");
    await fits();
    await click("Preview Searches");
    await wait("No credits used");
    assert.deepEqual(await page.evaluate(() => window.calls), [
      "live/dashboard",
      "live/preview",
    ]);
    await click("Find Buyers Now");
    await wait("Confirm and start");
    assert.equal(
      await page.evaluate(
        () =>
          [...document.querySelectorAll("button")].find(
            (b) => b.innerText === "Confirm and start",
          ).disabled,
      ),
      true,
    );
    await fits();
    await page.evaluate(() =>
      document.querySelector("[role=dialog] input[type=checkbox]").click(),
    );
    await click("Confirm and start");
    await wait("Queued");
    await click("Stop Discovery");
    await wait("Cancelled");
    await click("Source Performance");
    await wait("Duplicate rate");
    await fits();
    assert.deepEqual(errors, []);
    console.log(
      width + "px preview, confirmation, cancellation and performance OK",
    );
    await page.close();
  }
} finally {
  await browser.close();
}
