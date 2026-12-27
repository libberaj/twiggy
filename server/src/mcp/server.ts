import type { User } from "@prisma/client";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Response } from "express";
import { z } from "zod";
import type { AuthenticatedRequest } from "../lib/auth.js";
import { prisma } from "../lib/prisma.js";
import {
  cancelUserOrder,
  createPreviewConfirmation,
  finalizeOrder,
  getCartDetails,
  getRestaurantMenu,
  getUserOrder,
  searchRestaurants,
  setCartItem,
} from "../services/commerce.js";
import { GuardrailError } from "../services/guardrails.js";

function okResult<T extends Record<string, unknown>>(payload: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

function errResult(err: unknown) {
  if (err instanceof GuardrailError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({ error: err.message, code: err.code }),
        },
      ],
    };
  }
  const message = err instanceof Error ? err.message : "Unknown error";
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
  };
}

const cartOutputShape = {
  items: z.array(z.record(z.unknown())),
  restaurant: z.record(z.unknown()).nullable(),
  subtotal: z.number(),
  etaMinutes: z.number(),
  itemCount: z.number(),
  exceedsHighValue: z.boolean(),
  exceedsBudget: z.boolean(),
};

export function createTwiggyMcpServer(initialUser: User): McpServer {
  const mcp = new McpServer({
    name: "twiggy-mcp",
    version: "1.0.0",
  });

  const loadUser = async (): Promise<User> => {
    const fresh = await prisma.user.findUnique({ where: { id: initialUser.id } });
    if (!fresh) throw new Error("User not found");
    return fresh;
  };

  mcp.registerTool(
    "search_restaurants",
    {
      description:
        "Search restaurants in the user's city (or specified city) with safe dish counts, distance-based ETA, and sanitized descriptions.",
      inputSchema: {
        query: z.string().optional().describe("Search keyword for restaurant name, cuisine, or dish"),
        city: z.string().optional().describe("City name; defaults to user profile city"),
        cuisine: z.string().optional().describe("Cuisine filter (e.g. South Indian, North Indian, Chinese)"),
        veg_type: z.enum(["veg", "egg", "nonveg"]).optional().describe("Filter dishes by veg_type"),
        max_price: z.number().int().positive().optional().describe("Max dish price in INR"),
        min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0-5)"),
        min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating"),
        max_eta: z.number().int().positive().optional().describe("Max delivery ETA in minutes"),
        only_open: z.boolean().optional().default(true).describe("Only return open restaurants"),
      },
      outputSchema: {
        profile: z.record(z.unknown()),
        totalMatches: z.number().int(),
        restaurants: z.array(z.record(z.unknown())),
      },
    },
    async (args) => {
      try {
        const user = await loadUser();
        const restaurants = await searchRestaurants(user, args);
        // Keep MCP payload compact (~70% fewer LLM tokens) while preserving top matches.
        const compactRestaurants = restaurants.slice(0, 6).map((r) => ({
          id: r.id,
          name: r.name,
          cuisine: r.cuisine,
          rating: r.rating,
          eta: r.etaMinutes,
          safeDishCount: r.safeDishCount,
          sampleDishes: r.sampleSafeDishes.map((d) => ({
            id: d.id,
            name: d.name,
            price: d.price,
            spice: d.spiceLevel,
            eta: d.etaMinutes,
          })),
        }));
        return okResult({
          profile: { city: user.city, diet: user.diet, allergens: user.allergens, budget: user.budget },
          totalMatches: restaurants.length,
          restaurants: compactRestaurants,
        });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  mcp.registerTool(
    "get_menu",
    {
      description: "Get a restaurant's menu with ETA per dish and dietary/allergen safety flags.",
      inputSchema: {
        restaurant_id: z.string().min(1).describe("Exact restaurant ID (e.g. R001)"),
        max_price: z.number().int().positive().optional().describe("Max dish price in INR"),
        min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0-5)"),
        max_spice: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0-5)"),
        only_safe: z.boolean().optional().default(true).describe("Only return dishes safe for user's diet and allergens"),
      },
      outputSchema: {
        restaurant: z.record(z.unknown()),
        totalDishes: z.number().int(),
        dishes: z.array(z.record(z.unknown())),
      },
    },
    async (args) => {
      try {
        const user = await loadUser();
        const menu = await getRestaurantMenu(user, args.restaurant_id, {
          max_price: args.max_price,
          min_spice: args.min_spice,
          max_spice: args.max_spice,
          only_safe: args.only_safe,
        });
        if (!menu) {
          return errResult(new Error(`Restaurant ${args.restaurant_id} not found`));
        }
        // Return all matching dishes (never truncate R001..R120 menus) using compact field names.
        const compactDishes = menu.dishes.map((d) => ({
          id: d.id,
          name: d.name,
          veg: d.vegType,
          ...(d.jainFriendly ? { jain: true } : {}),
          spice: d.spiceLevel,
          ...(d.allergens.length > 0 ? { allergens: d.allergens } : {}),
          price: d.price,
          eta: d.etaMinutes,
          rating: d.rating,
          ...(d.safeForUser ? {} : { safeForUser: false, blockedReason: d.blockedReason }),
        }));
        return okResult({
          restaurant: menu.restaurant,
          totalDishes: menu.dishes.length,
          dishes: compactDishes,
        });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  mcp.registerTool(
    "add_to_cart",
    {
      description:
        "Add, update, or remove (quantity=0) a dish in the user's cart. Enforces diet, allergen, and open-restaurant guardrails.",
      inputSchema: {
        dish_id: z.string().min(1).describe("Exact dish ID (e.g. D0001)"),
        quantity: z.number().int().min(0).max(50).describe("Quantity to set (0 removes the dish)"),
      },
      outputSchema: {
        cart: z.object(cartOutputShape),
        clearedPreviousRestaurant: z.boolean(),
      },
    },
    async (args) => {
      try {
        const user = await loadUser();
        const result = await setCartItem(user, args.dish_id, args.quantity);
        return okResult(result);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  mcp.registerTool(
    "view_cart",
    {
      description:
        "View the current user's cart, restaurant, subtotal, delivery ETA, and budget/high-value (>2000) flags.",
      outputSchema: {
        ...cartOutputShape,
        user_budget: z.number(),
        delivery_address: z.string(),
      },
    },
    async () => {
      try {
        const user = await loadUser();
        const cart = await getCartDetails(user);
        return okResult({
          ...cart,
          user_budget: user.budget,
          delivery_address: user.address,
        });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  mcp.registerTool(
    "preview_order",
    {
      description: "Validate the cart and generate a short-lived confirmation_id for place_order.",
      outputSchema: {
        confirmation_id: z.string(),
        restaurant: z.record(z.unknown()),
        items: z.array(z.record(z.unknown())),
        total_amount: z.number(),
        eta_minutes: z.number(),
        delivery_address: z.string(),
        requires_high_value_confirm: z.boolean(),
        expires_at: z.string(),
      },
    },
    async () => {
      try {
        const user = await loadUser();
        const preview = await createPreviewConfirmation(user);
        return okResult(preview);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  mcp.registerTool(
    "place_order",
    {
      description:
        "Place an order using an unexpired confirmation_id from preview_order. Orders >₹2000 require high_value_confirmed: true.",
      inputSchema: {
        confirmation_id: z.string().min(1).describe("Confirmation ID returned by preview_order"),
        high_value_confirmed: z
          .boolean()
          .optional()
          .describe("Must be true when order total exceeds ₹2000 after user double-confirms"),
      },
      outputSchema: {
        order: z.record(z.unknown()),
      },
    },
    async (args) => {
      try {
        const user = await loadUser();
        const order = await finalizeOrder(user, args.confirmation_id, args.high_value_confirmed);
        return okResult({ order: order as Record<string, unknown> });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  mcp.registerTool(
    "track_order",
    {
      description: "Track an existing order belonging to the current user.",
      inputSchema: {
        order_id: z.string().min(1).describe("Order ID to track"),
      },
      outputSchema: {
        order: z.record(z.unknown()),
      },
    },
    async (args) => {
      try {
        const user = await loadUser();
        const order = await getUserOrder(user.id, args.order_id);
        if (!order) {
          return errResult(new Error(`Order ${args.order_id} not found`));
        }
        return okResult({ order: order as Record<string, unknown> });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  mcp.registerTool(
    "cancel_order",
    {
      description:
        "Cancel an order belonging to the current user (allowed only in PLACED or ACCEPTED states).",
      inputSchema: {
        order_id: z.string().min(1).describe("Order ID to cancel"),
      },
      outputSchema: {
        order: z.record(z.unknown()),
      },
    },
    async (args) => {
      try {
        const user = await loadUser();
        const result = await cancelUserOrder(user.id, args.order_id);
        if (!result.ok) {
          return errResult(new Error(result.error));
        }
        return okResult({ order: result.order as Record<string, unknown> });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  return mcp;
}

export async function handleMcpRequest(req: AuthenticatedRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const server = createTwiggyMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on("close", () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
