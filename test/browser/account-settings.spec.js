import { expect, test } from '@playwright/test';

for (const width of [1440, 390]) {
  test(`settings and logout work at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.route('**/api/auth/me', route => route.fulfill({
      json: { ok: true, user: { email: 'operator@gmail.com', role: 'operator' } },
    }));
    let logoutAttempts = 0;
    await page.route('**/api/auth/logout', route => {
      expect(route.request().method()).toBe('POST');
      logoutAttempts += 1;
      return route.fulfill({ status: logoutAttempts === 1 ? 503 : 200, json: { ok: logoutAttempts > 1 } });
    });

    await page.goto('/app/');
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    if (width < 400) await menu.click();
    const settings = page.getByRole('link', { name: 'Settings', exact: true });
    await settings.click();
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
    await expect(page.getByText('operator@gmail.com')).toBeVisible();
    await expect(page.getByText('Role management is coming soon.')).toBeVisible();
    if (width < 400) {
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
      await menu.click();
    }
    await expect(settings).toHaveAttribute('aria-current', 'page');

    await page.evaluate(() => sessionStorage.setItem('momentum-new-lot', '{}'));
    const logout = page.getByRole('button', { name: 'Log out', exact: true });
    await logout.click();
    await expect(page.getByRole('alert')).toHaveText('Couldn’t log out. Try again.');
    expect(await page.evaluate(() => sessionStorage.getItem('momentum-new-lot'))).toBe('{}');
    await logout.click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('momentum-new-lot'))).toBeNull();
  });
}

test('Google login stays on the form after a failed exchange and clears the old draft on success', async ({ page }) => {
  await page.route('**/api/auth/config', route => route.fulfill({
    json: { enabled: true, authorizationMode: 'FIREBASE_SESSION', clientConfig: { projectId: 'momentum-test' } },
  }));
  await page.route('https://www.gstatic.com/firebasejs/*/firebase-app.js', route => route.fulfill({
    contentType: 'text/javascript',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: 'export const initializeApp = config => config;',
  }));
  await page.route('https://www.gstatic.com/firebasejs/*/firebase-auth.js', route => route.fulfill({
    contentType: 'text/javascript',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: `
      export const initializeAuth = () => ({});
      export class GoogleAuthProvider { setCustomParameters() {} }
      export const signInWithPopup = async () => ({ user: { getIdToken: async () => 'firebase.test.token' } });
      export const signOut = () => new Promise(() => {});
    `,
  }));
  let attempts = 0;
  await page.route('**/api/auth/session', route => {
    expect(route.request().postDataJSON()).toEqual({ idToken: 'firebase.test.token' });
    attempts += 1;
    return route.fulfill(attempts === 1
      ? { status: 503, json: { ok: false, error: { code: 'IDENTITY_PROVIDER_UNAVAILABLE' } } }
      : { json: { ok: true } });
  });

  await page.goto('/login');
  await page.evaluate(() => sessionStorage.setItem('momentum-new-lot', '{}'));
  const google = page.getByRole('button', { name: 'Continue with Google' });
  await google.click();
  await expect(page.locator('#msg')).toContainText('temporarily unavailable');
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => sessionStorage.getItem('momentum-new-lot'))).toBe('{}');
  await google.click();
  await expect(page).toHaveURL(/\/app\/(?:#\/home)?$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeAttached();
  expect(await page.evaluate(() => sessionStorage.getItem('momentum-new-lot'))).toBeNull();
});
