import { expect, test } from "@playwright/test";

test("all public pages render without browser errors", async ({ page }) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });

  const routes = [
    { path: "/", title: /Aster Learning/, heading: /make space\s*for what’s next/i },
    { path: "/courses", title: /courses.*aster learning/i, heading: /find your next\s*starting point/i },
    { path: "/about", title: /about.*aster learning/i, heading: /education for the\s*next possibility/i },
    { path: "/contact", title: /contact.*aster learning/i, heading: /questions are\s*a good beginning/i },
  ];

  for (const route of routes) {
    await page.goto(route.path);
    await expect(page).toHaveTitle(route.title);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(route.heading);
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
    await expect(page.getByRole("contentinfo")).toBeVisible();
  }

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("mobile navigation opens, supports Escape, and closes after navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "Open navigation menu" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const mobileNav = page.getByRole("navigation", { name: "Mobile navigation" });
  await expect(mobileNav).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(mobileNav.getByRole("link", { name: "Home", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(mobileNav).toBeHidden();
  await expect(page.getByRole("button", { name: "Open navigation menu" })).toBeFocused();

  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await mobileNav.getByRole("link", { name: "Courses" }).click();
  await expect(page).toHaveURL(/\/courses$/);
  await expect(mobileNav).toBeHidden();
});

test("course filters update results and course cards open details", async ({ page }) => {
  await page.goto("/courses");
  await expect(page.getByText("Showing 3 courses")).toBeVisible();
  await page.getByRole("button", { name: "Communication" }).click();
  await expect(page.getByText("Showing 1 course")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Writing with Clarity" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Foundations of Data" })).toHaveCount(0);
  await page.getByRole("link", { name: "Course overview" }).click();
  await expect(page).toHaveURL(/\/courses\/writing-with-clarity$/);
  await expect(page.getByRole("heading", { name: "Writing with Clarity" })).toBeVisible();
  await expect(page.getByRole("list").getByText("Organize ideas into a clear structure")).toBeVisible();
});

test("contact form validates locally and clearly reports that no message is sent", async ({ page }) => {
  await page.goto("/contact");
  await page.getByRole("button", { name: "Review message" }).click();
  await expect(page.getByText("Please enter your name.")).toBeVisible();
  await expect(page.getByText("Please correct the highlighted fields before reviewing the form.")).toBeVisible();

  await page.getByLabel("Name").fill("Taylor Learner");
  await page.getByLabel("Email").fill("taylor@example.com");
  await page.getByLabel("Subject").fill("Course information");
  await page.getByLabel("Message").fill("I would like to learn more about the available courses.");
  await page.getByRole("button", { name: "Review message" }).click();
  await expect(page.getByText("Form preview complete. Your message was not sent because delivery is not configured yet.")).toBeVisible();
});

test("About links to private access without exposing the protected inquiry page", async ({ page }) => {
  await page.goto("/about");
  await page.getByRole("link", { name: "Call for Inquiry" }).click();
  await expect(page).toHaveURL(/\/inquiry(?:\/access)?$/);
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
});

test("unauthenticated visitors are redirected away from the connection area", async ({ page }) => {
  await page.goto("/inquiry/connection");
  await expect(page).toHaveURL(/\/inquiry\/access\?next=%2Finquiry%2Fconnection$/);
  await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.getByLabel("Access password")).toHaveAttribute("type", "text");
  await expect(page.getByRole("button", { name: "Hide password" })).toBeVisible();
});

test("login surfaces a safe configuration error without exposing server details", async ({ page }) => {
  await page.route("**/api/auth/login", (route) => route.fulfill({
    status: 503,
    contentType: "application/json",
    body: JSON.stringify({ ok: false, error: { code: "AUTH_NOT_CONFIGURED", message: "Private access is not configured yet." } }),
  }));
  await page.goto("/inquiry/access");
  await page.getByLabel("Access password").fill("test-only-password");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("#access-error")).toHaveText("Private access is not configured yet.");
  await expect(page.getByText(/service role|password hash|supabase/i)).toHaveCount(0);
});

test("session status endpoint reports unauthenticated without protected data", async ({ request }) => {
  const response = await request.get("/api/auth/session");
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ ok: true, authenticated: false });
});

test("private pairing, call, and push APIs reject an unauthorized browser without requesting a microphone", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "__micRequests", { value: 0, writable: true });
    const mediaDevices = navigator.mediaDevices;
    if (mediaDevices) Object.defineProperty(mediaDevices, "getUserMedia", { configurable: true, value: async () => { (window as unknown as Window & { __micRequests: number }).__micRequests += 1; throw new Error("not expected"); } });
  });
  await page.goto("/inquiry/connection");
  await expect(page).toHaveURL(/\/inquiry\/access\?next=%2Finquiry%2Fconnection$/);
  const result = await page.evaluate(async () => {
    const pairing = await fetch("/api/pairing/init", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: "Unauthorized test" }) });
    const calls = await fetch("/api/calls", { cache: "no-store" });
    const ice = await fetch("/api/calls/ice-config", { cache: "no-store" });
    const vapid = await fetch("/api/push/vapid", { cache: "no-store" });
    const subscription = await fetch("/api/push/subscription", { cache: "no-store" });
    const validate = await fetch("/api/push/validate?callId=00000000-0000-4000-8000-000000000000", { cache: "no-store" });
    const health = await fetch("/api/health", { cache: "no-store" });
    const healthBody = await health.json();
    return { pairing: pairing.status, calls: calls.status, ice: ice.status, vapid: vapid.status, subscription: subscription.status, validate: validate.status, healthStatus: health.status, healthBody, micRequests: (window as unknown as Window & { __micRequests: number }).__micRequests };
  });
  expect(result).toMatchObject({ pairing: 401, calls: 401, ice: 401, vapid: 401, subscription: 401, validate: 401, micRequests: 0 });
  expect([200, 503]).toContain(result.healthStatus);
  expect(result.healthBody).toHaveProperty("checks.application", "healthy");
  expect(JSON.stringify(result.healthBody)).not.toMatch(/service.?role|private.?key|secret|token/i);
  await page.goto("/inquiry/diagnostics");
  await expect(page).toHaveURL(/\/inquiry\/access$/);
  const worker = await page.request.get("/sw.js");
  expect(worker.ok()).toBeTruthy();
  expect(await worker.text()).toContain("notificationclick");
});

test("internal navigation destinations resolve", async ({ request }) => {
  const paths = ["/", "/courses", "/about", "/contact", "/inquiry", ...[
    "foundations-of-data", "writing-with-clarity", "creative-problem-solving",
  ].map((slug) => `/courses/${slug}`)];

  for (const path of paths) {
    const response = await request.get(path);
    expect(response.status(), `${path} should resolve`).toBe(200);
  }
});

test("public pages fit the requested viewport widths without horizontal overflow", async ({ page }) => {
  for (const path of ["/", "/courses", "/about", "/contact"]) {
    await page.goto(path);
    for (const width of [375, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: window.innerWidth }));
      expect(dimensions.scroll, `${path} overflows at ${width}px`).toBeLessThanOrEqual(dimensions.viewport);
    }
  }
});
