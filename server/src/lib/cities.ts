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

export function resolveCityInfo(city?: string | null): CityInfo {
  const key = (city ?? "Bengaluru").trim().toLowerCase();
  return CITY_CENTROIDS[key] ?? CITY_CENTROIDS.bengaluru;
}
