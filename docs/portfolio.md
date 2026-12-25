# Axiom portfolio case study

## Copy for the portfolio page

### Axiom

**Scheduling software for competitive esports teams**

A team captain needs a full lineup, a compatible opponent, and a time both sides can commit to. Axiom brings those decisions into one workflow. Captains compare roster availability, browse open scrims, and review confirmed bookings on their team’s schedule.

**Explore the read-only demo with sample teams.** Open the Daybreak schedule, check which players can cover a full practice block, compare opponents, then inspect a confirmed scrim.

[Live demo](https://demo.example.com/) · [Source code](https://github.com/Awilkes21/axiom) · [80-second walkthrough](https://portfolio.example.com/axiom/walkthrough.mp4)

#### The engineering challenge

Two captains can accept overlapping requests while the same team’s schedule still looks free in both browsers. PostgreSQL takes transaction-scoped locks on the participating teams and checks for overlap before confirming either request. The integration test waits until both requests reach the lock, then verifies that one succeeds, the other returns HTTP 409, and only one booking is confirmed. [Booking race test](../backend/integration/booking-race.mjs)

#### How it fits together

Next.js, React, and TypeScript render the schedule and discovery screens. Express handles booking and team permissions. PostgreSQL stores schedules and enforces booking rules, and Socket.IO delivers team-scoped updates in the application. The portfolio deployment serves the real schedule and discovery screens from a separate database populated with synthetic teams. [Demo configuration](../docker-compose.portfolio.yml)

Use a screenshot of the populated week view and its availability matrix. Caption it **“Daybreak’s schedule and roster availability with sample data.”** Replace the example demo and video URLs with your published URLs before posting.

## Silent walkthrough storyboard

Record the read-only demo at desktop width. Crop out browser chrome and keep captions on screen long enough to read. Use a preconfirmed sample booking for the schedule scene.

| Time | On screen | Caption |
| --- | --- | --- |
| 0–10s | Start on the Axiom homepage and select **Try demo**. Land on Daybreak’s schedule. | “Plan your next esports scrim. This demo uses sample teams and is read-only.” |
| 10–28s | Select **Check availability**. Choose a recommended practice block and pause on lineup coverage. | “Does the same lineup cover the entire block? See who can play and where a substitute is needed.” |
| 28–46s | Select **Find an opponent**. Open a recommendation and show its time, format, and availability. | “Compare openings by time, game format, and lineup fit.” |
| 46–64s | Select **View confirmed scrim**. Pause on the opponent, scheduled time, and booking status. | “Both teams can plan around a confirmed time. The calendar shows it in your local time zone.” |
| 64–80s | Show the concurrency test and finish on the project title with the demo and source links. | “Two overlapping confirmations can reach the database at once. The integration test verifies that only one booking succeeds.” |
