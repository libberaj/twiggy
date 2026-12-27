const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  pune: { lat: 18.5204, lng: 73.8567 },
};

export interface WeatherContext {
  city: string;
  label: string;
  tempC: number;
  hint: string;
}

const cache = new Map<string, { data: WeatherContext; expiresAt: number }>();

function describeWeather(code: number, tempC: number): { condition: string; hint: string } {
  if (code >= 51) {
    return {
      condition: "Rainy",
      hint: "Rainy weather — suggest hot comfort dishes, chai, pakoras, soups, or spicy curries.",
    };
  }
  if (tempC >= 30) {
    return {
      condition: "Warm",
      hint: "Warm weather — suggest light dishes, curd rice, raita, chaat, or cool desserts.",
    };
  }
  if (tempC <= 18) {
    return {
      condition: "Cool",
      hint: "Cool weather — suggest warm biryanis, noodles, or hot curries.",
    };
  }
  return {
    condition: code <= 2 ? "Clear" : "Cloudy",
    hint: "Pleasant weather — all meal styles fit well.",
  };
}

export async function getCityWeather(city = "Bengaluru"): Promise<WeatherContext | undefined> {
  const key = city.trim().toLowerCase();
  const coords = CITY_COORDS[key] ?? CITY_COORDS.bengaluru;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.data;

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,weather_code`;
    const res = await fetch(url, { signal: AbortSignal.timeout(1200) });
    if (!res.ok) return undefined;
    const json = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
    };
    const tempC = Math.round(json.current?.temperature_2m ?? 26);
    const code = json.current?.weather_code ?? 0;
    const { condition, hint } = describeWeather(code, tempC);
    const data: WeatherContext = {
      city,
      label: `${condition} · ${tempC}°C`,
      tempC,
      hint,
    };
    cache.set(key, { data, expiresAt: Date.now() + 10 * 60 * 1000 });
    return data;
  } catch {
    return undefined;
  }
}
