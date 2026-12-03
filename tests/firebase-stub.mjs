export function initializeApp() { return {}; }
export function getAuth() { return { currentUser: null, languageCode: "en" }; }
export function onAuthStateChanged(_auth, cb) { setTimeout(() => cb(null), 0); return () => {}; }
export const signInWithEmailAndPassword = async () => { throw new Error("stub"); };
export const createUserWithEmailAndPassword = async () => { throw new Error("stub"); };
export const signOut = async () => {};
export const sendPasswordResetEmail = async () => {};
export const updateProfile = async () => {};
export const reload = async () => {};
