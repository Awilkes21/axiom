const storageKey = "axiom.theme";
const changeEvent = "axiom:theme";

export const themeInit = `try {
  if (localStorage.getItem(${JSON.stringify(storageKey)}) === "light") {
    document.documentElement.dataset.theme = "light";
  }
} catch {}`;

export function isLightMode() {
  return document.documentElement.dataset.theme === "light";
}

export function darkByDefault() {
  return false;
}

function applyTheme(light: boolean) {
  if (light) document.documentElement.dataset.theme = "light";
  else delete document.documentElement.dataset.theme;
}

export function setLightMode(light: boolean) {
  applyTheme(light);
  try {
    localStorage.setItem(storageKey, light ? "light" : "dark");
  } catch {
    // The current page can still change theme if storage is blocked.
  }
  window.dispatchEvent(new Event(changeEvent));
}

export function subscribeToTheme(listener: () => void) {
  function syncTheme(event: StorageEvent) {
    if (event.storageArea !== localStorage || (event.key !== null && event.key !== storageKey))
      return;
    applyTheme(event.newValue === "light");
    listener();
  }

  window.addEventListener("storage", syncTheme);
  window.addEventListener(changeEvent, listener);
  return () => {
    window.removeEventListener("storage", syncTheme);
    window.removeEventListener(changeEvent, listener);
  };
}
