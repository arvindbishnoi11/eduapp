import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAnalytics, isSupported } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

// Firebase web configuration is public by design. Never place a service-account key here.
const firebaseConfig = {
  apiKey: "AIzaSyBoeM_QXo4wdcDHN3oTUminCtJF4AFbtk4",
  authDomain: "easygame-de150.firebaseapp.com",
  projectId: "easygame-de150",
  storageBucket: "easygame-de150.firebasestorage.app",
  messagingSenderId: "160750797102",
  appId: "1:160750797102:web:06f26de5eab90b6dc7fabf",
  measurementId: "G-DYY1TNCHRV"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
isSupported().then(ok => ok && getAnalytics(app)).catch(() => {});

const modal = document.querySelector("#auth-modal");
const form = document.querySelector("#auth-form");
const message = document.querySelector("#auth-message");
const submit = document.querySelector(".auth-submit");
const toast = document.querySelector("#toast");
let mode = "login";
let toastTimer;

function showToast(text) {
  toast.textContent = text;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}
function openModal(nextMode = "login") {
  setMode(nextMode);
  modal.classList.remove("hidden");
  document.body.classList.add("modal-open");
  setTimeout(() => document.querySelector("#auth-email").focus(), 80);
}
function closeModal() {
  modal.classList.add("hidden");
  document.body.classList.remove("modal-open");
  message.textContent = "";
}
function setMode(nextMode) {
  mode = nextMode;
  document.querySelectorAll(".auth-tab").forEach(tab => tab.classList.toggle("active", tab.dataset.mode === mode));
  submit.innerHTML = mode === "login" ? "Sign in <span>↗</span>" : "Create account <span>↗</span>";
  document.querySelector("#auth-password").autocomplete = mode === "login" ? "current-password" : "new-password";
  message.textContent = "";
}
document.querySelector("#auth-open").addEventListener("click", () => openModal("login"));
document.querySelector("#hero-start").addEventListener("click", () => openModal("signup"));
document.querySelector("#cta-signup").addEventListener("click", () => openModal("signup"));
document.querySelectorAll("[data-close]").forEach(el => el.addEventListener("click", closeModal));
document.querySelectorAll(".auth-tab").forEach(tab => tab.addEventListener("click", () => setMode(tab.dataset.mode)));
document.addEventListener("keydown", e => { if (e.key === "Escape" && !modal.classList.contains("hidden")) closeModal(); });

form.addEventListener("submit", async event => {
  event.preventDefault();
  const email = document.querySelector("#auth-email").value.trim();
  const password = document.querySelector("#auth-password").value;
  submit.disabled = true;
  submit.textContent = mode === "login" ? "Signing in…" : "Creating account…";
  message.textContent = "";
  try {
    if (mode === "login") await signInWithEmailAndPassword(auth, email, password);
    else await createUserWithEmailAndPassword(auth, email, password);
    closeModal();
    showToast(mode === "login" ? "Welcome back!" : "Account created successfully!");
  } catch (error) {
    const errors = {
      "auth/invalid-credential": "Email or password is incorrect.",
      "auth/email-already-in-use": "An account already exists with this email.",
      "auth/weak-password": "Choose a stronger password (at least 6 characters).",
      "auth/invalid-email": "Enter a valid email address.",
      "auth/too-many-requests": "Too many attempts. Please try again later."
    };
    message.textContent = errors[error.code] || error.message;
  } finally {
    submit.disabled = false;
    submit.innerHTML = mode === "login" ? "Sign in <span>↗</span>" : "Create account <span>↗</span>";
  }
});

onAuthStateChanged(auth, user => {
  const button = document.querySelector("#auth-open");
  if (user) {
    button.textContent = "Sign out";
    button.onclick = async () => {
      await signOut(auth);
      showToast("You have been signed out.");
    };
    document.querySelector(".status-text").textContent = user.email;
  } else {
    button.textContent = "Sign in";
    button.onclick = () => openModal("login");
    document.querySelector(".status-text").textContent = "Your learning space";
  }
});

document.querySelectorAll("[data-track]").forEach(card => {
  card.addEventListener("click", () => {
    const track = card.dataset.track;
    if (!auth.currentUser) {
      showToast("Sign in to open your " + track + " study space.");
      openModal("login");
      return;
    }
    showToast(track + " course content will appear here once your Sheets tabs are connected.");
  });
});
