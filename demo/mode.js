export const demoMode =
  typeof window !== 'undefined' &&
  (/^\/demo\/?$/.test(window.location?.pathname) ||
    (window.location?.href === 'about:srcdoc' &&
      document.documentElement.hasAttribute('data-ui-demo')));
