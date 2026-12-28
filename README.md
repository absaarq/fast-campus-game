# FAST Campus

A 3D game on a FAST-NUCES Islamabad campus that you play with friends in the browser, up to 12 in a room.

- **Boss Week:** clear four bosses together. Then The Final Exam wakes up.
- **Relative grading:** everyone against everyone. Kills raise your GPA, deaths lower it, and the first to reach 4.0
  graduates. Below 2.0 you are on probation and wear the hat.
- **Night hide and seek:** one of you searches with a torch.

Whoever enters a room first picks its game. In the first two, the power goes out every two minutes, and chai (speed),
samosas (health) and biryani (double damage) wait around campus.
Every 100 seconds there is a surprise quiz worth 0.1 GPA. The winner gets a degree ceremony, and the campus cats
follow whoever has the worst GPA.

| Key | Does |
| --- | --- |
| W A S D, mouse | Move, look |
| Shift, Space, C | Run, jump, slide |
| Click, right click | Fire, zoom |
| 1 to 7 | Blaster, Scattergun, Longshot, Baguette, Chappal, Rubber chicken, Samosa launcher |
| R, F, V, M | Reload, torch, first or third person, sound off |
| B, N, Z | Dance, cry, fall asleep |
| J, K, L | Answer the quiz |

A samosa or chicken at your own feet does not hurt you, but it does throw you: good for reaching balconies.

## Play it on your Mac

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:8787. Open a second window with the same room code to be your own second player.
Stop the server with Ctrl+C.

## Put it online (you do this part once)

You need a free Cloudflare account. No card, no domain.

1. Sign up at https://dash.cloudflare.com/sign-up and confirm your email.
2. Connect this Mac to your account. A browser page opens; press Allow.

   ```bash
   npx wrangler login
   ```

3. Publish. The first time, it may ask you to pick a `workers.dev` name. That becomes part of your link.

   ```bash
   npm run deploy
   ```

4. It prints a link like `https://fast-campus-game.YOURNAME.workers.dev`. Open it, enter a room, press
   "copy link" in the top left, and send that to your friends. Your Mac can be off.
5. After any change, run `npm run deploy` again. Same link, new version. People in a match reconnect.

Check that the live site works:

```bash
npm run smoke -- wss://fast-campus-game.YOURNAME.workers.dev
```

To take it down: `npx wrangler delete`.

**Free plan limits**, per day, resetting at 5 AM Pakistan time
([Cloudflare's page](https://developers.cloudflare.com/durable-objects/platform/pricing/)): 100,000 requests and
13,000 GB-s. By my arithmetic that is roughly 30 player-hours and 28 hours of rooms being open. Beyond that,
rooms stop working until the reset; you are not billed on the free plan.

## Change things

| I want to | Edit |
| --- | --- |
| Change the map | `src/map/campus.json`. Metres, x to the right, z down the map |
| Move a chai, samosa or biryani | `snacks` in `src/map/campus.json` |
| Swap a boss picture | Replace a PNG in `public/assets/bosses/` (transparent background, portrait, about 512 x 640) and set `face` in `bosses.json` |
| Rename a boss, change its catchphrases (`lines`), HP, speed, damage, patrol | `src/map/bosses.json` |
| Add a boss | Copy a block in `bosses.json`, give it a new `id` and `image`. The one with `final` comes last |
| Change the quiz questions | `src/shared/quiz.ts`: the first answer is the right one |
| Change weapons, their feed lines, speed, GPA, power cuts | `src/shared/rules.ts` |
| Add a hat, face or back item | A name in `src/shared/looks.ts`, a shape in the same place in `src/client/wear.ts` |

Run `npm test` after editing the map or bosses. It catches a spawn or patrol point that ended up inside a wall, and
a room that nobody can walk into.

You can walk into every floor of blocks A to D and up to every roof. The lifts are only for show.

**If it feels slow**, the game first draws fewer pixels, then lowers the Graphics setting by itself. Low is fastest.

The four boss faces are photos of friends who said yes. The link is public to anyone who has it, so if someone changes
their mind, point their `image` in `bosses.json` at a cartoon (`segfault`, `attendance`, `proctor` or `reaper.png`)
and delete their picture. Ask before adding anyone else.

## How it works

**The server is the referee.** Each room code gets its own Durable Object: a tiny program on Cloudflare with its own
memory. Twenty times a second it moves the bosses and shots, checks hits, and tells every browser what happened.
Browsers only say "I moved here" and "I fired there". A teleport or a shot through a wall is refused.

**Your browser hides the delay.** You move instantly. Everyone else is drawn 0.12 seconds in the past, gliding
between the last two updates, so they look smooth.

**The picture is built in steps** (`campus.ts`, `textures.ts`, `effects.ts`):

1. *Procedural instancing.* Windows, ledges, trees, cars and grass are placed by code, and each kind is drawn
   in one go, thousands of copies at a time.
2. *PBR textures.* Each surface has a colour, a bump map and a roughness map, so light reacts to it properly.
   Most are painted by code when the game loads.
3. *Planar textures.* Textures are projected straight onto each face in metres, so bricks are the same size everywhere.
4. *Volumetric light.* For every pixel, the game steps through the air and asks the shadow map if that spot is sunlit.
   Lit air glows, and that makes the sun shafts.
5. *Ambient occlusion.* Corners and the ground under furniture get a little darker, so things look like they touch.
6. *Bloom.* Anything much brighter than white (lamps, windows, shots, the sun) bleeds light around it.
7. *Planar reflections.* Near a fountain or in a ground-floor lobby, the campus is drawn a second time, upside down,
   and laid on the water or the tiles (`mirrors.ts`). Not on Low.
8. *Color grading.* Cool shadows, warm highlights, more contrast, darker corners.

## Where the map comes from

Building outlines, lawns, courts, roads and gates are from OpenStreetMap, © OpenStreetMap contributors,
[ODbL](https://www.openstreetmap.org/copyright). Keep the credit in the corner of the game. How the blocks connect, the
stairs, balconies, domes and colours follow public videos of the campus; no photo or video is included. Guesses: the
exact rooms inside each block (D most of all) and which room is on which floor.

Characters, trees and textures that were downloaded are listed with their licences in `public/assets/CREDITS.md`.
