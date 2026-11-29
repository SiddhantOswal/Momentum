const FIREBASE_VERSION = '12.19.0';

class SignInError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

async function postJson(path, body) {
  let response;
  try {
    response = await fetch(path, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch { throw new SignInError('network'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) throw new SignInError(data?.error?.code || 'failed', data?.error?.message);
  return data;
}

let firebase;
async function loadFirebase() {
  if (firebase) return firebase;
  const response = await fetch('/api/auth/config', { cache: 'no-store' }).catch(() => undefined);
  const config = response?.ok ? await response.json().catch(() => undefined) : undefined;
  if (!config || config.enabled !== true || config.authorizationMode !== 'FIREBASE_SESSION' || !config.clientConfig) throw new SignInError('google-unavailable');
  const [{ initializeApp }, auth] = await Promise.all([
    import(/* @vite-ignore */ `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-app.js`),
    import(/* @vite-ignore */ `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-auth.js`),
  ]);
  const instance = auth.initializeAuth(initializeApp(config.clientConfig), {
    persistence: auth.inMemoryPersistence,
    popupRedirectResolver: auth.browserPopupRedirectResolver,
  });
  firebase = { auth, instance };
  return firebase;
}

export async function signInWithGoogle() {
  const { auth, instance } = await loadFirebase();
  const provider = new auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  let result;
  try { result = await auth.signInWithPopup(instance, provider); }
  catch (error) { throw new SignInError(error?.code || 'failed'); }
  try {
    await postJson('/api/auth/session', { idToken: await result.user.getIdToken() });
  } finally {
    // The HttpOnly server cookie owns the app session after token exchange.
    void auth.signOut(instance).catch(() => {});
  }
}

export function describe(error) {
  switch (error && error.code) {
    case 'google-unavailable':
    case 'AUTHENTICATION_NOT_CONFIGURED':
    case 'IDENTITY_PROVIDER_UNAVAILABLE': return 'Google sign-in is temporarily unavailable. Try again shortly.';
    case 'EMAIL_DOMAIN_NOT_SUPPORTED': return 'Choose a Google account with a gmail.com or google.com address.';
    case 'INVALID_AUTHENTICATION':
    case 'RECENT_SIGN_IN_REQUIRED': return 'Sign in again with your Google account.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request': return 'Google sign-in was closed before it finished. Try again when you’re ready.';
    case 'auth/popup-blocked': return 'Your browser blocked the Google window. Allow pop-ups for this site and try again.';
    case 'auth/unauthorized-domain': return 'This address isn’t allowed to sign in with Google yet.';
    case 'network':
    case 'auth/network-request-failed': return 'Can’t reach the sign-in service. Check your connection and try again.';
    default: return 'Sign-in didn’t go through. Try again in a moment.';
  }
}
