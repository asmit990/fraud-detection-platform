import { Transaction } from "../types";

export function nightActivityRule(
  transaction: Transaction,
  userTimeZone?: string
): number {
  if (!transaction || !transaction.timestamp) {
    return 0;
  }

  const date = new Date(transaction.timestamp);
  if (isNaN(date.getTime())) {
    return 0;
  }

  let hour: number;

  if (userTimeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: userTimeZone,
        hour: "numeric",
        hourCycle: "h23",
      }).formatToParts(date);

      const hourPart = parts.find((part) => part.type === "hour");
      hour = hourPart ? Number(hourPart.value) : date.getHours();
    } catch {
      hour = date.getHours();
    }
  } else {
    hour = date.getHours();
  }


  return hour >= 1 && hour <= 5 ? 20 : 0;
}


