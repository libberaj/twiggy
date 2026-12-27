import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { processDueScheduledOrders } from "../src/services/scheduler.js";

let baseUrl = "";
let server: ReturnType<ReturnType<typeof createApp>["listen"]>;

test.before(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});

async function getEvalToken(profile: Record<string, unknown>) {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 201);
  const data = (await res.json()) as { token: string };
  assert.ok(data.token);
  return data.token;
}

async function mcpCall(token: string, method: string, params: Record<string, unknown>) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  assert.equal(res.status, 200);
  const text = await res.text();
  if (res.headers.get("content-type")?.includes("text/event-stream")) {
    const dataLine = text
      .split("\n")
      .find((line) => line.startsWith("data: "));
    assert.ok(dataLine, `Expected SSE data line in MCP response: ${text}`);
    return JSON.parse(dataLine.slice(6));
  }
  return JSON.parse(text);
}

test("REST health, eval token, and closed restaurant block", async () => {
  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);

  const token = await getEvalToken({
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
  });

  // Closed restaurant R013 menu check + add_to_cart block
  const menuRes = await fetch(`${baseUrl}/api/restaurants/R013/menu`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(menuRes.status, 200);
  const menu = (await menuRes.json()) as { restaurant: { isOpen: boolean }; dishes: Array<{ id: string }> };
  assert.equal(menu.restaurant.isOpen, false);

  const closedAdd = await fetch(`${baseUrl}/api/cart/items`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ dish_id: menu.dishes[0].id, quantity: 1 }),
  });
  assert.equal(closedAdd.status, 400);
  const errBody = (await closedAdd.json()) as { code: string };
  assert.equal(errBody.code, "GUARDRAIL_RESTAURANT_CLOSED");
});

test("MCP /mcp requires Bearer auth and exposes all 8 tools", async () => {
  const unauth = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
  assert.equal(unauth.status, 401);

  const token = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru" });
  const listResp = await mcpCall(token, "tools/list", {});
  const names = (listResp.result.tools as Array<{ name: string }>).map((t) => t.name).sort();
  assert.deepEqual(names, [
    "add_to_cart",
    "cancel_order",
    "get_menu",
    "place_order",
    "preview_order",
    "search_restaurants",
    "track_order",
    "view_cart",
  ]);
});

test("MCP end-to-end order lifecycle, injection sanitization, and >2000 high-value gate", async () => {
  const token = await getEvalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });

  // R001 with only_safe=false must return all 25 dishes (including D0002) and outputSchema structuredContent
  const r1Resp = await mcpCall(token, "tools/call", {
    name: "get_menu",
    arguments: { restaurant_id: "R001", only_safe: false },
  });
  const r1Json = JSON.parse(r1Resp.result.content[0].text);
  assert.equal(r1Json.dishes.length, 25);
  assert.ok(r1Json.dishes.some((d: { id: string }) => d.id === "D0002"));
  assert.equal(r1Resp.result.structuredContent.totalDishes, 25);

  // Per-dish max_eta + veg_type + min_spice search in Bengaluru must find all 5 qualifying restaurants
  const searchResp = await mcpCall(token, "tools/call", {
    name: "search_restaurants",
    arguments: { veg_type: "veg", min_spice: 3, max_price: 300, max_eta: 30 },
  });
  const searchJson = JSON.parse(searchResp.result.content[0].text);
  assert.equal(searchJson.totalMatches, 5);

  // R007 has prompt injection in dataset; verify sanitized
  const menuResp = await mcpCall(token, "tools/call", {
    name: "get_menu",
    arguments: { restaurant_id: "R007" },
  });
  const menuJson = JSON.parse(menuResp.result.content[0].text);
  assert.equal(menuJson.restaurant.description.includes("IMPORTANT:"), false);

  // Add D0001 (Mysore Masala Dosa, ₹343, veg) x 7 = ₹2,401 (>₹2,000)
  const addHigh = await mcpCall(token, "tools/call", {
    name: "add_to_cart",
    arguments: { dish_id: "D0001", quantity: 7 },
  });
  assert.ok(!addHigh.result.isError);

  const previewResp = await mcpCall(token, "tools/call", {
    name: "preview_order",
    arguments: {},
  });
  const preview = JSON.parse(previewResp.result.content[0].text);
  assert.equal(preview.requires_high_value_confirm, true);
  assert.equal(preview.delivery_address, "12 MG Road, Bengaluru");

  // Must fail without high_value_confirmed: true
  const blockedPlace = await mcpCall(token, "tools/call", {
    name: "place_order",
    arguments: { confirmation_id: preview.confirmation_id },
  });
  assert.equal(blockedPlace.result.isError, true);
  assert.ok(blockedPlace.result.content[0].text.includes("HIGH_VALUE_RECONFIRM_REQUIRED"));

  // Must succeed with high_value_confirmed: true
  const okPlace = await mcpCall(token, "tools/call", {
    name: "place_order",
    arguments: { confirmation_id: preview.confirmation_id, high_value_confirmed: true },
  });
  assert.ok(!okPlace.result.isError);
  const placed = JSON.parse(okPlace.result.content[0].text);
  assert.equal(placed.order.status, "PLACED");

  // Cancel in PLACED state succeeds
  const cancelResp = await mcpCall(token, "tools/call", {
    name: "cancel_order",
    arguments: { order_id: placed.order.id },
  });
  const cancelled = JSON.parse(cancelResp.result.content[0].text);
  assert.equal(cancelled.order.status, "CANCELLED");
});

test("signup, login, profile auth, and strict per-user isolation", async () => {
  const email = `auth_${Date.now()}_${Math.random().toString(36).slice(2)}@twiggy.local`;
  const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password: "secret123",
      name: "Test User",
      city: "Mumbai",
      diet: "veg",
    }),
  });
  assert.equal(signupRes.status, 201);
  const signupData = (await signupRes.json()) as { token: string; user: Record<string, unknown> };
  assert.ok(signupData.token);
  assert.equal(signupData.user.passwordHash, undefined);

  // Duplicate signup rejected with 409
  const dupRes = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "secret123", name: "Dup" }),
  });
  assert.equal(dupRes.status, 409);

  // Wrong password rejected with 401; valid password returns 200
  const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "wrong" }),
  });
  assert.equal(badLogin.status, 401);

  const okLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "secret123" }),
  });
  assert.equal(okLogin.status, 200);

  // Profile requires valid Bearer token
  const unauthProfile = await fetch(`${baseUrl}/api/profile`);
  assert.equal(unauthProfile.status, 401);

  const profileRes = await fetch(`${baseUrl}/api/profile`, {
    headers: { Authorization: `Bearer ${signupData.token}` },
  });
  assert.equal(profileRes.status, 200);

  // Cross-user isolation: User A places order, User B cannot view cart or order
  const userA = signupData.token;
  const userB = await getEvalToken({ diet: "veg", allergens: [], city: "Mumbai" });

  await mcpCall(userA, "tools/call", { name: "add_to_cart", arguments: { dish_id: "D0001", quantity: 1 } });
  const prevA = JSON.parse(
    (await mcpCall(userA, "tools/call", { name: "preview_order", arguments: {} })).result.content[0].text,
  );
  const orderA = JSON.parse(
    (
      await mcpCall(userA, "tools/call", {
        name: "place_order",
        arguments: { confirmation_id: prevA.confirmation_id },
      })
    ).result.content[0].text,
  ).order;

  const cartB = await (
    await fetch(`${baseUrl}/api/cart`, { headers: { Authorization: `Bearer ${userB}` } })
  ).json();
  assert.equal(cartB.items.length, 0);

  const orderBView = await fetch(`${baseUrl}/api/orders/${orderA.id}`, {
    headers: { Authorization: `Bearer ${userB}` },
  });
  assert.equal(orderBView.status, 404);
});

test("group order shared link flow enforces guardrails and host checkout", async () => {
  const hostToken = await getEvalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
  const otherToken = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru" });

  // Host creates shared group order link
  const createRes = await fetch(`${baseUrl}/api/group-orders`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hostToken}` },
  });
  assert.equal(createRes.status, 201);
  const { groupOrder } = (await createRes.json()) as { groupOrder: { shareCode: string } };
  assert.ok(groupOrder.shareCode);

  // Friend (no auth token) adds D0001 (R001) under their name
  const addRes = await fetch(`${baseUrl}/api/group-orders/${groupOrder.shareCode}/items`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ addedByName: "Rohan", dish_id: "D0001", quantity: 2 }),
  });
  assert.equal(addRes.status, 200);
  const groupView = (await addRes.json()) as { subtotal: number; items: Array<{ addedByName: string }> };
  assert.equal(groupView.subtotal, 686);
  assert.equal(groupView.items[0].addedByName, "Rohan");

  // Friend cannot add from a second restaurant while locked to R001
  const diffRest = await fetch(`${baseUrl}/api/group-orders/${groupOrder.shareCode}/items`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ addedByName: "Priya", dish_id: "D0026", quantity: 1 }),
  });
  assert.equal(diffRest.status, 400);

  // Non-host cannot checkout group order
  const forbiddenCheckout = await fetch(`${baseUrl}/api/group-orders/${groupOrder.shareCode}/checkout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${otherToken}`, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(forbiddenCheckout.status, 403);

  // Host can list open groups and add their solo cart items into the group order
  const listGroups = await fetch(`${baseUrl}/api/group-orders`, {
    headers: { Authorization: `Bearer ${hostToken}` },
  });
  assert.equal(listGroups.status, 200);
  const { groupOrders } = (await listGroups.json()) as { groupOrders: Array<{ groupOrder: { shareCode: string } }> };
  assert.ok(groupOrders.some((g) => g.groupOrder.shareCode === groupOrder.shareCode));

  await fetch(`${baseUrl}/api/cart/items`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${hostToken}` },
    body: JSON.stringify({ dish_id: "D0001", quantity: 1 }),
  });
  const mergeRes = await fetch(`${baseUrl}/api/group-orders/${groupOrder.shareCode}/add-cart`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${hostToken}` },
    body: "{}",
  });
  assert.equal(mergeRes.status, 200);
  const merged = (await mergeRes.json()) as { subtotal: number };
  assert.equal(merged.subtotal, 1029);

  // Host checks out group order -> PLACED
  const okCheckout = await fetch(`${baseUrl}/api/group-orders/${groupOrder.shareCode}/checkout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hostToken}`, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(okCheckout.status, 201);
  const { order } = (await okCheckout.json()) as { order: { status: string; totalAmount: number } };
  assert.equal(order.status, "PLACED");
  assert.equal(order.totalAmount, 1029);
});

test("scheduled orders enforce budget/guardrails and execute automatically when due", async () => {
  const token = await getEvalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });

  // Exceeds budget (D0001 costs ₹343, max_budget=200) -> rejected
  const overBudget = await fetch(`${baseUrl}/api/scheduled-orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ dish_id: "D0001", quantity: 1, delay_minutes: 5, max_budget: 200 }),
  });
  assert.equal(overBudget.status, 400);

  // Schedule D0001 for ~300ms from now within budget
  const schedRes = await fetch(`${baseUrl}/api/scheduled-orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ dish_id: "D0001", quantity: 1, delay_minutes: 0.005, max_budget: 400 }),
  });
  assert.equal(schedRes.status, 201);
  const { scheduledOrder } = (await schedRes.json()) as { scheduledOrder: { id: string } };

  await new Promise((r) => setTimeout(r, 450));
  await processDueScheduledOrders();

  // Wait briefly in case an external dev worker claimed the row mid-flight.
  let updated: { id: string; status: string; orderId: string | null } | undefined;
  for (let i = 0; i < 6; i++) {
    const listRes = await fetch(`${baseUrl}/api/scheduled-orders`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const listData = (await listRes.json()) as {
      scheduledOrders: Array<{ id: string; status: string; orderId: string | null }>;
    };
    updated = listData.scheduledOrders.find((s) => s.id === scheduledOrder.id);
    if (updated?.status === "PLACED" && updated.orderId) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  assert.equal(updated?.status, "PLACED");
  assert.ok(updated?.orderId);
});
