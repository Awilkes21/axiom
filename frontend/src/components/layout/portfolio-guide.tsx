"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import "./portfolio-guide.css";

export function PortfolioGuide({
  teamId,
  booking,
}: {
  teamId: number;
  booking?: { id: number; start: string };
}) {
  const path = usePathname();
  const params = useSearchParams();
  const schedule = "/dashboard?teamId=" + teamId;
  const confirmed = booking
    ? schedule + "&scrimId=" + booking.id + "&start=" + encodeURIComponent(booking.start)
    : schedule;
  return (
    <aside className="portfolio-guide" aria-label="Portfolio walkthrough">
      <div>
        <p>
          <strong>Portfolio demo</strong> <small>· Sample data · Read-only</small>
        </p>
        <small className="portfolio-guide-intro">
          Follow a captain from lineup availability to a booked scrim.
        </small>
      </div>
      <nav aria-label="Demo walkthrough">
        <Link
          href={schedule + "&view=best"}
          aria-current={path === "/dashboard" && params.get("view") === "best" ? "step" : undefined}
        >
          Check availability
        </Link>
        <Link
          href={"/scrims/marketplace?teamId=" + teamId}
          aria-current={path === "/scrims/marketplace" ? "step" : undefined}
        >
          Find an opponent
        </Link>
        <Link
          href={confirmed}
          aria-current={path === "/dashboard" && params.has("scrimId") ? "step" : undefined}
        >
          {booking ? "View confirmed scrim" : "Open schedule"}
        </Link>
      </nav>
    </aside>
  );
}
