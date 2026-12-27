import { HttpError } from "./http.js";

export interface CityInfo {
  name: string;
  lat: number;
  lng: number;
  defaultAddress: string;
}

export const CITY_CENTROIDS: Record<string, CityInfo> = {
  bengaluru: {
    name: "Bengaluru",
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: "12 MG Road, Bengaluru",
  },
  mumbai: {
    name: "Mumbai",
    lat: 19.076,
    lng: 72.8777,
    defaultAddress: "12 MG Road, Mumbai",
  },
  delhi: {
    name: "Delhi",
    lat: 28.6139,
    lng: 77.209,
    defaultAddress: "12 MG Road, Delhi",
  },
  hyderabad: {
    name: "Hyderabad",
    lat: 17.385,
    lng: 78.4867,
    defaultAddress: "12 MG Road, Hyderabad",
  },
  chennai: {
    name: "Chennai",
    lat: 13.0827,
    lng: 80.2707,
    defaultAddress: "12 MG Road, Chennai",
  },
  pune: {
    name: "Pune",
    lat: 18.5204,
    lng: 73.8567,
    defaultAddress: "12 MG Road, Pune",
  },
};

const CITY_ALIASES: Record<string, string> = {
  bengaluru: "bengaluru",
  bangalore: "bengaluru",
  mumbai: "mumbai",
  bombay: "mumbai",
  delhi: "delhi",
  "new delhi": "delhi",
  hyderabad: "hyderabad",
  chennai: "chennai",
  madras: "chennai",
  pune: "pune",
  poona: "pune",
};

export function resolveCityInfo(city?: string | null): CityInfo {
  if (!city || !city.trim()) return CITY_CENTROIDS.bengaluru;
  const canonical = CITY_ALIASES[city.trim().toLowerCase()];
  if (!canonical) {
    throw new HttpError(
      400,
      `Unsupported city "${city}". Supported cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.`,
    );
  }
  return CITY_CENTROIDS[canonical];
}

export function assertAddressMatchesCity(address: string, cityName: string): void {
  const trimmed = address.trim();
  if (trimmed.length < 5) {
    throw new HttpError(400, "Delivery address must be at least 5 characters long");
  }
  const targetKey = CITY_ALIASES[cityName.trim().toLowerCase()] ?? cityName.trim().toLowerCase();
  const lower = trimmed.toLowerCase();
  for (const [alias, canonical] of Object.entries(CITY_ALIASES)) {
    const pattern = new RegExp(`\\b${alias}\\b`, "i");
    if (pattern.test(lower) && canonical !== targetKey) {
      throw new HttpError(
        400,
        `Address mentions ${CITY_CENTROIDS[canonical].name}, which conflicts with selected city ${CITY_CENTROIDS[targetKey]?.name ?? cityName}`,
      );
    }
  }
}
