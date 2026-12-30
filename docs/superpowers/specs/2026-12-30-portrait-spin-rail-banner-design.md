# Portrait spin, scroll menu, banner, name font, target roles

Approved by Ahmed on 30 December 2026, from two screen recordings.

## Why

The page should feel more alive, aim at data roles instead of quant roles, and
show what he is building now.

## What

1. **Roles.** Status line: "Open to Data Scientist, Data Analyst and Data
   Engineer roles." The link-preview card is redrawn to match. The CV and the
   About text already claim data engineering, so the claim holds.
2. **Portrait.** A two-sided coin: the photograph in front, his logo drawing
   mirrored into a full face behind. It turns once on load and back, then can be
   dragged, clicked, or flipped by keyboard. "Drag to spin" curves under it.
3. **Scroll menu.** A slim list at the right edge. Ticks and the current name
   while scrolling, every name for 2.5 s after it stops, then nothing. The
   hamburger stays: it is the only menu at the top of the page.
4. **Banner.** Hangs from the nav bar with a curved lower edge and names one
   current project. Its content is `nowBuilding` in `data/profile.json`.
   Closing it lasts until the page is reloaded.
5. **Name font.** A display face for the Latin name only, chosen against the
   lettering in `assets/brand/logo-wordmark.png`. The Arabic name is unchanged.

## Approaches

- **Spin:** CSS 3D and a small module. A 3D library or a video would break the
  no-dependency rule and the size budget.
- **Banner:** reserved space under the bar. A floating pop-up would cover the
  photograph on a phone.
- **Scroll menu:** an addition, not a replacement for the hamburger, because a
  menu that only exists while scrolling cannot be found from the top.

## Constraints

- Reduced motion: no intro turn, no bounce, instant flip.
- Vertical swipes on the portrait still scroll; the wheel is never captured.
- Print: photograph only, no banner, no menu.
- The admin preview re-runs `renderAll` in a live page, so listeners sit on
  parents that survive a re-render.
- The transfer and parse budgets move to 50 KB and 136 KB to pay for this.
