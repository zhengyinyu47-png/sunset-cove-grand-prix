# Sunset Cove Grand Prix

[![make.fun](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/zhengyinyu47-png/sunset-cove-grand-prix/rank.svg)
![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/zhengyinyu47-png/sunset-cove-grand-prix/reward.svg)


An original pseudo-3D kart racer that runs offline in a desktop browser.
Race 7 rival karts over 3 laps of a seaside circuit at golden hour: grab
floating `?` crates for items (Comet Boost, Bubble Guard, Honey Slick),
drift through corners, hit boost pads, and cross the finish line first.

Every sprite is drawn procedurally on canvas and every sound is synthesized
with WebAudio — there are no external assets and no network requests.

## Play

Open `game/index.html` in a desktop browser, or serve it:

```sh
node serve.ts        # then open http://localhost:8080
```

## Controls

- **↑ / W** drive · **← → / A D** steer · **↓ / S** brake
- **Shift** drift (with steering) · **Space** use item
- **Mouse hold** drive + steer toward the pointer · double-click uses item
- **P** pause · **R** restart · **M** mute

## Layout

- `game/` — the playable game as static files (`index.html` + `src/main.js`)
- `main.ts` — Node 22 entry point that hands the game in (copies `game/` and
  `screenshots/` to the output directory and writes `dossier.json`)
- `vendor/makefun-game.ts` — make.fun kit library, copied unchanged
- `screenshots/` — real renders of the game (`?shot=start|play|item|finish`)

## License

MIT — see `LICENSE`.
