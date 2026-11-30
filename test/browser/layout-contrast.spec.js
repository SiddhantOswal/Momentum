import { expect, test } from '@playwright/test';

// The pages as the local server shows them, without lot data, at projector, tablet and phone sizes.
const routes = ['home', 'new-lot/order', 'new-lot/conditions', 'new-lot/settings', 'new-lot/approve', 'explorer', 'prep-flow', 'insights', 'photo', 'planning', 'settings', 'operator'];
const sizes = [[1280, 720], [834, 1112], [375, 812]];
test('no page scrolls sideways and solid-background text meets WCAG contrast in both themes', async ({ page }) => {
  test.setTimeout(300000);
  const rows = [];
  for (const theme of ['dark', 'light']) for (const [width, height] of sizes) for (const route of routes) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto('/app/#/' + route);
    await page.waitForTimeout(900);
    const found = await page.evaluate(() => {
      const rgba = (c) => { const m = c.match(/[\d.]+/g); if (!c.startsWith('rgb') || !m) return null; return [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]]; };
      const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
      const low = new Map();
      for (const el of document.querySelectorAll('body *')) {
        const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim();
        if (!text || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.closest('[disabled],.sr-only,[inert]')) continue;
        const style = getComputedStyle(el); const fg = rgba(style.color); if (!fg || fg[3] < 1) continue;
        let node = el, bg = null, skip = false;
        while (node) { const s = getComputedStyle(node); if (s.backgroundImage !== 'none') { skip = true; break; } const c = rgba(s.backgroundColor); if (c && c[3] > 0) { if (c[3] < 1) skip = true; else bg = c; break; } node = node.parentElement; }
        if (skip || !bg) continue;
        const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); const ratio = (a + .05) / (b + .05);
        const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.66 && +style.fontWeight >= 700);
        if (ratio < (large ? 3 : 4.5)) low.set(`${style.color} on rgb(${bg.slice(0, 3)}) ${ratio.toFixed(2)}`, text.slice(0, 30));
      }
      return { over: document.documentElement.scrollWidth - window.innerWidth, low: [...low] };
    });
    if (found.over > 0 || found.low.length) rows.push({ theme, width, route, ...found });
  }
  expect(rows).toEqual([]);
});

test('the phone menu names every link once it is open', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/app/#/home');
  await page.getByRole('button', { name: 'Menu' }).click();
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const name of ['Home', 'New lot', 'Plant Explorer', 'Preparation Flow', 'Insights', 'Photo Diagnosis', 'Planning']) {
    await expect(nav.getByRole('link', { name, exact: false })).toBeVisible();
  }
});
