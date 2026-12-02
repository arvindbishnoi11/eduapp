/**
 * Public client configuration.
 * The Firebase web config is public by design (it identifies the project, it is
 * not a credential). Secrets live only in Cloudflare Pages Functions.
 */
export const firebaseConfig = {
  apiKey: "AIzaSyBoeM_QXo4wdcDHN3oTUminCtJF4AFbtk4",
  authDomain: "easygame-de150.firebaseapp.com",
  projectId: "easygame-de150",
  storageBucket: "easygame-de150.firebasestorage.app",
  messagingSenderId: "160750797102",
  appId: "1:160750797102:web:06f26de5eab90b6dc7fabf",
  measurementId: "G-DYY1TNCHRV"
};

export const APP_NAME = "EasyGame";
export const SUPPORT_EMAIL = "arvindbishnoi@gmail.com";

export const EXAMS = ["JEE", "NEET"];
export const CLASS_LEVELS = ["Class 11", "Class 12", "Dropper"];
export const LANGUAGES = ["English", "Hindi", "Hinglish", "Tamil", "Telugu", "Bengali", "Marathi", "Gujarati", "Kannada", "Malayalam", "Punjabi", "Other"];
export const GOAL_PRESETS = ["Concept clarity", "Problem solving speed", "Revision", "Test practice", "Board + entrance", "Doubt solving"];

export const FEEDBACK_CATEGORIES = [
  "General feedback", "Lecture issue", "Video not playing", "Test issue",
  "Wrong answer / report question", "Account issue", "Feature request", "Bug report", "Other"
];

export const YOUTUBE_EMBED_ORIGIN = typeof location !== "undefined" ? location.origin : "";

/** Watch-page heartbeat cadence (ms). The server validates every beat. */
export const HEARTBEAT_INTERVAL_MS = 10_000;
