/**
 * Detecting how the app can be installed (spec 007 AC 27 and 28). Pure over a window-like, so it is testable.
 */
export type InstallEnv = {
  navigator: {
    userAgent: string;
    maxTouchPoints?: number;
    platform?: string;
    standalone?: boolean;
  };
  matchMedia?: (query: string) => { matches: boolean };
};

/** iPhone or iPod: the guests' phones, where Web Push needs an installed web app. */
export function isIPhone(userAgent: string): boolean {
  return /iPhone|iPod/.test(userAgent);
}

/** iPad, including iPadOS 13+ which reports a Mac user agent but has a touch screen. */
export function isIPad(env: InstallEnv): boolean {
  const { userAgent, maxTouchPoints = 0, platform = "" } = env.navigator;
  return /iPad/.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1);
}

/** The page runs as an installed app (display-mode standalone, or iOS's `navigator.standalone`). */
export function isStandalone(env: InstallEnv): boolean {
  try {
    return (
      env.matchMedia?.("(display-mode: standalone)").matches === true ||
      env.navigator.standalone === true
    );
  } catch {
    return false;
  }
}

/** iPhone not yet installed to the Home Screen: the guest page shows the install hint instead of "Notify me". */
export function iphoneNeedsInstall(env: InstallEnv | undefined): boolean {
  return Boolean(env && isIPhone(env.navigator.userAgent) && !isStandalone(env));
}

/** iPad Safari not yet installed: the POS menu offers "Add to Home Screen". */
export function ipadCanInstall(env: InstallEnv | undefined): boolean {
  return Boolean(env && isIPad(env) && !isStandalone(env));
}

export function browserIphoneNeedsInstall(): boolean {
  return typeof window !== "undefined" && iphoneNeedsInstall(window);
}

export function browserIpadCanInstall(): boolean {
  return typeof window !== "undefined" && ipadCanInstall(window);
}

export function browserStandalone(): boolean {
  return typeof window !== "undefined" && isStandalone(window);
}
