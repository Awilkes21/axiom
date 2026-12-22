import type { Summary } from "./feedback";

// Only use the public, deduplicated opponent votes. Scheduling activity has
// a different time window and isn't an additional vote.
export function opponentRating(reviews?: Summary | null) {
  if (!reviews || reviews.total < 3) return null;
  const { recommend, punctual, communication, total } = reviews;
  const positive = recommend + punctual + communication;
  const possible = 3 * total;
  const tenths = Math.round((50 * positive) / possible);
  return (tenths / 10).toFixed(1);
}

export type Reliability = {
  responses: { requests: number; replies: number; medianSeconds: number | null } | null;
  bookings: { bookings: number; canceled: number } | null;
};

export function replyTime(seconds: number | null) {
  if (seconds === null) return "—";
  if (seconds < 60) return "<1 min";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes + " min";
  if (minutes >= 1440) return (minutes / 1440).toFixed(1) + " days";
  return Math.floor(minutes / 60) + "h" + (minutes % 60 ? " " + (minutes % 60) + "m" : "");
}

export function percent(count: number, total: number) {
  const rounded = Math.round((count * 100) / total);
  if (count > 0 && rounded === 0) return "<1%";
  if (count < total && rounded === 100) return ">99%";
  return rounded + "%";
}

export function reliabilityLine({ responses, bookings }: Reliability) {
  return [
    responses && percent(responses.replies, responses.requests) + " reply rate",
    bookings && percent(bookings.canceled, bookings.bookings) + " canceled",
  ]
    .filter(Boolean)
    .join(" · ");
}
