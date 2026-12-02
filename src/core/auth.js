/**
 * Firebase Authentication wrapper.
 * Email/password sign-in is preserved exactly as the original repository used it.
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut as fbSignOut, sendPasswordResetEmail, updateProfile, reload
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { firebaseConfig } from "../config.js";

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = "en";

/** Human-readable Firebase auth error messages. */
export function authErrorMessage(error) {
  const map = {
    "auth/invalid-credential": "Email or password is incorrect.",
    "auth/invalid-email": "Enter a valid email address.",
    "auth/user-not-found": "No account found with that email.",
    "auth/wrong-password": "Email or password is incorrect.",
    "auth/email-already-in-use": "An account already exists with this email.",
    "auth/weak-password": "Choose a stronger password (at least 6 characters).",
    "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
    "auth/network-request-failed": "Network error. Check your connection and try again.",
    "auth/user-disabled": "This account has been disabled. Contact support.",
    "auth/operation-not-allowed": "Email/password sign-in is not enabled for this Firebase project.",
    "auth/requires-recent-login": "Please sign in again to continue."
  };
  return map[error?.code] || error?.message || "Something went wrong. Please try again.";
}

export async function signIn(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

export async function signUp(email, password) {
  return createUserWithEmailAndPassword(auth, email, password);
}

export async function signOut() {
  return fbSignOut(auth);
}

export async function resetPassword(email) {
  return sendPasswordResetEmail(auth, email);
}

export async function setDisplayName(name) {
  if (!auth.currentUser) throw new Error("Not signed in.");
  await updateProfile(auth.currentUser, { displayName: name });
  await reload(auth.currentUser);
}

export async function currentUser() {
  return auth.currentUser;
}

export async function idToken(forceRefresh = false) {
  if (!auth.currentUser) return "";
  return auth.currentUser.getIdToken(forceRefresh);
}

export function observeAuth(callback) {
  return onAuthStateChanged(auth, callback);
}
