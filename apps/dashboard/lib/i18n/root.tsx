"use client";

import { Fragment, type ReactNode, useEffect, useState } from "react";
import { lookupText, subscribeI18n, useLocale } from ".";
import { translateScreen } from "./dom";
import { SOURCE, setShownLocale } from "./locale";

/**
 * Renders the app in the chosen language. The server and the first client
 * render use Portuguese (same HTML, no hydration mismatch); then the app
 * remounts in the device's language, and again on every change. The screen
 * translator covers every interface text; new AI translations re-scan it.
 */
export function I18nRoot({ children }: { children: ReactNode }) {
  const code = useLocale();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const active = ready ? code : SOURCE;
  setShownLocale(active);
  useEffect(() => {
    if (active === SOURCE) {
      return;
    }
    const screen = translateScreen();
    const stop = subscribeI18n(screen.rescan);
    const restore = translateDialogs();
    return () => {
      stop();
      screen.stop();
      restore();
    };
  }, [active]);
  return <Fragment key={active}>{children}</Fragment>;
}

/**
 * confirm(), alert() and prompt() messages are not on the page: translate
 * them on the way out (same texts and templates as the screen).
 */
function translateDialogs() {
  const native = {
    confirm: window.confirm,
    alert: window.alert,
    prompt: window.prompt,
  };
  const tr = (m: unknown) =>
    m === undefined || m === null ? m : (lookupText(String(m)) ?? String(m));
  window.confirm = (m?: string) => native.confirm.call(window, tr(m) as string);
  window.alert = (m?: unknown) => native.alert.call(window, tr(m));
  window.prompt = (m?: string, d?: string) =>
    native.prompt.call(window, tr(m) as string, d);
  return () => {
    window.confirm = native.confirm;
    window.alert = native.alert;
    window.prompt = native.prompt;
  };
}
