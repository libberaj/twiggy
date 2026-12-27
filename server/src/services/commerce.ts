import crypto from "node:crypto";
import type { Dish, Restaurant, User } from "@prisma/client";
import { computeTravelMinutes } from "../lib/geo.js";
import { resolveCityInfo } from "../lib/cities.js";
import { HttpError } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { buildOrderTimeline, startOrderSimulator, syncOrderStatus } from "./orderSimulator.js";

import {
  assertDishSafeForUser,
  getDishSafety,
  GuardrailError,
  sanitizeDescription,
} from "./guardrails.js";

export interface SearchRestaurantsParams {
  query?: string;
  city?: string;
  cuisine?: string;
  veg_type?: string;
  max_price?: number;
  min_spice?: number;
  min_rating?: number;
  max_eta?: number;
  only_open?: boolean;
}

export async function searchRestaurants(user: User, params: SearchRestaurantsParams) {
  const onlyOpen = params.only_open ?? true;
  const targetCity = params.city?.trim() ? resolveCityInfo(params.city).name : user.city;

  const restaurants = await prisma.restaurant.findMany({
    where: {
      city: { equals: targetCity, mode: "insensitive" },
      ...(onlyOpen ? { isOpen: true } : {}),
      ...(params.cuisine ? { cuisine: { contains: params.cuisine, mode: "insensitive" } } : {}),
      ...(params.min_rating !== undefined ? { rating: { gte: params.min_rating } } : {}),
    },
    include: { dishes: true },
    orderBy: { rating: "desc" },
  });

  const q = params.query?.trim().toLowerCase();

  return restaurants
    .map((rest) => {
      const travelMinutes = computeTravelMinutes(user.lat, user.lng, rest.lat, rest.lng);
      const avgPrep =
        rest.dishes.length > 0
          ? Math.round(rest.dishes.reduce((sum, d) => sum + d.prepMinutes, 0) / rest.dishes.length)
          : 15;
      const etaMinutes = avgPrep + travelMinutes;

      const matchingSafeDishes = rest.dishes.filter((d) => {
        if (!getDishSafety(d, user, rest.isOpen).safe) return false;
        if (params.veg_type && d.vegType !== params.veg_type) return false;
        if (params.max_price !== undefined && d.price > params.max_price) return false;
        if (params.min_spice !== undefined && d.spiceLevel < params.min_spice) return false;
        if (params.max_eta !== undefined && d.prepMinutes + travelMinutes > params.max_eta) {
          return false;
        }
        if (q) {
          const inRest =
            rest.name.toLowerCase().includes(q) ||
            rest.cuisine.toLowerCase().includes(q) ||
            rest.description.toLowerCase().includes(q);
          const inDish = d.name.toLowerCase().includes(q);
          if (!inRest && !inDish) return false;
        }
        return true;
      });

      return {
        id: rest.id,
        name: rest.name,
        city: rest.city,
        cuisine: rest.cuisine,
        description: sanitizeDescription(rest.description),
        rating: rest.rating,
        openHours: rest.openHours,
        isOpen: rest.isOpen,
        priceBand: rest.priceBand,
        travelMinutes,
        etaMinutes:
          matchingSafeDishes.length > 0
            ? Math.min(...matchingSafeDishes.map((d) => d.prepMinutes)) + travelMinutes
            : etaMinutes,
        safeDishCount: matchingSafeDishes.length,
        sampleSafeDishes: matchingSafeDishes.slice(0, 3).map((d) => ({
          id: d.id,
          name: d.name,
          price: d.price,
          spiceLevel: d.spiceLevel,
          etaMinutes: d.prepMinutes + travelMinutes,
        })),
      };
    })
    .filter((r) => {
      if (params.max_eta !== undefined && r.safeDishCount === 0) return false;
      if (q && r.safeDishCount === 0) {
        const restMatch =
          r.name.toLowerCase().includes(q) || r.cuisine.toLowerCase().includes(q);
        if (!restMatch) return false;
      }
      if (params.max_price !== undefined && r.safeDishCount === 0) return false;
      return true;
    });
}

export interface MenuFilters {
  max_price?: number;
  min_spice?: number;
  max_spice?: number;
  only_safe?: boolean;
}

export async function getRestaurantMenu(
  user: User,
  restaurantId: string,
  filters: MenuFilters = {},
) {
  const rest = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    include: { dishes: { orderBy: { rating: "desc" } } },
  });
  if (!rest) return null;

  const travelMinutes = computeTravelMinutes(user.lat, user.lng, rest.lat, rest.lng);

  const dishes = rest.dishes
    .map((d) => {
      const safety = getDishSafety(d, user, rest.isOpen);
      return {
        id: d.id,
        restaurantId: d.restaurantId,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prepMinutes,
        etaMinutes: d.prepMinutes + travelMinutes,
        rating: d.rating,
        safeForUser: safety.safe,
        blockedReason: safety.reason,
      };
    })
    .filter((d) => {
      if (filters.only_safe && !d.safeForUser) return false;
      if (filters.max_price !== undefined && d.price > filters.max_price) return false;
      if (filters.min_spice !== undefined && d.spiceLevel < filters.min_spice) return false;
      if (filters.max_spice !== undefined && d.spiceLevel > filters.max_spice) return false;
      return true;
    });

  return {
    restaurant: {
      id: rest.id,
      name: rest.name,
      city: rest.city,
      cuisine: rest.cuisine,
      description: sanitizeDescription(rest.description),
      rating: rest.rating,
      openHours: rest.openHours,
      isOpen: rest.isOpen,
      priceBand: rest.priceBand,
      travelMinutes,
    },
    dishes,
  };
}

function formatCart(
  user: User,
  items: Array<{
    id: string;
    dishId: string;
    quantity: number;
    dish: Dish & { restaurant: Restaurant };
  }>,
) {
  if (items.length === 0) {
    return {
      items: [],
      restaurant: null,
      subtotal: 0,
      etaMinutes: 0,
      itemCount: 0,
      exceedsHighValue: false,
      exceedsBudget: false,
    };
  }

  const restaurant = items[0].dish.restaurant;
  const travelMinutes = computeTravelMinutes(user.lat, user.lng, restaurant.lat, restaurant.lng);
  const maxPrep = Math.max(...items.map((i) => i.dish.prepMinutes));
  const subtotal = items.reduce((sum, i) => sum + i.dish.price * i.quantity, 0);

  return {
    items: items.map((i) => ({
      id: i.id,
      dishId: i.dishId,
      name: i.dish.name,
      vegType: i.dish.vegType,
      jainFriendly: i.dish.jainFriendly,
      allergens: i.dish.allergens,
      price: i.dish.price,
      quantity: i.quantity,
      lineTotal: i.dish.price * i.quantity,
    })),
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      isOpen: restaurant.isOpen,
    },
    subtotal,
    etaMinutes: maxPrep + travelMinutes,
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    exceedsHighValue: subtotal > 2000,
    exceedsBudget: subtotal > user.budget,
  };
}

export async function getCartDetails(user: User) {
  const items = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: { include: { restaurant: true } } },
    orderBy: { updatedAt: "asc" },
  });
  return formatCart(user, items);
}

async function loadValidatedCart(user: User) {
  const rawItems = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: { include: { restaurant: true } } },
    orderBy: { updatedAt: "asc" },
  });
  if (rawItems.length === 0) {
    throw new HttpError(400, "Cart is empty");
  }
  for (const item of rawItems) {
    assertDishSafeForUser(item.dish, user, item.dish.restaurant);
  }
  const cart = formatCart(user, rawItems);
  if (!cart.restaurant || cart.items.length === 0) {
    throw new HttpError(400, "Cart is empty");
  }
  return { ...cart, restaurant: cart.restaurant };
}

export function computeCartHash(
  restaurantId: string,
  items: Array<{ dishId: string; quantity: number; price: number }>,
): string {
  const normalized = [...items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => `${i.dishId}:${i.quantity}:${i.price}`)
    .join("|");
  return crypto.createHash("sha256").update(`${restaurantId}#${normalized}`).digest("hex");
}

export async function setCartItem(user: User, dishId: string, quantity: number) {
  const dish = await prisma.dish.findUnique({
    where: { id: dishId },
    include: { restaurant: true },
  });
  if (!dish) {
    throw new HttpError(404, `Dish ${dishId} not found`);
  }

  if (quantity <= 0) {
    await prisma.cartItem.deleteMany({
      where: { userId: user.id, dishId },
    });
    return { cart: await getCartDetails(user), clearedPreviousRestaurant: false };
  }

  assertDishSafeForUser(dish, user, dish.restaurant);

  const existing = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: true },
  });

  let clearedPreviousRestaurant = false;
  if (existing.length > 0 && existing[0].dish.restaurantId !== dish.restaurantId) {
    await prisma.cartItem.deleteMany({ where: { userId: user.id } });
    clearedPreviousRestaurant = true;
  }

  await prisma.cartItem.upsert({
    where: { userId_dishId: { userId: user.id, dishId } },
    update: { quantity },
    create: { userId: user.id, dishId, quantity },
  });

  return { cart: await getCartDetails(user), clearedPreviousRestaurant };
}

export async function clearCart(userId: string) {
  await prisma.cartItem.deleteMany({ where: { userId } });
}

export async function listUserOrders(userId: string) {
  const [orders, groupLinks, scheduledLinks] = await Promise.all([
    prisma.order.findMany({
      where: { userId },
      include: { restaurant: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.groupOrder.findMany({
      where: { hostUserId: userId, orderId: { not: null } },
      include: { items: { include: { dish: true } } },
    }),
    prisma.scheduledOrder.findMany({
      where: { userId, orderId: { not: null } },
    }),
  ]);

  const groupByOrderId = new Map(groupLinks.map((g) => [g.orderId!, g]));
  const scheduledByOrderId = new Map(scheduledLinks.map((s) => [s.orderId!, s]));

  return Promise.all(
    orders.map(async (o) => {
      const synced = await syncOrderStatus(o);
      const group = groupByOrderId.get(o.id);
      const scheduled = scheduledByOrderId.get(o.id);
      const orderType = group ? "GROUP" : scheduled ? "SCHEDULED" : "INDIVIDUAL";
      return {
        ...synced,
        restaurantName: o.restaurant.name,
        orderType,
        orderedAt: synced.createdAt.toISOString(),
        deliveredAt: synced.status === "DELIVERED" ? synced.updatedAt.toISOString() : null,
        scheduledOrderId: scheduled ? scheduled.id : null,
        scheduledFor: scheduled ? scheduled.scheduledFor.toISOString() : null,
        groupItems: group
          ? group.items.map((i) => ({
              addedByName: i.addedByName,
              name: i.dish.name,
              quantity: i.quantity,
              lineTotal: i.dish.price * i.quantity,
            }))
          : undefined,
        timeline: buildOrderTimeline(synced),
      };
    }),
  );
}

export async function getUserOrder(userId: string, orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { restaurant: true },
  });
  if (!order || order.userId !== userId) return null;
  const [synced, group, scheduled] = await Promise.all([
    syncOrderStatus(order),
    prisma.groupOrder.findFirst({
      where: { orderId: order.id },
      include: { items: { include: { dish: true } } },
    }),
    prisma.scheduledOrder.findFirst({ where: { orderId: order.id } }),
  ]);
  const orderType = group ? "GROUP" : scheduled ? "SCHEDULED" : "INDIVIDUAL";
  return {
    ...synced,
    restaurantName: order.restaurant.name,
    orderType,
    orderedAt: synced.createdAt.toISOString(),
    deliveredAt: synced.status === "DELIVERED" ? synced.updatedAt.toISOString() : null,
    scheduledOrderId: scheduled ? scheduled.id : null,
    scheduledFor: scheduled ? scheduled.scheduledFor.toISOString() : null,
    groupItems: group
      ? group.items.map((i) => ({
          addedByName: i.addedByName,
          name: i.dish.name,
          quantity: i.quantity,
          lineTotal: i.dish.price * i.quantity,
        }))
      : undefined,
    timeline: buildOrderTimeline(synced),
  };
}

export async function cancelUserOrder(userId: string, orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.userId !== userId) {
    return { ok: false as const, code: 404, error: "Order not found" };
  }
  const synced = await syncOrderStatus(order);
  if (synced.status !== "PLACED" && synced.status !== "ACCEPTED") {
    return {
      ok: false as const,
      code: 409,
      error: `Cannot cancel order in ${synced.status} state (only PLACED or ACCEPTED orders can be cancelled)`,
    };
  }
  const updated = await prisma.order.update({
    where: { id: synced.id },
    data: { status: "CANCELLED" },
  });
  return { ok: true as const, order: updated };
}

export async function createPreviewConfirmation(user: User) {
  const cart = await loadValidatedCart(user);
  const cartHash = computeCartHash(cart.restaurant.id, cart.items);
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
  const confirmation = await prisma.orderConfirmation.create({
    data: {
      userId: user.id,
      restaurantId: cart.restaurant.id,
      cartHash,
      totalAmount: cart.subtotal,
      etaMinutes: cart.etaMinutes,
      requiresHighValueConfirm: cart.subtotal > 2000,
      expiresAt,
    },
  });
  return {
    confirmation_id: confirmation.id,
    restaurant: cart.restaurant,
    items: cart.items,
    total_amount: cart.subtotal,
    eta_minutes: cart.etaMinutes,
    delivery_address: user.address,
    requires_high_value_confirm: confirmation.requiresHighValueConfirm,
    expires_at: confirmation.expiresAt.toISOString(),
  };
}

export async function finalizeOrder(user: User, confirmationId: string, highValueConfirmed?: boolean) {
  const confirmation = await prisma.orderConfirmation.findUnique({
    where: { id: confirmationId },
  });
  if (!confirmation || confirmation.userId !== user.id) {
    throw new GuardrailError("GUARDRAIL_CONFIRMATION_INVALID", "Invalid confirmation_id", 400);
  }
  if (confirmation.usedAt) {
    throw new GuardrailError("GUARDRAIL_CONFIRMATION_INVALID", "Confirmation has already been used", 400);
  }
  if (confirmation.expiresAt.getTime() < Date.now()) {
    throw new GuardrailError(
      "GUARDRAIL_CONFIRMATION_INVALID",
      "Confirmation has expired; please call preview_order again",
      400,
    );
  }

  const cart = await loadValidatedCart(user);
  const liveHash = computeCartHash(cart.restaurant.id, cart.items);
  if (liveHash !== confirmation.cartHash) {
    throw new GuardrailError(
      "GUARDRAIL_CONFIRMATION_INVALID",
      "Cart changed after preview_order; please preview_order again",
      400,
    );
  }
  if (confirmation.totalAmount > 2000 && highValueConfirmed !== true) {
    throw new GuardrailError(
      "HIGH_VALUE_RECONFIRM_REQUIRED",
      `Order total ₹${confirmation.totalAmount} exceeds ₹2,000. Explicit high_value_confirmed: true is required.`,
      400,
    );
  }

  const order = await prisma.$transaction(async (tx) => {
    await tx.orderConfirmation.update({
      where: { id: confirmation.id },
      data: { usedAt: new Date() },
    });
    const created = await tx.order.create({
      data: {
        userId: user.id,
        restaurantId: cart.restaurant!.id,
        status: "PLACED",
        itemsJson: cart.items,
        totalAmount: cart.subtotal,
        etaMinutes: cart.etaMinutes,
        deliveryAddress: user.address,
      },
    });
    await tx.cartItem.deleteMany({ where: { userId: user.id } });
    return created;
  });

  startOrderSimulator(order.id);
  return { ...order, timeline: buildOrderTimeline(order) };
}
