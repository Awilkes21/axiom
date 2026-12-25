# Axiom portfolio demo

Run these commands from the repository root with Docker Compose v2, Bash, and OpenSSL available.

```sh
bash ops/portfolio-demo.sh up
node --test backend/integration/portfolio-demo.mjs
```

Open [the local demo](http://localhost:18081/) and choose **Try demo**. The walkthrough opens Daybreak’s schedule, recommended practice times, the scrim marketplace, and a confirmed booking.

## Publish

On a Docker host, start the demo with its own HTTPS origin. Set the origin and the loopback port on the first run. The runner persists them and generates the credentials in the ignored `.cache/portfolio-demo.env` file.

```sh
PORTFOLIO_ORIGIN=https://demo.example.com PORTFOLIO_PORT=18081 bash ops/portfolio-demo.sh up
```

Point the demo domain at the host and route its HTTPS traffic to `127.0.0.1:18081` with the host’s reverse proxy. The upstream Nginx handles the app, API, and socket paths. Run the same anonymous checks through the public hostname before adding the link to your portfolio.

```sh
PORTFOLIO_URL=https://demo.example.com node --test backend/integration/portfolio-demo.mjs
```

## Refresh and stop

Schedule `bash ops/portfolio-demo.sh refresh` daily from this checkout. Refresh extends the sample schedule through the next 28 days. Activity and reliability examples come from the initial seed, so older records eventually leave the date ranges used for insights and ratings.

`bash ops/portfolio-demo.sh stop` stops the demo and keeps its data. To change the public origin or loopback port, edit only the corresponding settings in the generated env file, then rerun `up`.

The standalone Compose project owns a dedicated PostgreSQL volume. Its API uses a read-only database role and pins anonymous requests to one synthetic manager. The setup container owns migrations and fixtures. Account sign-in, writes, and Discord jobs are disabled for the demo. Keep the database volume and env file dedicated to this deployment.
