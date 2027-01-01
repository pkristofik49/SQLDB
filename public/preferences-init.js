// Apply saved appearance before Vue and styles load to avoid a theme flash.
if (!/^\/demo\/?$/.test(location.pathname)) try {
  const theme=localStorage.getItem('sqldb-theme');
  document.documentElement.dataset.theme=theme==='light' ? 'light' : 'dark';
  document.documentElement.lang =
    localStorage.getItem('sqldb-locale') === 'cs' ? 'cs' : 'en';
} catch { document.documentElement.dataset.theme='dark'; }
