export function getIstMealContext(now = new Date()): {
  istTime: string;
  mealSlot: string;
} {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const hour = ist.getUTCHours();
  const minute = ist.getUTCMinutes();
  const istTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} IST`;

  let mealSlot = "dinner";
  if (hour >= 6 && hour < 11) mealSlot = "breakfast";
  else if (hour >= 11 && hour < 16) mealSlot = "lunch";
  else if (hour >= 16 && hour < 19) mealSlot = "evening snacks";
  else if (hour >= 19 && hour < 23) mealSlot = "dinner";
  else mealSlot = "late-night";

  return { istTime, mealSlot };
}
