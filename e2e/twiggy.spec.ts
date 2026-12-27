import { expect, test } from "@playwright/test";

const API_BASE = "http://localhost:4456";

test("end-to-end: avatar, welcome, fast-path greetings, copy/edit/rerun, validation, inline trackers & order detail modal", async ({
  page,
  context,
  request,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");

  // 1. Signup -> Initials Avatar + Personalized Welcome Card
  await page.getByRole("button", { name: "Sign Up" }).click();
  const uniqueEmail = `e2e_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@twiggy.test`;
  await page.getByPlaceholder("Name").fill("Aarav Mehta");
  await page.getByPlaceholder("Email").fill(uniqueEmail);
  await page.getByPlaceholder("Password").fill("secret123");
  await page.getByRole("button", { name: "Create Account" }).click();

  await expect(page.getByTestId("user-avatar")).toHaveText("AM");
  await expect(page.getByTestId("welcome-card")).toContainText("Welcome back, Aarav!");

  const token = await page.evaluate(() => window.localStorage.getItem("twiggy_token"));
  expect(token).toBeTruthy();

  // 2. Deterministic Short-Message Fast Path (0 LLM cost) in English & Hinglish
  const chatInput = page.getByPlaceholder("Order food, edit cart, or ask Genie...");
  const [enChatRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/chat") && r.request().method() === "POST"),
    (async () => {
      await chatInput.fill("hi");
      await chatInput.press("Enter");
    })(),
  ]);
  expect(enChatRes.headers()["x-genie-fast-path"]).toBe("deterministic");
  await expect(page.getByText(/Hey Aarav! Ready for/)).toBeVisible();

  await page.getByRole("button", { name: "EN / Hinglish" }).click();
  await expect(page.getByRole("button", { name: "Hinglish: ON" })).toBeVisible();

  const hinglishInput = page.getByPlaceholder(/Hinglish mein bolo/i);
  const [hiChatRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/chat") && r.request().method() === "POST"),
    (async () => {
      await hinglishInput.fill("thanks");
      await hinglishInput.press("Enter");
    })(),
  ]);
  expect(hiChatRes.headers()["x-genie-fast-path"]).toBe("deterministic");
  await expect(page.getByText(/Most welcome Aarav!/)).toBeVisible();

  await page.getByRole("button", { name: "Hinglish: ON" }).click();

  // 3. Copy, Edit & Re-request message actions (Gemini/ChatGPT UX)
  const copyButtons = page.getByRole("button", { name: "Copy message" });
  await copyButtons.first().click();
  await expect(page.getByText("Copied").first()).toBeVisible();

  const editButtons = page.getByRole("button", { name: "Edit message" });
  await editButtons.first().click();
  const editInput = page.getByLabel("Edit message input");
  await editInput.fill("namaste");
  await page.getByRole("button", { name: "Save & Send" }).click();
  await expect(page.getByText("namaste")).toBeVisible();
  await expect(page.getByText(/Hey Aarav! Ready for/).first()).toBeVisible();

  const rerunButtons = page.getByRole("button", { name: "Re-request" });
  const [rerunRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/chat") && r.request().method() === "POST"),
    rerunButtons.last().click(),
  ]);
  expect(rerunRes.headers()["x-genie-fast-path"]).toBe("deterministic");

  // 4. Profile Input Validation UI: City "Pune" with Address containing "Bengaluru" must fail cleanly
  const citySelect = page.getByLabel("City");
  await citySelect.selectOption("Pune");
  await page.getByRole("button", { name: "Save Profile" }).click();
  await expect(page.getByTestId("profile-error")).toContainText(/Bengaluru/i);

  // Too-low budget must be rejected cleanly
  await page.getByLabel("Budget (₹)").fill("10");
  await page.getByRole("button", { name: "Save Profile" }).click();
  await expect(page.getByTestId("profile-error")).toContainText(/50/);

  // Fix budget & switch back to Bengaluru cleanly
  await page.getByLabel("Budget (₹)").fill("800");
  await citySelect.selectOption("Bengaluru");
  await page.getByRole("button", { name: "Save Profile" }).click();
  await expect(page.getByTestId("profile-error")).toHaveCount(0);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  // 5. Group Order checkout -> inline OrderTracker appears BELOW messages (never fixed at top)
  await page.getByRole("button", { name: "Create Shared Group Link" }).click();
  const groupUrlBox = page.locator("input[readonly]");
  await expect(groupUrlBox).toBeVisible();
  const groupUrl = await groupUrlBox.inputValue();
  const shareCode = groupUrl.split("/group/")[1];
  expect(shareCode).toBeTruthy();

  const friendAddRes = await request.post(`${API_BASE}/api/group-orders/${shareCode}/items`, {
    data: { addedByName: "Riya", dish_id: "D0001", quantity: 1 },
  });
  expect(friendAddRes.status()).toBe(200);

  await page.getByRole("button", { name: "Sync" }).click();
  await expect(page.getByRole("button", { name: /Place Group Order/ })).toBeVisible();
  await page.getByRole("button", { name: /Place Group Order/ }).click();

  const groupTracker = page.locator('[data-testid^="order-tracker-"]').first();
  await expect(groupTracker).toBeVisible();

  // Assert bounding box of inline tracker is BELOW the last chat message bubble
  const msgBox = await page.getByText(/Hey Aarav! Ready for/).last().boundingBox();
  const trackerBox = await groupTracker.boundingBox();
  expect(msgBox).toBeTruthy();
  expect(trackerBox).toBeTruthy();
  expect(trackerBox!.y).toBeGreaterThan(msgBox!.y);

  // 6. Scheduled order: countdown tracker visible immediately when detected, transitions to live OrderTracker
  const schedRes = await request.post(`${API_BASE}/api/scheduled-orders`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { dish_id: "D0001", quantity: 1, delay_minutes: 0.12, max_budget: 500 },
  });
  expect(schedRes.status()).toBe(201);
  const { scheduledOrder } = (await schedRes.json()) as { scheduledOrder: { id: string } };

  // Send a deterministic "help" turn so onFinish refreshes sidebar immediately
  await chatInput.fill("help");
  await chatInput.press("Enter");
  await expect(page.getByText(/Scheduled future orders by time or delay/i)).toBeVisible();

  const scheduledTracker = page.getByTestId(`scheduled-tracker-${scheduledOrder.id}`);
  await expect(scheduledTracker).toBeVisible();

  // Wait for 5s poll to auto-execute scheduled order (~7s delay) -> live 5-step tracker replaces countdown
  await expect(page.locator('[data-testid^="order-tracker-"]')).toHaveCount(2, { timeout: 25_000 });
  await expect(page.locator('[data-testid^="order-tracker-"]').last()).toContainText(/Scheduled/i);

  // 7. Click Past Orders & Scheduled Orders -> Popup Modal with timestamps & Group/Scheduled details
  const firstPastOrder = page.locator('[data-testid^="past-order-"]').first();
  await firstPastOrder.click();

  const modal = page.getByTestId("order-detail-modal");
  await expect(modal).toBeVisible();
  await expect(page.getByTestId("modal-ordered-at")).not.toHaveText("—");
  await expect(page.getByTestId("modal-delivered-at")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();

  // Open Past Group Order modal (look for GROUP badge button)
  const groupPastBtn = page.locator('[data-testid^="past-order-"]', { hasText: "GROUP" }).first();
  await groupPastBtn.click();
  await expect(modal).toContainText("Group Order Breakdown");
  await expect(modal).toContainText("added by Riya");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(modal).toBeHidden();

  // Open Scheduled Order card modal
  const schedSidebarRow = page.getByTestId(`scheduled-order-${scheduledOrder.id}`);
  await schedSidebarRow.click();
  await expect(modal).toContainText("SCHEDULED");
  await expect(modal).toContainText("Scheduled for:");
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();

  // 8. Reload while triggered scheduled order is still in-flight -> live tracker remains visible
  await page.reload();
  await expect(page.locator('[data-testid^="order-tracker-"]').first()).toBeVisible();
});
