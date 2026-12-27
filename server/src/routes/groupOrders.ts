import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../lib/auth.js";
import { computeTravelMinutes } from "../lib/geo.js";
import { HttpError, parseBody } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { getRestaurantMenu, searchRestaurants } from "../services/commerce.js";
import { assertDishSafeForUser, GuardrailError } from "../services/guardrails.js";
import { buildOrderTimeline, startOrderSimulator } from "../services/orderSimulator.js";

export const groupOrdersRouter = Router();

const addGroupItemSchema = z.object({
  addedByName: z.string().trim().min(1).max(50),
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(50),
});

const checkoutSchema = z.object({
  high_value_confirmed: z.boolean().optional(),
});

async function buildGroupOrderView(shareCode: string, browseRestaurantId?: string) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: {
      host: true,
      restaurant: true,
      items: {
        include: { dish: { include: { restaurant: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!group) throw new HttpError(404, "Group order not found");

  const subtotal = group.items.reduce((sum, i) => sum + i.dish.price * i.quantity, 0);
  const travelMinutes = group.restaurant
    ? computeTravelMinutes(group.host.lat, group.host.lng, group.restaurant.lat, group.restaurant.lng)
    : 0;
  const maxPrep =
    group.items.length > 0 ? Math.max(...group.items.map((i) => i.dish.prepMinutes)) : 0;

  const activeRestId = group.restaurantId ?? browseRestaurantId;
  const [restaurants, menu] = await Promise.all([
    group.restaurantId
      ? Promise.resolve([])
      : searchRestaurants(group.host, { only_open: true }).then((list) =>
          list.map((r) => ({
            id: r.id,
            name: r.name,
            cuisine: r.cuisine,
            rating: r.rating,
            etaMinutes: r.etaMinutes,
          })),
        ),
    activeRestId ? getRestaurantMenu(group.host, activeRestId, { only_safe: false }) : Promise.resolve(null),
  ]);

  return {
    groupOrder: {
      id: group.id,
      shareCode: group.shareCode,
      status: group.status,
      orderId: group.orderId,
      restaurantId: group.restaurantId,
      host: {
        name: group.host.name,
        city: group.host.city,
        diet: group.host.diet,
        allergens: group.host.allergens,
      },
    },
    restaurant: group.restaurant
      ? { id: group.restaurant.id, name: group.restaurant.name, city: group.restaurant.city }
      : null,
    items: group.items.map((i) => ({
      id: i.id,
      addedByName: i.addedByName,
      dishId: i.dishId,
      name: i.dish.name,
      price: i.dish.price,
      quantity: i.quantity,
      lineTotal: i.dish.price * i.quantity,
    })),
    subtotal,
    etaMinutes: group.items.length > 0 ? maxPrep + travelMinutes : 0,
    exceedsHighValue: subtotal > 2000,
    restaurants,
    menu,
  };
}

groupOrdersRouter.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const openGroups = await prisma.groupOrder.findMany({
    where: { hostUserId: req.user!.id, status: "OPEN" },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  const views = await Promise.all(openGroups.map((g) => buildGroupOrderView(g.shareCode)));
  res.json({ groupOrders: views });
});

groupOrdersRouter.post("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const shareCode = crypto.randomBytes(4).toString("hex");
  const groupOrder = await prisma.groupOrder.create({
    data: {
      hostUserId: req.user!.id,
      shareCode,
    },
  });
  res.status(201).json({ groupOrder, sharePath: `/group/${shareCode}` });
});

groupOrdersRouter.get("/:shareCode", async (req, res) => {
  const browseId = typeof req.query.restaurant_id === "string" ? req.query.restaurant_id : undefined;
  res.json(await buildGroupOrderView(String(req.params.shareCode), browseId));
});

groupOrdersRouter.post("/:shareCode/items", async (req, res) => {
  const shareCode = String(req.params.shareCode);
  const { addedByName, dish_id, quantity } = parseBody(
    addGroupItemSchema,
    req.body,
    "Invalid group item payload",
  );

  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: { host: true, items: true },
  });
  if (!group) throw new HttpError(404, "Group order not found");
  if (group.status !== "OPEN") {
    throw new HttpError(409, "Group order has already been placed");
  }

  const dish = await prisma.dish.findUnique({
    where: { id: dish_id },
    include: { restaurant: true },
  });
  if (!dish) throw new HttpError(404, `Dish ${dish_id} not found`);

  if (quantity === 0) {
    await prisma.groupOrderItem.deleteMany({
      where: { groupOrderId: group.id, addedByName, dishId: dish_id },
    });
    const remaining = await prisma.groupOrderItem.count({ where: { groupOrderId: group.id } });
    if (remaining === 0 && group.restaurantId) {
      await prisma.groupOrder.update({ where: { id: group.id }, data: { restaurantId: null } });
    }
    res.json(await buildGroupOrderView(shareCode));
    return;
  }

  assertDishSafeForUser(dish, group.host, dish.restaurant);

  if (group.restaurantId && group.restaurantId !== dish.restaurantId) {
    throw new HttpError(400, "Group order is locked to another restaurant");
  }

  await prisma.$transaction(async (tx) => {
    if (!group.restaurantId) {
      await tx.groupOrder.update({
        where: { id: group.id },
        data: { restaurantId: dish.restaurantId },
      });
    }
    await tx.groupOrderItem.upsert({
      where: {
        groupOrderId_addedByName_dishId: {
          groupOrderId: group.id,
          addedByName,
          dishId: dish_id,
        },
      },
      update: { quantity },
      create: {
        groupOrderId: group.id,
        addedByName,
        dishId: dish_id,
        quantity,
      },
    });
  });

  res.json(await buildGroupOrderView(shareCode));
});

groupOrdersRouter.post("/:shareCode/add-cart", requireAuth, async (req: AuthenticatedRequest, res) => {
  const shareCode = String(req.params.shareCode);
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: { host: true },
  });
  if (!group) throw new HttpError(404, "Group order not found");
  if (group.status !== "OPEN") {
    throw new HttpError(409, "Group order has already been placed");
  }

  const cartItems = await prisma.cartItem.findMany({
    where: { userId: req.user!.id },
    include: { dish: { include: { restaurant: true } } },
  });
  if (cartItems.length === 0) {
    throw new HttpError(400, "Your cart is empty");
  }

  const cartRestaurantId = cartItems[0].dish.restaurantId;
  if (group.restaurantId && group.restaurantId !== cartRestaurantId) {
    throw new HttpError(
      400,
      `Group order is locked to restaurant ${group.restaurantId}, but your cart has items from ${cartItems[0].dish.restaurant.name} (${cartRestaurantId})`,
    );
  }

  for (const item of cartItems) {
    assertDishSafeForUser(item.dish, group.host, item.dish.restaurant);
  }

  const addedByName =
    typeof req.body?.addedByName === "string" && req.body.addedByName.trim()
      ? req.body.addedByName.trim().slice(0, 50)
      : req.user!.name;

  await prisma.$transaction(async (tx) => {
    if (!group.restaurantId) {
      await tx.groupOrder.update({
        where: { id: group.id },
        data: { restaurantId: cartRestaurantId },
      });
    }
    for (const item of cartItems) {
      await tx.groupOrderItem.upsert({
        where: {
          groupOrderId_addedByName_dishId: {
            groupOrderId: group.id,
            addedByName,
            dishId: item.dishId,
          },
        },
        update: { quantity: { increment: item.quantity } },
        create: {
          groupOrderId: group.id,
          addedByName,
          dishId: item.dishId,
          quantity: item.quantity,
        },
      });
    }
  });

  res.json(await buildGroupOrderView(shareCode));
});

groupOrdersRouter.post("/:shareCode/checkout", requireAuth, async (req: AuthenticatedRequest, res) => {
  const shareCode = String(req.params.shareCode);
  const { high_value_confirmed } = parseBody(
    checkoutSchema,
    req.body ?? {},
    "Invalid checkout payload",
  );

  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: { items: { include: { dish: { include: { restaurant: true } } } } },
  });
  if (!group) throw new HttpError(404, "Group order not found");
  if (group.hostUserId !== req.user!.id) {
    throw new HttpError(403, "Only the group host can place this order");
  }
  if (group.status !== "OPEN") {
    throw new HttpError(409, "Group order has already been placed");
  }
  if (group.items.length === 0 || !group.restaurantId) {
    throw new HttpError(400, "Group order is empty");
  }

  for (const item of group.items) {
    assertDishSafeForUser(item.dish, req.user!, item.dish.restaurant);
  }

  const totalAmount = group.items.reduce((sum, i) => sum + i.dish.price * i.quantity, 0);
  if (totalAmount > 2000 && high_value_confirmed !== true) {
    throw new GuardrailError(
      "HIGH_VALUE_RECONFIRM_REQUIRED",
      `Group order total ₹${totalAmount} exceeds ₹2,000. Confirmation required.`,
      400,
    );
  }

  const rest = group.items[0].dish.restaurant;
  const travelMinutes = computeTravelMinutes(req.user!.lat, req.user!.lng, rest.lat, rest.lng);
  const etaMinutes = Math.max(...group.items.map((i) => i.dish.prepMinutes)) + travelMinutes;

  const aggregated = new Map<string, { dishId: string; name: string; price: number; quantity: number }>();
  for (const item of group.items) {
    const prev = aggregated.get(item.dishId);
    if (prev) prev.quantity += item.quantity;
    else {
      aggregated.set(item.dishId, {
        dishId: item.dishId,
        name: item.dish.name,
        price: item.dish.price,
        quantity: item.quantity,
      });
    }
  }

  const order = await prisma.$transaction(async (tx) => {
    const created = await tx.order.create({
      data: {
        userId: req.user!.id,
        restaurantId: group.restaurantId!,
        status: "PLACED",
        itemsJson: [...aggregated.values()],
        totalAmount,
        etaMinutes,
        deliveryAddress: req.user!.address,
      },
    });
    await tx.groupOrder.update({
      where: { id: group.id },
      data: { status: "ORDERED", orderId: created.id },
    });
    return created;
  });

  startOrderSimulator(order.id);
  res.status(201).json({ order: { ...order, timeline: buildOrderTimeline(order) } });
});
