/**
 * Browser E2E checks for the current news, benchmark, and dossier routes.
 *
 *   node tests/browser.mjs
 *   BASE_URL=http://localhost:3000 node tests/browser.mjs
 *
 * Requires Chrome/Chromium and puppeteer-core (devDependency).
 */
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  path.join(process.env.PROGRAMFILES ?? "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
  path.join(process.env["PROGRAMFILES(X86)"] ?? "C:\\Program Files (x86)", "Google", "Chrome", "Application", "chrome.exe"),
  path.join(process.env.LOCALAPPDATA ?? "", "Google", "Chrome", "Application", "chrome.exe"),
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find((candidate) => fs.existsSync(candidate));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const results = [];
function record(id, name, ok, detail = "") {
  results.push({ id, name, ok, detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${id} ${name}${detail ? " — " + detail : ""}`);
}

async function open(page, route) {
  await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector("h1", { timeout: 60000 });
}

async function continueAsGuest(page) {
  await sleep(800);
  if (!(await page.$('[role="dialog"]'))) return;
  await page.$$eval("button", (buttons) => {
    const guestButton = buttons.find((button) => button.textContent?.trim() === "Explore as guest");
    guestButton?.click();
  });
  await page.waitForFunction(
    () => !document.querySelector('[role="dialog"]'),
    { timeout: 5000 },
  );
}

async function main() {
  try {
    const probe = await fetch(`${BASE}/`, { signal: AbortSignal.timeout(5000) });
    if (!probe.ok) throw new Error(`status ${probe.status}`);
  } catch (error) {
    console.error(`Cannot reach ${BASE} (${error instanceof Error ? error.message : error}). Start the server first.`);
    process.exit(2);
  }
  if (!CHROME) {
    console.error(`Chrome/Chromium not found. Set CHROME_PATH. Checked: ${CHROME_CANDIDATES.join(", ")}`);
    process.exit(2);
  }

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
    defaultViewport: { width: 1440, height: 900 },
  });

  try {
    const home = await browser.newPage();
    await open(home, "/");
    await continueAsGuest(home);
    await home.waitForSelector(".ex-desktop-top-actions button.account-btn", { visible: true });
    await home.click(".ex-desktop-top-actions button.account-btn");
    await home.waitForSelector(".ex-desktop-top-actions .account-menu", { visible: true });
    const homeState = await home.evaluate(() => ({
      heading: document.querySelector("h1")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
      links: [...document.querySelectorAll('nav[aria-label="Explorer sections"] a, .ex-brand, .ex-desktop-top-actions .account-menu a')]
        .filter((link) => link.getClientRects().length > 0)
        .map((link) => link.getAttribute("href"))
        .filter(Boolean),
    }));
    const requiredLinks = ["/latest", "/trending", "/benchmarks", "/saved", "/events", "/about", "/connect"];
    const missingLinks = requiredLinks.filter((href) => !homeState.links.includes(href));
    record(
      "B01",
      "Root opens Latest and keeps section navigation available",
      home.url().endsWith("/latest") && homeState.heading === "Highlights" && missingLinks.length === 0,
      `url=${home.url()} heading="${homeState.heading}" missing=${missingLinks.join(",") || "none"}`,
    );
    await home.close();

    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });

    await open(page, "/latest");
    await sleep(1500);
    const interrupted = await page.$('[role="dialog"], .pwa-install-prompt');
    await page.tap(".ex-mobile-search-toggle");
    await page.waitForSelector(".ex-mobile-search-input", { visible: true });
    await page.tap(".ex-mobile-search-toggle");
    await page.waitForSelector(".ex-mobile-search-input", { hidden: true, timeout: 3000 });
    record("B02a", "Phone readers can open and close search without a startup dialog", !interrupted);
    const latestHeading = await page.$eval("h1", (heading) => heading.textContent?.trim() ?? "");
    const filterToggle = await page.$(".ex-mobile-filter-toggle");
    if (filterToggle) {
      await page.click(".ex-mobile-filter-toggle");
      await sleep(250);
    }
    const filtersExpanded = filterToggle
      ? await page.$eval(".ex-mobile-filter-toggle", (button) => button.getAttribute("aria-expanded"))
      : null;
    record(
      "B02",
      "Latest route has a clear heading and usable mobile filters",
      latestHeading === "Highlights" && Boolean(filterToggle) && filtersExpanded === "true",
      `heading="${latestHeading}" filters=${Boolean(filterToggle)} expanded=${filtersExpanded}`,
    );

    await open(page, "/trending");
    await continueAsGuest(page);
    const trendingHeading = await page.$eval("h1", (heading) => heading.textContent?.trim() ?? "");
    record(
      "B03",
      "Trending route has a clear page heading",
      trendingHeading === "Trending AI News",
      `heading="${trendingHeading}"`,
    );

    await open(page, "/saved");
    await continueAsGuest(page);
    const savedHeading = await page.$eval("h1", (heading) => heading.textContent?.trim() ?? "");
    record("B04", "Saved route renders its page heading", savedHeading === "Saved stories", savedHeading);

    await open(page, "/about");
    await continueAsGuest(page);
    const aboutHeading = await page.$eval("h1", (heading) => heading.textContent?.replace(/\s+/g, " ").trim() ?? "");
    record("B05", "About route renders its page heading", /Documenting the arc of artificial intelligence/i.test(aboutHeading), aboutHeading);

    const responsiveRoutes = [
      { route: "/latest", name: "Latest", selector: ".ex-mobile-date-nav" },
      { route: "/trending", name: "Trending", selector: ".ex-mobile-filter-toggle" },
      { route: "/benchmarks", name: "Benchmarks", selector: ".view-tab-btn" },
      { route: "/saved", name: "Saved", selector: ".mobile-primary-nav-items a" },
      { route: "/events", name: "Calendar", selector: ".mobile-primary-nav-items a" },
      { route: "/models", name: "Models", selector: ".mobile-primary-nav-items a" },
    ];
    const widths = [320, 390, 768];
    const problems = [];
    for (const width of widths) {
      await page.setViewport({ width, height: 844, isMobile: width < 768, hasTouch: width < 768 });
      for (const item of responsiveRoutes) {
        await open(page, item.route);
        await continueAsGuest(page);
        await page.waitForFunction(
          (selector) =>
            [...document.querySelectorAll(selector)].some((element) => {
              const rect = element.getBoundingClientRect();
              return rect.width > 0 && rect.height > 0;
            }),
          { timeout: 10000 },
          item.selector,
        );
        const state = await page.evaluate((selector) => {
          const doc = document.documentElement;
          const visible = (element) => {
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && getComputedStyle(element).display !== "none";
          };
          const controls = [...document.querySelectorAll(selector)].filter(visible);
          return {
            overflow: Math.max(doc.scrollWidth, document.body.scrollWidth) - window.innerWidth,
            controls: controls.map((element) => {
              const rect = element.getBoundingClientRect();
              return {
                width: Math.round(rect.width),
                height: Math.round(rect.height),
              };
            }),
          };
        }, item.selector);

        if (state.overflow > 2) problems.push(`${item.name} ${width}px overflow ${state.overflow}px`);
        if (state.controls.length === 0) problems.push(`${item.name} ${width}px missing ${item.selector}`);
        for (const control of state.controls) {
          if (control.width < 44 || control.height < 44) {
            problems.push(`${item.name} ${width}px control ${control.width}x${control.height}`);
          }
        }
      }
    }
    record(
      "B06",
      "Reader and model pages fit tablet/mobile widths with 44px navigation controls",
      problems.length === 0,
      problems.join(" | ") || "320px, 390px, and 768px passed",
    );

    await page.close();
  } finally {
    await browser.close();
  }

  const failed = results.filter((result) => !result.ok);
  console.log(`\n===== BROWSER SUMMARY =====\nPASS=${results.length - failed.length} FAIL=${failed.length} TOTAL=${results.length}`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("BROWSER SUITE ERROR:", error);
  process.exit(1);
});
