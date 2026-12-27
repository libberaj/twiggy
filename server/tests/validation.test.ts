import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createApp } from "../src/app.js";
import { assertAddressMatchesCity, resolveCityInfo } from "../src/lib/cities.js";
import { prisma } from "../src/lib/prisma.js";

interface ValidationFixtures {
  cityResolution: Array<{ input: string; expectedValid: boolean; expectedName?: string }>;
  cityAddressCrossChecks: Array<{ city: string; address: string; expectedValid: boolean }>;
  signupInvalidPayloads: Array<{ label: string; payload: Record<string, unknown> }>;
  profilePatchCases: Array<{ label: string; patch: Record<string, unknown>; expectedStatus: number }>;
  restaurantQueryCases: Array<{ label: string; query: string; expectedStatus: number }>;
  dietAndAllergenBlocks: Array<{
    label: string;
    profile: Record<string, unknown>;
    dishId: string;
    expectedCode: string;
  }>;
}

const fixtures: ValidationFixtures = JSON.parse(
  fs.readFileSync(new URL("./fixtures/validationCases.json", import.meta.url), "utf8"),
);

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

test("fixtures: city resolution and city-address cross-validation", () => {
  for (const row of fixtures.cityResolution) {
    if (row.expectedValid) {
      assert.equal(resolveCityInfo(row.input).name, row.expectedName);
    } else {
      assert.throws(() => resolveCityInfo(row.input));
    }
  }

  for (const row of fixtures.cityAddressCrossChecks) {
    if (row.expectedValid) {
      assert.doesNotThrow(() => assertAddressMatchesCity(row.address, row.city));
    } else {
      assert.throws(() => assertAddressMatchesCity(row.address, row.city));
    }
  }
});

test("fixtures: signup, profile PATCH, and restaurant query validation", async () => {
  for (const c of fixtures.signupInvalidPayloads) {
    const res = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(c.payload),
    });
    assert.equal(res.status, 400, `Expected 400 for signup case: ${c.label}`);
  }

  const evalRes = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" }),
  });
  assert.equal(evalRes.status, 201);
  const { token } = (await evalRes.json()) as { token: string };

  for (const p of fixtures.profilePatchCases) {
    const res = await fetch(`${baseUrl}/api/profile`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(p.patch),
    });
    assert.equal(res.status, p.expectedStatus, `Profile PATCH failed case: ${p.label}`);
  }

  for (const q of fixtures.restaurantQueryCases) {
    const res = await fetch(`${baseUrl}/api/restaurants?${q.query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, q.expectedStatus, `Restaurant query failed case: ${q.label}`);
  }
});

test("fixtures: diet/allergen guardrails, scheduled validation, and order metadata timestamps", async () => {
  for (const block of fixtures.dietAndAllergenBlocks) {
    const tokRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(block.profile),
    });
    assert.equal(tokRes.status, 201);
    const { token } = (await tokRes.json()) as { token: string };

    const cartRes = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ dish_id: block.dishId, quantity: 1 }),
    });
    assert.equal(cartRes.status, 400, `Expected 400 for ${block.label}`);
    const errBody = (await cartRes.json()) as { code?: string };
    assert.equal(errBody.code, block.expectedCode, `Code mismatch for ${block.label}`);
  }

  // Verify invalid schedule payloads and timestamp metadata on placed order
  const okTokRes = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 }),
  });
  const { token } = (await okTokRes.json()) as { token: string };

  const badTime = await fetch(`${baseUrl}/api/scheduled-orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ dish_id: "D0001", quantity: 1, time_ist: "25:99", max_budget: 500 }),
  });
  assert.equal(badTime.status, 400);

  const badDelay = await fetch(`${baseUrl}/api/scheduled-orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ dish_id: "D0001", quantity: 1, delay_minutes: -5, max_budget: 500 }),
  });
  assert.equal(badDelay.status, 400);

  await fetch(`${baseUrl}/api/cart/items`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ dish_id: "D0001", quantity: 1 }),
  });
  const prevRes = await fetch(`${baseUrl}/api/orders/preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: "{}",
  });
  const preview = (await prevRes.json()) as { confirmation_id: string };
  const placeRes = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
  });
  assert.equal(placeRes.status, 201);

  const ordersRes = await fetch(`${baseUrl}/api/orders`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const ordersData = (await ordersRes.json()) as {
    orders: Array<{
      orderType: string;
      orderedAt: string;
      deliveredAt: string | null;
      status: string;
    }>;
  };
  assert.equal(ordersData.orders[0]?.orderType, "INDIVIDUAL");
  assert.ok(ordersData.orders[0]?.orderedAt);
  assert.equal(ordersData.orders[0]?.deliveredAt, null);
});
