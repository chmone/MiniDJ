export {};

declare global {
  interface Window {
    __engineReady?: boolean;
  }
}

window.__engineReady = true;
