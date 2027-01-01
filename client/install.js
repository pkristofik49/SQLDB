import { shallowRef } from 'vue';

export const installPrompt = shallowRef(null);
export const installed = shallowRef(false);

// Capture the one-use prompt before workspace loading delays the Vue mount.
export function listenForInstall() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installed.value = false;
    installPrompt.value = event;
  });
  window.addEventListener('appinstalled', () => {
    installPrompt.value = null;
    installed.value = true;
  });
}
