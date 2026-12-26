import { useSyncExternalStore } from "react";

// Putting the site on a phone's home screen as an app. Chrome, Edge and
// Samsung Internet hand us an event we can use to show their install box.
// iPhones have no such thing, so there we can only explain where to tap.

let promptEvent = null;
const watchers = new Set();
const announce = () => watchers.forEach((watcher) => watcher());

// Called from main.jsx before anything renders, because the browser may
// fire the event as soon as the page loads.
export function listenForInstall() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    promptEvent = event;
    announce();
  });
  window.addEventListener("appinstalled", () => {
    promptEvent = null;
    announce();
  });
}

// "prompt" = we can open the browser's install box
// "iphone" / "android" = show the steps for doing it by hand
// null = already running as an app, or a browser that can't
export function installMethod({ userAgent, maxTouchPoints = 0, standalone = false, canPrompt = false }) {
  if (standalone) return null;
  if (canPrompt) return "prompt";
  // iPads say they're a Mac, but no Mac has a touch screen
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return "iphone";
  if (/Android/.test(userAgent)) return "android";
  return null;
}

function currentMethod() {
  return installMethod({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
    canPrompt: Boolean(promptEvent),
  });
}

function subscribe(watcher) {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

// null while prerendering, since we can't know what the visitor is using
export function useInstallMethod() {
  return useSyncExternalStore(subscribe, currentMethod, () => null);
}

// The browser only lets us use each event once
export async function promptInstall() {
  const event = promptEvent;
  promptEvent = null;
  await event?.prompt();
  announce();
}
