import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAnalytics } from "firebase/analytics";

const firebaseConfig = {
  apiKey: "AIzaSyCoWqCrJlH9UzkVf_b6J9GczcV2FuOgvaI",
  authDomain: "patitour-contratos-asaas.firebaseapp.com",
  projectId: "patitour-contratos-asaas",
  storageBucket: "patitour-contratos-asaas.firebasestorage.app",
  messagingSenderId: "463016941774",
  appId: "1:463016941774:web:5c2112056a57bc8c87989f",
  measurementId: "G-EN1KZ9TWW6"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const analytics = typeof window !== "undefined" ? getAnalytics(app) : null;
