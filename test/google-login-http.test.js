import assert from "node:assert/strict";
import test from "node:test";
import { startIndexServer, stopAllStarted } from "./helpers/server.js";

test("Firebase mode exposes the landing and login pages and protects dashboard entry", async (t) => {
  t.after(stopAllStarted);
  const origin = "https://momentum.example";
  const { port } = await startIndexServer({
    PATH: process.env.PATH,
    K_SERVICE: "momentum",
    PROJECT_ID: "prepagent-hack",
    USTAAD_AUTH_MODE: "FIREBASE_SESSION",
    USTAAD_PUBLIC_ORIGIN: origin,
  });
  const request = (path, options) => fetch(`http://127.0.0.1:${port}${path}`, { redirect: "manual", ...options });

  assert.equal((await request("/")).status, 200);
  const login = await request("/login");
  assert.equal(login.status, 200);
  assert.match(await login.text(), /Continue with Google/);

  for (const path of ["/app", "/app/", "/app/index.html", "/app/new-lot"]) {
    const dashboard = await request(path);
    assert.equal(dashboard.status, 302, path);
    assert.equal(dashboard.headers.get("location"), "/login");
    assert.equal(dashboard.headers.get("cache-control"), "no-store");
  }
  for (const path of ["/api/auth/me", "/api/lots", "/jobs/JOB-TEST-1/card.pdf"]) {
    assert.equal((await request(path)).status, 401, path);
  }
  assert.equal((await request("/api/auth/admin-login", { method: "POST", headers: { Origin: origin } })).status, 404);
  for (const path of ["/api/auth/session", "/api/auth/logout"]) {
    const denied = await request(path, { method: "POST", headers: { Origin: "https://other.example" } });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get("set-cookie"), null);
  }
  const logout = await request("/api/auth/logout", { method: "POST", headers: { Origin: origin } });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.getSetCookie()[0], /^__Host-momentum-session=;.*Max-Age=0.*HttpOnly.*Secure/i);
});
