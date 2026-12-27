import { getCityWeather } from "@/lib/weather";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const city = searchParams.get("city") || "Bengaluru";
  const weather = await getCityWeather(city);
  return Response.json({ weather: weather ?? null });
}
