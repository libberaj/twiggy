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
  orderType?: "INDIVIDUAL" | "GROUP" | "SCHEDULED";
  itemsJson: CartItemView[];
  totalAmount: number;
  etaMinutes: number;
  deliveryAddress: string;
  createdAt: string;
  orderedAt?: string;
  deliveredAt?: string | null;
  scheduledOrderId?: string | null;
  scheduledFor?: string | null;
  groupItems?: Array<{ addedByName: string; name: string; quantity: number; lineTotal: number }>;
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

export interface GroupOrderItemView {
  id: string;
  addedByName: string;
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
}

export interface GroupOrderView {
  groupOrder: {
    id: string;
    shareCode: string;
    status: "OPEN" | "ORDERED";
    orderId: string | null;
    restaurantId: string | null;
    host: { name: string; city: string; diet: DietType; allergens: string[] };
  };
  restaurant: { id: string; name: string; city: string } | null;
  items: GroupOrderItemView[];
  subtotal: number;
  etaMinutes: number;
  exceedsHighValue: boolean;
  restaurants: Array<{ id: string; name: string; cuisine: string; rating: number; etaMinutes: number }>;
  menu: {
    restaurant: { id: string; name: string; cuisine: string };
    dishes: Array<{
      id: string;
      name: string;
      vegType: string;
      spiceLevel: number;
      price: number;
      etaMinutes: number;
      safeForUser: boolean;
      blockedReason: string | null;
    }>;
  } | null;
}

export async function createGroupOrder(token: string) {
  return apiFetch<{ groupOrder: { id: string; shareCode: string }; sharePath: string }>(
    "/api/group-orders",
    token,
    { method: "POST" },
  );
}

export async function fetchGroupOrder(shareCode: string, restaurantId?: string) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : "";
  return apiFetch<GroupOrderView>(`/api/group-orders/${shareCode}${qs}`);
}

export async function setGroupOrderItem(
  shareCode: string,
  payload: { addedByName: string; dish_id: string; quantity: number },
) {
  return apiFetch<GroupOrderView>(`/api/group-orders/${shareCode}/items`, null, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function listGroupOrders(token: string) {
  return apiFetch<{ groupOrders: GroupOrderView[] }>("/api/group-orders", token);
}

export async function addCartToGroupOrder(token: string, shareCode: string) {
  return apiFetch<GroupOrderView>(`/api/group-orders/${shareCode}/add-cart`, token, {
    method: "POST",
    body: "{}",
  });
}

export async function checkoutGroupOrder(
  token: string,
  shareCode: string,
  highValueConfirmed?: boolean,
) {
  return apiFetch<{ order: OrderView }>(`/api/group-orders/${shareCode}/checkout`, token, {
    method: "POST",
    body: JSON.stringify({ high_value_confirmed: highValueConfirmed }),
  });
}

export interface ScheduledOrderView {
  id: string;
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  quantity: number;
  maxBudget: number;
  totalAmount: number;
  scheduledFor: string;
  status: "SCHEDULED" | "PROCESSING" | "PLACED" | "FAILED" | "CANCELLED";
  orderId: string | null;
  failureReason: string | null;
}

export async function listScheduledOrders(token: string) {
  return apiFetch<{ scheduledOrders: ScheduledOrderView[] }>("/api/scheduled-orders", token);
}

export async function cancelScheduledOrderApi(token: string, id: string) {
  return apiFetch<{ scheduledOrder: ScheduledOrderView }>(`/api/scheduled-orders/${id}/cancel`, token, {
    method: "POST",
  });
}
