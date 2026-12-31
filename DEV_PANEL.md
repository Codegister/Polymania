# Hidden dev mode and dev overlay (stage 6)

A passphrase-protected dev mode for tweaking weather, lightning, sky/day, look
and track jumps without waiting for them to occur. It is off by default and
adds no button, label or icon to normal play. It only drives the code that
already exists (`PolyTrackLightLook`, `PolyTrackRealism`); physics, timers,
scores, ghosts and multiplayer state are not touched.

## Turn dev mode on (in the garage)

- Touch or mouse: tap the **"Day N"** number 7 times quickly (all 7 within
  about 2.5 s).
- Desktop: press **Shift+D, Shift+E, Shift+V** quickly while the garage is up.

A centred passphrase panel opens (title, a cross at the top right that closes it, the input with a small yellow note under it, and OK). Type the passphrase and press Enter or OK.
A wrong passphrase shows "no", closes the panel and waits 1 s before the next
try (growing after five failures); it stores nothing. The **right** passphrase
only turns dev mode on quietly: the game stays exactly normal, with no panel
and no overlay.

The unlock is kept per device in `localStorage` under `polymania_dev`
(`"1"`); that flag is the only saved state. While dev mode is on, the garage
7 taps and Shift+D E V do nothing visible.

## Open the overlay (on a track)

With dev mode on, **triple tap** the 3D game view while driving: three taps
within about 0.6 s, each within 60 px of the first. It works with touch on the
iPad and with mouse clicks on desktop. It is ignored when the overlay is
already open, when a race is paused, when the passphrase panel is open, and
for taps that are not on the 3D view (garage buttons, menu controls, HUD
buttons).

- The **cross** at the top right (or **Esc**) closes the overlay and leaves
  dev mode on. Triple tap again to reopen it.
- **Disable dev mode** (at the bottom of the overlay, in its own "Dev mode"
section) clears `polymania_dev`, closes and removes the overlay, and leaves
the game normal. The only way back in is the garage 7 taps plus
  the passphrase.

The overlay never pauses the game, and it changes no save unless a dev control
is used (only "Jump to Day N" writes the Day save).

Files: `devgate.js` (salt, hash, iteration count and the gate),
`devpanel.js` (gestures, passphrase panel, overlay and its style).

## Set the passphrase

```
node scripts/set-devpass.js <passphrase>
```

This writes a new random salt and a PBKDF2-SHA256 hash (210000 rounds) into
`devgate.js`; the passphrase itself is never stored. It is a one-file commit.
The shipped placeholder salt and hash are random and belong to no passphrase,
so the gate stays locked until the real passphrase is set.

Honest note: the code is public. This hides dev mode from normal play; it is
not true security.

## Style

The passphrase panel and the overlay use the game's own PolyTrack menu style:
the ForcedSquare italic font, white text, white bold headings, the game's
panel blues (`#28346a` header, `#212b58` body, `#192042` track), a dark
red-brown outer edge and a lighter blue inner edge, a near-black input field
(`#0a0e20`) with a thin blue border (`#3f53a8`), blue buttons (`#112052`)
with a lighter blue top edge (`#5a78d0`), small yellow note text (`#ffff96`)
and red error text (`#ff9696`). No normal game UI (menus, HUD, timer, counters,
garage) is restyled.

## What the overlay can do (while dev mode is on and the overlay is open)

- **Weather**: force auto / clear / rain / storm / snow / blizzard / dust / off,
  seconds into the state, and sliders for wet, puddle, snow, ice, dust, rain
  particles and snow particles (live numbers from `stats()`).
- **Lightning**: "Strike now" (same flash and decay as a scheduled strike).
  The panel hides at once for about 1.5 s so the track flash is clear, then
  returns with the same scroll position and values. A manual strike flashes
  in every weather state at Medium and up and ignores ladder step 8; Realism
  Low and Off have no sun cycle, so they cannot flash. The row also shows
  flash, shown flash, afterglow and decay times.
- **Sky and day**: dawn / noon / afternoon / dusk / night, +/-30 s, +/-2 min,
  Auto clock, all on the existing held-clock preview (the Day save is not
  written). "Jump to Day N" writes the Day save (`polyrace_dayclock`), the same
  number normal play saves.
- **Look**: Realism level (off/low/medium/high/ultra through the existing
  Realism setting), theme preview (auto/summer/winter/desert), fallback ladder
  override (auto or step 1-10 with the existing step names), and a live
  `PolyTrackLightLook.stats()` readout (ladder step, lit lamps, in-shader
  lights, draw calls, weather values).
- **Track**: jump to a track through the game's own track select, or open the
  editor. The overlay closes during a jump; triple tap the screen again to
  bring it back.

All settings reset on page reload (the day save changes only with the explicit
"Jump to Day N" button). `?weather=` and the other URL flags keep working.

To change the passphrase later, run `node scripts/set-devpass.js <passphrase>`
again and push the new `devgate.js` (bump the script tag version in
`index.html`).
