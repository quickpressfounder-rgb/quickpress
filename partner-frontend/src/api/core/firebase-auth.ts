/**
 * Firebase Authentication adapter.
 *
 * Owns everything that talks to Firebase directly: app initialisation, the
 * invisible reCAPTCHA verifier required by phone OTP, Google Sign In and the
 * (prepared but disabled) Apple provider. It returns Firebase ID tokens; the
 * QuickPress FastAPI backend exchanges those for our own JWT pair.
 *
 * The Firebase SDK is imported lazily so apps that run in mock mode never
 * download or evaluate it.
 */

import type {
  Auth,
  ConfirmationResult,
  RecaptchaVerifier,
  UserCredential,
} from "firebase/auth";

import { ApiError } from "./errors";
import { firebaseConfig, isAppleSignInEnabled, isFirebaseConfigured } from "./firebase-config";

let authPromise: Promise<Auth> | null = null;
let warmAuthInstance: Auth | null = null;
let warmAuthModule: typeof import("firebase/auth") | null = null;
let recaptcha: RecaptchaVerifier | null = null;
let pendingConfirmation: ConfirmationResult | null = null;

const RECAPTCHA_CONTAINER_ID = "quickpress-recaptcha";
const GOOGLE_REDIRECT_PENDING_KEY = "qp_google_redirect_pending";

function hasNativeGoogleBridge(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const bridge = (window as any).QuickPressGoogleAuth;
    return Boolean(bridge && typeof bridge.signIn === "function" && (!bridge.isAvailable || bridge.isAvailable()));
  } catch {
    return false;
  }
}

/** Eagerly warms Firebase App/Auth modules on login screen mount for zero-lag popup activation. */
export function warmUpGoogleAuth(): void {
  if (typeof window === "undefined" || hasNativeGoogleBridge() || !isFirebaseConfigured()) return;
  void firebaseAuth().catch(() => undefined);
}

function requireBrowser(): void {
  if (typeof window === "undefined") {
    throw new ApiError("network", "Firebase Authentication is only available in the browser");
  }
}

/** Initialise (once) and return the Firebase Auth instance. */
export async function firebaseAuth(): Promise<Auth> {
  requireBrowser();
  if (!isFirebaseConfigured()) {
    throw new ApiError("unconfigured", "Firebase is not configured for this environment");
  }
  if (!authPromise) {
    authPromise = (async () => {
      const [{ initializeApp, getApps, getApp }, authMod] =
        await Promise.all([import("firebase/app"), import("firebase/auth")]);
      warmAuthModule = authMod;
      const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig());
      const auth = authMod.getAuth(app);
      warmAuthInstance = auth;
      try {
        await authMod.setPersistence(auth, authMod.browserLocalPersistence);
      } catch {
        /* persistence is best-effort (private mode / SSR shells) */
      }
      return auth;
    })();
  }
  return authPromise;
}

async function ensureRecaptcha(auth: Auth): Promise<RecaptchaVerifier> {
  if (recaptcha) return recaptcha;
  const { RecaptchaVerifier } = await import("firebase/auth");

  const existing = document.getElementById(RECAPTCHA_CONTAINER_ID);
  if (existing) {
    try {
      existing.remove();
    } catch {
      /* ignore */
    }
  }

  const host = document.createElement("div");
  host.id = RECAPTCHA_CONTAINER_ID;
  document.body.appendChild(host);

  recaptcha = new RecaptchaVerifier(auth, host, {
    size: "invisible",
    "expired-callback": () => {
      resetRecaptcha();
    },
  });
  await recaptcha.render();
  return recaptcha;
}

/** Reset the verifier after a failed attempt so the next send works cleanly. */
export function resetRecaptcha(): void {
  try {
    recaptcha?.clear();
  } catch {
    /* ignore */
  }
  recaptcha = null;
  const host = document.getElementById(RECAPTCHA_CONTAINER_ID);
  if (host) {
    try {
      host.remove();
    } catch {
      host.innerHTML = "";
    }
  }
}

export function hasPendingOtp(): boolean {
  return pendingConfirmation !== null;
}

export function clearPendingOtp(): void {
  pendingConfirmation = null;
  resetRecaptcha();
}

function mapFirebaseError(error: unknown): ApiError {
  const code = (error as { code?: string } | null)?.code ?? "";
  switch (code) {
    case "auth/invalid-verification-code":
      return new ApiError("validation", "That OTP is incorrect. Please check and try again.");
    case "auth/code-expired":
    case "auth/session-expired":
      return new ApiError("validation", "That OTP expired. Request a new code.");
    case "auth/invalid-phone-number":
      return new ApiError("validation", "Enter a valid phone number.");
    case "auth/too-many-requests":
      return new ApiError("conflict", "Too many attempts. Please try again in a few minutes.");
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return new ApiError("validation", "Sign in was cancelled.");
    case "auth/popup-blocked":
      return new ApiError("validation", "Browser popup blocked. Redirecting to Google Sign-In...");
    case "auth/unauthorized-domain":
      return new ApiError("http", "This domain is not authorized in Firebase Console (Authentication → Authorized Domains).");
    case "auth/operation-not-allowed":
      return new ApiError("unconfigured", "Google Sign-In is disabled in Firebase Console (Authentication → Sign-in method).");
    case "auth/account-exists-with-different-credential":
      return new ApiError("conflict", "This email is already linked to another sign-in method.");
    case "auth/network-request-failed":
      return new ApiError("network", "We couldn't reach Firebase. Check your connection.");
    default:
      return new ApiError("http", (error as Error)?.message || "Authentication failed");
  }
}

/** Step 1 of phone login — sends the SMS OTP through Firebase. */
export async function sendFirebaseOtp(phoneE164: string): Promise<void> {
  const digits = phoneE164.replace(/\D/g, "");
  const normalized = phoneE164.startsWith("+")
    ? phoneE164
    : `+91${digits.slice(-10)}`;
  const auth = await firebaseAuth();
  try {
    const { signInWithPhoneNumber } = await import("firebase/auth");
    const verifier = await ensureRecaptcha(auth);
    pendingConfirmation = await signInWithPhoneNumber(auth, normalized, verifier);
  } catch (error) {
    resetRecaptcha();
    throw mapFirebaseError(error);
  }
}

/** Step 2 of phone login — confirms the OTP and returns the Firebase ID token. */
export async function confirmFirebaseOtp(code: string): Promise<string> {
  if (!pendingConfirmation) {
    throw new ApiError("validation", "That OTP expired. Request a new code.");
  }
  try {
    const credential = await pendingConfirmation.confirm(code);
    pendingConfirmation = null;
    resetRecaptcha();
    return await credential.user.getIdToken();
  } catch (error) {
    throw mapFirebaseError(error);
  }
}

async function signInWithNativeAndroidGoogle(): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const bridge = (window as any).QuickPressGoogleAuth;
    let settled = false;
    const cleanup = (timer: number, handler: EventListener) => {
      window.clearTimeout(timer);
      window.removeEventListener("qp:google-auth-result", handler);
    };
    const handler: EventListener = (evt: Event) => {
      if (settled) return;
      settled = true;
      cleanup(timer, handler);
      const detail = (evt as CustomEvent<{ idToken?: string; error?: string; cancelled?: boolean; code?: number }>).detail || {};
      if (detail.idToken) {
        resolve(detail.idToken);
      } else if (detail.cancelled) {
        reject(new ApiError("validation", "Sign in was cancelled."));
      } else {
        reject(new ApiError("http", detail.error || "Google Sign-In failed on device."));
      }
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener("qp:google-auth-result", handler);
      reject(new ApiError("timeout", "Google Sign-In timed out. Please try again."));
    }, 90000);

    window.addEventListener("qp:google-auth-result", handler);
    try {
      bridge.signIn();
    } catch (err) {
      if (!settled) {
        settled = true;
        cleanup(timer, handler);
        reject(new ApiError("http", (err as Error)?.message || "Unable to launch Google Sign-In."));
      }
    }
  });
}

async function signInWithProvider(
  kind: "google" | "apple",
  redirectPendingKey: string = GOOGLE_REDIRECT_PENDING_KEY
): Promise<UserCredential> {
  const auth = warmAuthInstance ?? (await firebaseAuth());
  const { GoogleAuthProvider, OAuthProvider, signInWithPopup, signInWithRedirect } =
    warmAuthModule ?? (await import("firebase/auth"));
  const provider =
    kind === "google"
      ? (() => {
        const google = new GoogleAuthProvider();
        google.setCustomParameters({ prompt: "select_account" });
        return google;
      })()
      : (() => {
        const apple = new OAuthProvider("apple.com");
        apple.addScope("email");
        apple.addScope("name");
        return apple;
      })();

  try {
    return await signInWithPopup(auth, provider);
  } catch (err: any) {
    const code = String(err?.code || "");
    if (
      kind === "google" &&
      (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment")
    ) {
      try {
        window.sessionStorage.setItem(redirectPendingKey, "1");
      } catch { }
      await signInWithRedirect(auth, provider);
      throw new ApiError("validation", "Redirecting to Google Sign-In...");
    }
    throw err;
  }
}

/** Completes any pending Firebase redirect Google Sign-In (mobile Safari / in-app browser fallback). */
export async function consumeGoogleRedirectIdToken(
  redirectPendingKey: string = GOOGLE_REDIRECT_PENDING_KEY
): Promise<string | null> {
  if (typeof window === "undefined" || hasNativeGoogleBridge() || !isFirebaseConfigured()) {
    return null;
  }
  let pending = false;
  try {
    pending = window.sessionStorage.getItem(redirectPendingKey) === "1";
  } catch { }
  if (!pending) return null;

  try {
    window.sessionStorage.removeItem(redirectPendingKey);
  } catch { }

  try {
    const auth = warmAuthInstance ?? (await firebaseAuth());
    const { getRedirectResult } = warmAuthModule ?? (await import("firebase/auth"));
    const result = await getRedirectResult(auth);
    if (result?.user) {
      return await result.user.getIdToken();
    }
    return null;
  } catch (error) {
    throw mapFirebaseError(error);
  }
}

/** Google Sign In — uses Native Android 1-tap when inside APK, pre-warmed popup/redirect on Web. */
export async function signInWithGoogleIdToken(
  redirectPendingKey: string = GOOGLE_REDIRECT_PENDING_KEY
): Promise<string> {
  if (hasNativeGoogleBridge()) {
    return signInWithNativeAndroidGoogle();
  }
  try {
    const credential = await signInWithProvider("google", redirectPendingKey);
    return await credential.user.getIdToken();
  } catch (error) {
    throw mapFirebaseError(error);
  }
}

/**
 * Apple Sign In — fully implemented but gated behind
 * VITE_APPLE_SIGN_IN_ENABLED so Android builds never surface it.
 */
export async function signInWithAppleIdToken(): Promise<string> {
  if (!isAppleSignInEnabled()) {
    throw new ApiError("unconfigured", "Apple Sign In is not enabled on this platform");
  }
  try {
    const credential = await signInWithProvider("apple");
    return await credential.user.getIdToken();
  } catch (error) {
    throw mapFirebaseError(error);
  }
}

/** Current Firebase ID token, if a Firebase user is still signed in. */
export async function currentFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  if (typeof window === "undefined" || !isFirebaseConfigured()) return null;
  try {
    const auth = await firebaseAuth();
    const user = auth.currentUser;
    if (user) return await user.getIdToken(forceRefresh);
    // Firebase restores persisted users asynchronously — wait for the first tick.
    const restored = await new Promise<Auth["currentUser"]>((resolve) => {
      const stop = auth.onAuthStateChanged((next) => {
        stop();
        resolve(next);
      });
    });
    return restored ? await restored.getIdToken(forceRefresh) : null;
  } catch {
    return null;
  }
}

export async function firebaseSignOut(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    (window as any).QuickPressGoogleAuth?.signOut?.();
  } catch { }
  if (!isFirebaseConfigured()) return;
  try {
    const auth = await firebaseAuth();
    const { signOut } = warmAuthModule ?? (await import("firebase/auth"));
    await signOut(auth);
  } catch {
    /* logging out locally is enough */
  } finally {
    pendingConfirmation = null;
    resetRecaptcha();
  }
}
