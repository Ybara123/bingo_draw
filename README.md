# Lazy Bingo

A simple 75-ball bingo caller built with Next.js. Draws are saved automatically, and each number is called at most once per game. SQLite is the default database; Supabase PostgreSQL and MySQL are also supported.

## Sample online app

Link: https://lazybingo-beta.vercel.app/
      https://bingo-draw.onrender.com/

## Requirements

- Node.js 20.9 or later
- npm

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Database configuration

Set `DB_TYPE` to `sqlite`, `supabase`, or `mysql` in `.env.local` or your hosting provider's environment settings. SQLite is the default and stores data in `data/bingo.sqlite`; set `SQLITE_PATH` to use another file.

For Supabase or MySQL, also set `DATABASE_URL` to the database connection string. Supabase uses its PostgreSQL connection string (use the connection pooler when appropriate); MySQL uses a standard `mysql://USER:PASSWORD@HOST:3306/DATABASE` URL. Keep credentials out of source control and URL-encode special characters in passwords.

For Supabase URLs using `sslmode=require`, include `uselibpqcompat=true` as a query parameter (for example, `?sslmode=require&uselibpqcompat=true`). This keeps the connection encrypted but does not verify the server certificate. To verify the certificate too, use Supabase's downloaded root certificate with `sslmode=verify-full` and `sslrootcert` instead.

The app creates the required tables on first use. Each database stores its own data: switching `DB_TYPE` does not copy existing SQLite rooms, players, tickets, or game state.

## Play

- Select **Draw a number** to start a five-second rolling animation and call the next number.
- Use **Sound on/off** to control the browser-generated sound effects.
- Create a custom winning pattern by selecting spaces on the 5×5 player guide. The center is always free; the pattern is saved in this browser.
- Select **New Player** to set a 1–20 ticket limit and generate a QR code. Players can create random or manual tickets, view them on mobile, and see them update as winning-pattern spaces are called.
- Players must enter their name on the mobile page before they can create tickets. The name is saved with the player session.
- The landing page is the public demo room. Open **Create / open room** to create or sign in to a private room with a username and password.
- On the player page, choose a ticket size to fit more cards on screen, then tap a ticket to zoom in. Called numbers outside the winning pattern are highlighted light red.
- Use **Players** to view player names and ticket counts; select a player to inspect their cards, called numbers, winning pattern, and winning draw.
- The board shows called numbers and the order they were drawn.
- Select **New game** to clear the current game.

With SQLite, local game data is stored in `data/bingo.sqlite`, created automatically on first run. The test Vercel deployment uses `/tmp` by default, and Render's local filesystem is ephemeral unless a persistent disk is mounted. For durable, shared game data on these hosts, configure Supabase or MySQL instead.

## Super-admin dashboard

The private dashboard at `/super-admin` shows private rooms, their players, and ticket cards. It can permanently delete a room and its associated data after you type the room slug to confirm. Configure `SUPER_ADMIN_USERNAME` and a long, unique `SUPER_ADMIN_PASSWORD` in local `.env.local` or your hosting provider's environment secrets. Without both values, super-admin sign-in is disabled. The dashboard uses a 12-hour signed, HttpOnly session cookie and does not expose room passwords or player recovery tokens.

## Commands

```bash
npm run dev    # Start the development server
npm run build  # Create a production build
npm start      # Run the production server
npm test       # Run bingo logic tests
```

The draw API is available at `/api/draw`: `GET` reads the game, `POST` draws a number, and `DELETE` resets it.
