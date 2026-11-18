# Aside recipes

`aside repl --file <script>` runs Playwright-style JavaScript against Aside tabs. There is no
`import` or `require`; `fs`, `path`, `Buffer`, `sleep`, `openTab`, `closeTab`, `snapshot` and
`page` are globals. `const` and `let` persist across calls, so use fresh names per script.
Each call has 120 s; keep to one page per call.

## Serve

```bash
cd <checkout> && python3 -m http.server 8731 --bind 127.0.0.1 >/dev/null 2>&1 &
echo $! > .audit/ux/server.pid
# ... when done:
kill "$(cat .audit/ux/server.pid)"
```

Pick a free port per run; `file://` URLs do not load in Aside.

## Screenshot a matrix

```js
// .audit/ux/shot-line.js
const out = '<checkout>/.audit/ux/shots';
const tab = await openTab('http://127.0.0.1:8731/.audit/ux/harness/index.html#line-empty');
for (const theme of ['light', 'dark']) {
  for (const [w, h] of [[1280, 800], [375, 812]]) {
    await tab.setViewportSize({ width: w, height: h });
    await tab.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await sleep(150);
    fs.writeFileSync(`${out}/h-${theme}-${w}-line-empty.png`, await tab.screenshot({ fullPage: true }));
  }
}
await closeTab(tab);
```

## Keyboard and live region

```js
const k = await openTab('http://127.0.0.1:8731/.audit/ux/harness/index.html#bars');
await k.keyboard.press('Tab');
for (const key of ['ArrowRight', 'ArrowDown', 'End', 'Home', 'Escape']) {
  await k.keyboard.press(key);
  const live = await k.evaluate(() => document.querySelector('[aria-live]')?.textContent ?? '');
  const focus = await k.evaluate(() => document.activeElement?.outerHTML.slice(0, 120));
  console.log(key, JSON.stringify(live), focus);
}
await closeTab(k);
```

## Accessibility tree

```js
const a = await openTab('http://127.0.0.1:8731/.audit/ux/harness/index.html#line');
console.log((await snapshot(a)).tree);
await closeTab(a);
```

## Computed colours and reduced motion

```js
const c = await openTab('http://127.0.0.1:8731/.audit/ux/harness/index.html#line');
const colours = await c.evaluate(() => [...document.querySelectorAll('svg path, svg text, svg rect')]
  .slice(0, 200).map((el) => { const s = getComputedStyle(el); return [el.tagName, s.stroke, s.fill, s.color]; }));
console.log(JSON.stringify(colours));
const anim = await c.evaluate(() => document.getAnimations().length);
console.log('animations', anim);
await closeTab(c);
```

Feed the colours to `contrast.py` with the surface colour behind them. For reduced motion, add a
case to the harness that sets `matchMedia` overrides or toggles the class the code reads, and
check `document.getAnimations()` is empty.

## Touch

Set a 375 px viewport and dispatch pointer events with `pointerType: 'touch'` through
`tab.evaluate`, or use `tab.touchscreen.tap(x, y)` where available. Log what is shown after the
first tap and what is selected.
