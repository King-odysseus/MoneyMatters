// Signs out after a spell with no activity, so figures are not left open on a
// shared computer. The choice is per computer.
import { useEffect } from "react";
import { post } from "../api";

export const LOCK_CHOICES = [["0", "Never"], ["5", "5 minutes"], ["15", "15 minutes"], ["30", "30 minutes"], ["60", "1 hour"]];
const CHOICE_KEY = "mm-lock-minutes";
const SEEN_KEY = "mm-last-active";

export function lockMinutes() {
  const saved = localStorage.getItem(CHOICE_KEY);
  return LOCK_CHOICES.some(([value]) => value === saved) ? Number(saved) : 30;
}

export function setLockMinutes(value) {
  localStorage.setItem(CHOICE_KEY, String(value));
  localStorage.setItem(SEEN_KEY, String(Date.now()));
}

export const forgetActivity = () => localStorage.removeItem(SEEN_KEY);

export default function useIdleLock() {
  useEffect(() => {
    // Kept in storage, not in memory, so closing the window does not reset it
    // and another open tab counts as activity.
    const seen = () => localStorage.setItem(SEEN_KEY, String(Date.now()));
    let locking = false;
    async function check() {
      const minutes = lockMinutes();
      const last = Number(localStorage.getItem(SEEN_KEY));
      if (locking || !minutes || !last || Date.now() - last < minutes * 60000) return;
      locking = true;
      try {
        await post("/api/auth/signout/");
      } catch {
        // Already signed out, or the server is gone: the reload shows which.
      }
      localStorage.removeItem(SEEN_KEY);
      window.location.assign("/signin");
    }
    check().then(() => { if (!locking) seen(); });
    const events = ["pointerdown", "keydown", "wheel", "touchstart"];
    const active = () => check().then(() => { if (!locking) seen(); });
    events.forEach((e) => window.addEventListener(e, active, { passive: true }));
    const timer = setInterval(check, 30000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, active));
      clearInterval(timer);
    };
  }, []);
}
