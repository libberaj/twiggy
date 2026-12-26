export const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000"
).replace(/\/$/, "");

export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export const DIETS: DietType[] = ["veg", "jain", "eggetarian", "nonveg"];

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  budget: number;
}

export interface CartItemView {
  id: string;
  dishId: string;
  name: string;
  vegType: string;
  price: number;
  quantity: number;
  lineTotal: number;
}

export interface CartView {
  items: CartItemView[];
  restaurant: { id: string; name: string; city: string; isOpen: boolean } | null;
  subtotal: number;
  etaMinutes: number;
  itemCount: number;
  exceedsHighValue: boolean;
  exceedsBudget: boolean;
}

export interface OrderView {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  itemsJson: CartItemView[];
  totalAmount: number;
  etaMinutes: number;
  deliveryAddress: string;
  createdAt: string;
}

async function apiFetch<T>(path: string, token?: string | null, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function createDemoToken(profile: {
  diet: DietType;
  allergens: string[];
  city: string;
  budget: number;
}) {
  return apiFetch<{ token: string }>("/api/eval/token", null, {
    method: "POST",
    body: JSON.stringify(profile),
  });
}

export async function signupUser(payload: {
  email: string;
  password: string;
  name: string;
  city: string;
  diet: DietType;
}) {
  return apiFetch<{ token: string; user: UserProfile }>("/api/auth/signup", null, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function loginUser(payload: { email: string; password: string }) {
  return apiFetch<{ token: string; user: UserProfile }>("/api/auth/login", null, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchProfile(token: string) {
  return apiFetch<{ user: UserProfile }>("/api/profile", token);
}

export async function patchProfile(token: string, updates: Partial<UserProfile>) {
  return apiFetch<{ user: UserProfile }>("/api/profile", token, {
    method: "PATCH",
    body: JSON.stringify(updates),
  });
}

export async function fetchCart(token: string) {
  return apiFetch<CartView>("/api/cart", token);
}

export async function updateCartItem(token: string, dish_id: string, quantity: number) {
  return apiFetch<{ cart: CartView }>("/api/cart/items", token, {
    method: "POST",
    body: JSON.stringify({ dish_id, quantity }),
  });
}

export async function clearUserCart(token: string) {
  return apiFetch<{ ok: boolean }>("/api/cart", token, { method: "DELETE" });
}

export async function fetchOrders(token: string) {
  return apiFetch<{ orders: OrderView[] }>("/api/orders", token);
}

export async function cancelOrderApi(token: string, orderId: string) {
  return apiFetch<{ order: OrderView }>(`/api/orders/${orderId}/cancel`, token, {
    method: "POST",
  });
}

export function getOrderStreamUrl(orderId: string, token: string): string {
  return `${API_BASE}/api/orders/${orderId}/stream?token=${encodeURIComponent(token)}`;
}
