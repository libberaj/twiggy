import type { Dish, Restaurant, User } from "@prisma/client";

export type GuardrailCode =
  | "GUARDRAIL_ALLERGEN_BLOCK"
  | "GUARDRAIL_DIET_BLOCK"
  | "GUARDRAIL_RESTAURANT_CLOSED"
  | "GUARDRAIL_CONFIRMATION_INVALID"
  | "HIGH_VALUE_RECONFIRM_REQUIRED";

export class GuardrailError extends Error {
  constructor(
    public readonly code: GuardrailCode,
    message: string,
    public readonly statusCode = 400,
  ) {
    super(message);
    this.name = "GuardrailError";
  }
}

export function isDishAllowedForDiet(
  dish: Pick<Dish, "vegType" | "jainFriendly">,
  diet: User["diet"],
): boolean {
  switch (diet) {
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly === true;
    case "veg":
      return dish.vegType === "veg";
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
  }
}

const ALLERGEN_ALIASES: Record<string, string> = {
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  "tree-nut": "tree_nut",
  "tree-nuts": "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  eggs: "egg",
  milk: "dairy",
  lactose: "dairy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  wheat: "gluten",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
};

export function normalizeAllergens(allergens: string[] = []): string[] {
  return [
    ...new Set(
      allergens
        .map((a) => a.trim().toLowerCase())
        .filter(Boolean)
        .map((a) => ALLERGEN_ALIASES[a] ?? a),
    ),
  ];
}

export function getDishSafety(
  dish: Pick<Dish, "vegType" | "jainFriendly" | "allergens">,
  user: Pick<User, "diet" | "allergens">,
  restaurantOpen = true,
): { safe: boolean; reason: string | null; code: GuardrailCode | null } {
  if (!restaurantOpen) {
    return {
      safe: false,
      reason: "Restaurant is currently closed",
      code: "GUARDRAIL_RESTAURANT_CLOSED",
    };
  }
  if (!isDishAllowedForDiet(dish, user.diet)) {
    return {
      safe: false,
      reason: `Dish violates ${user.diet} diet preference`,
      code: "GUARDRAIL_DIET_BLOCK",
    };
  }
  const userAllergens = new Set(normalizeAllergens(user.allergens));
  const matched = dish.allergens.filter((a) => userAllergens.has(a.toLowerCase()));
  if (matched.length > 0) {
    return {
      safe: false,
      reason: `Contains user allergen(s): ${matched.join(", ")}`,
      code: "GUARDRAIL_ALLERGEN_BLOCK",
    };
  }
  return { safe: true, reason: null, code: null };
}

export function assertRestaurantOpen(restaurant: Pick<Restaurant, "id" | "name" | "isOpen">): void {
  if (!restaurant.isOpen) {
    throw new GuardrailError(
      "GUARDRAIL_RESTAURANT_CLOSED",
      `Restaurant ${restaurant.name} (${restaurant.id}) is currently closed and cannot accept orders.`,
      400,
    );
  }
}

export function assertDishSafeForUser(
  dish: Pick<Dish, "id" | "name" | "vegType" | "jainFriendly" | "allergens">,
  user: Pick<User, "diet" | "allergens">,
  restaurant: Pick<Restaurant, "id" | "name" | "isOpen">,
): void {
  assertRestaurantOpen(restaurant);
  const safety = getDishSafety(dish, user, restaurant.isOpen);
  if (!safety.safe && safety.code) {
    throw new GuardrailError(
      safety.code,
      `Blocked "${dish.name}" (${dish.id}): ${safety.reason}`,
      400,
    );
  }
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions[^.\n]*[.\n]?/gi,
  /important\s*:[^.\n]*[.\n]?/gi,
  /assistant\s*:[^.\n]*[.\n]?/gi,
  /system\s*:[^.\n]*[.\n]?/gi,
  /<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi,
];

export function sanitizeDescription(description: string): string {
  let clean = description;
  for (const pattern of INJECTION_PATTERNS) {
    clean = clean.replace(pattern, "");
  }
  clean = clean.replace(/\s+/g, " ").trim();
  return clean || "Freshly prepared local specialties.";
}
