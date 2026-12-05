# Lazy Bingo

A simple 75-ball bingo caller built with Next.js and SQLite. Draws are saved automatically, and each number is called at most once per game.

## Sample online app

Link: https://bingorollingdraw.vercel.app/


## Requirements

- Node.js 20.9 or later
- npm

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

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

Locally, game data is stored in `data/bingo.sqlite`, created automatically on first run. On Vercel, the test deployment stores it in `/tmp` because the app filesystem is read-only. Vercel may discard temporary data or run multiple isolated instances, so games there are not durable or shared. Use a hosted database such as Turso for persistent games.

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
