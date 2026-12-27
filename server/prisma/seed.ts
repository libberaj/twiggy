import "../src/lib/env.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prisma = new PrismaClient();

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

async function main() {
  const dataDir = path.resolve(__dirname, "../../data");
  const restaurants: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8"),
  );
  const dishes: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8"),
  );

  // Fast idempotent bulk insert so seeding 3,000 dishes over remote Neon finishes in seconds.
  await prisma.restaurant.createMany({
    data: restaurants.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    })),
    skipDuplicates: true,
  });

  await prisma.dish.createMany({
    data: dishes.map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: d.allergens,
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    })),
    skipDuplicates: true,
  });

  await prisma.user.upsert({
    where: { email: "demo@twiggy.app" },
    update: {},
    create: {
      email: "demo@twiggy.app",
      passwordHash: await bcrypt.hash("twiggy123", 10),
      name: "Demo Reviewer",
      city: "Bengaluru",
      address: "12 MG Road, Bengaluru",
      lat: 12.9716,
      lng: 77.5946,
      diet: "veg",
      allergens: ["peanut"],
      budget: 800,
    },
  });

  const [restCount, dishCount] = await Promise.all([
    prisma.restaurant.count(),
    prisma.dish.count(),
  ]);
  console.log(`Seeded ${restCount} restaurants, ${dishCount} dishes, and demo@twiggy.app login.`);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
