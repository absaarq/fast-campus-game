# FAST Campus: Boss Week

3D co-op browser game on a low-poly FAST-NUCES Islamabad campus. Vite + TypeScript + Three.js in the browser,
one Cloudflare Durable Object (`GameRoom`) per room code on the server.

## Commands
- `npm run dev`: build and run everything at http://localhost:8787 (same as `npx wrangler dev`)
- `npm run dev:client`: instant-reload page on :5173, needs `npm run dev` running too
- `npm test`: match rules, no network. `npm run smoke`: plays a real room, needs `npm run dev` running
- `npm run typecheck`, then `npm run deploy` (typecheck + tests + `wrangler deploy`)
- After editing `wrangler.jsonc` bindings: `npm run types`

## Where things live
- `src/map/campus.json`, `src/map/bosses.json`: the data people edit. Metres, x right, z down the map
- `src/shared/`: runs in BOTH browser and server. `rules.ts` numbers, `layout.ts` JSON to shapes, `collision.ts`,
  `movement.ts` running, jumping and sliding, `sim.ts` the whole match (modes: boss, brawl, hide), `quiz.ts` questions, `looks.ts` what players wear (sent as positions, so only append), `protocol.ts` messages and their validation
- `worker/`: `index.ts` routes `/ws/<CODE>`, `GameRoom.ts` sockets, 20 Hz tick, saving, sleeping
- `src/client/`: `campus.ts` scenery, `interiors.ts` rooms and furniture, `boxes.ts` instancing, `textures.ts` painted PBR textures, `effects.ts` post-processing,
  `actors.ts` players/shots, `bosses.ts`, `people.ts` animated bodies, `cloth.ts` what they are made of, `wear.ts` hats and bags, `guns.ts`, `snacks.ts`, `cats.ts`, `mirrors.ts`, `glass.ts` windows, `sound.ts`, `torches.ts`, `net.ts` smoothing, `input.ts`, `ui.ts`, `main.ts` ties it together
- `public/assets/bosses/*.png`: boss photos; `face` in `bosses.json` says which part goes on the head
- `NOTES.md`: what is done, what is next, what is still a guess

## Rules to keep
- The server decides HP, hits, deaths and wins. The browser proposes positions and shots; `sim.ts` checks them.
- `src/shared` must not import Three.js, DOM or Cloudflare APIs. Tests import it directly in Node, so keep
  `.ts` import endings and `with { type: "json" }`.
- Anything solid goes through `buildLayout()`, so picture and collision cannot drift apart.
- `y` is the height of the feet. Every storey is 4 m, solids run from `base` to `height`, and stairs are thin steps of 0.25 m.
- After changing `movement.ts` or `canBeAt()` in `sim.ts`, run the tests: they check that honest moves are never sent back.
- The inside of each floor is its own group, drawn only when you are near it. Keep new furniture keyed by floor.
- The boss with `final` in `bosses.json` starts at 0 HP and wakes when the others are dead. It has no photo on purpose.
- Boss pictures are photos of Ahsan's friends, used with their consent: never edit the faces or bodies, and keep
  the jokes in names and `lines`, not about looks.
- Frame budget is 16 ms on an M1 at Retina size. Time it with `effects.render()` then `gl.readPixels`; counting
  animation frames hides GPU cost. Avoid MSAA on half-float targets, it was the main cause of lag.
- `fling` lets a player exceed the speed check for 1.6 s; thrown weapons are flown twice, in `stepShot()` and `Projectiles.fly()`: change both.
- The tick must stop when a room is empty or idle (`sleep()`), or it burns the free plan's daily allowance.
- Player names reach the page only through `textContent`.
- Keep the visible "© OpenStreetMap contributors" credit: the map data licence (ODbL) requires it.
- Changing the canvas size wipes it: set `resized` in `main.ts`, never call `resize()` after drawing, or the screen flashes black.
- Scene colours above about 2.4 bloom. Raise a colour above that on purpose, not by accident.
- Some networks cut most of Chrome's encrypted (ECH) handshakes to workers.dev. `net.ts` retries fast, `again.ts` retries downloads, the script in `index.html` reloads a page that lost its code: load new files through `again()`.
