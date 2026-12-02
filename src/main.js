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

// Paste the deployed Apps Script Web App URL here after deployment.
const SHEETS_API_URL = "PASTE_APPS_SCRIPT_WEB_APP_URL_HERE";

function callSheetsApi(params, idToken) {
  return new Promise((resolve, reject) => {
    if (SHEETS_API_URL.includes("PASTE_")) {
      reject(new Error("Google Sheets connection is not configured yet. Follow the setup steps in README."));
      return;
    }
    const callbackName = "__easyGameCallback" + Date.now() + Math.floor(Math.random() * 10000);
    const query = new URLSearchParams({ ...params, idToken, callback: callbackName });
    const script = document.createElement("script");
    const cleanup = () => {
      delete window[callbackName];
      script.remove();
    };
    const timer = setTimeout(() => { cleanup(); reject(new Error("Sheets request timed out.")); }, 15000);
    window[callbackName] = data => {
      clearTimeout(timer);
      cleanup();
      if (!data.ok) reject(new Error(data.error || "Unable to load study content."));
      else resolve(data);
    };
    script.onerror = () => {
      clearTimeout(timer);
      cleanup();
      reject(new Error("Could not connect to Google Sheets. Check the Apps Script deployment URL."));
    };
    script.src = SHEETS_API_URL + (SHEETS_API_URL.includes("?") ? "&" : "?") + query.toString();
    document.head.appendChild(script);
  });
}

function renderStudyData(track, data) {
  let section = document.querySelector("#learning-content");
  if (!section) {
    section = document.createElement("section");
    section.id = "learning-content";
    section.className = "learning-content";
    document.querySelector("#courses").appendChild(section);
  }
  const rows = data.values || [];
  if (!rows.length) {
    section.innerHTML = '<div class="learning-head"><div><span class="eyebrow">YOUR STUDY MATERIAL</span><h2>' + escapeHtml(track) + '</h2></div></div><p class="sheet-empty">This tab is empty. Add your lessons or questions to the Google Sheet.</p>';
  } else {
    const headers = rows[0] || [];
    const body = rows.slice(1);
    section.innerHTML = '<div class="learning-head"><div><span class="eyebrow">YOUR STUDY MATERIAL</span><h2>' + escapeHtml(track) + '</h2><p>' + body.length + ' records loaded from Google Sheets</p></div></div><div class="sheet-table-wrap"><table class="sheet-table"><thead><tr>' + headers.map(h => '<th>' + escapeHtml(h) + '</th>').join("") + '</tr></thead><tbody>' + body.map(row => '<tr>' + headers.map((_, i) => '<td>' + escapeHtml(row[i] ?? "") + '</td>').join("") + '</tr>').join("") + '</tbody></table></div>';
  }
  section.scrollIntoView({ behavior: "smooth", block: "start" });
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

document.querySelectorAll("[data-track]").forEach(card => {
  card.addEventListener("click", async () => {
    const track = card.dataset.track;
    const user = auth.currentUser;
    if (!user) {
      showToast("Sign in to open your " + track + " study space.");
      openModal("login");
      return;
    }
    card.disabled = true;
    try {
      const token = await user.getIdToken();
      const tabs = await callSheetsApi({ action: "tabs" }, token);
      const normal = value => String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
      const aliases = track === "Class 11" ? ["class11", "11th", "xi"] :
        track === "Class 12" ? ["class12", "12th", "xii"] : [normal(track)];
      const tab = tabs.tabs.find(name => aliases.some(alias => normal(name).includes(alias)));
      if (!tab) throw new Error("No matching sheet tab found for " + track + ". Available tabs: " + tabs.tabs.join(", "));
      const data = await callSheetsApi({ tab }, token);
      renderStudyData(track, data);
    } catch (error) {
      showToast(error.message);
    } finally {
      card.disabled = false;
    }
  });
});
