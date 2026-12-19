export const SELF_HOST_COOKIE = "hw_session";

export function grokBuildHosted(): boolean {
  return (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
}

export function localDev(): boolean {
  return process.env.NODE_ENV !== "production" && !grokBuildHosted();
}

export function selfHostEnabled(): boolean {
  return !grokBuildHosted() && !localDev();
}
