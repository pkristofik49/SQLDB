// Apply saved appearance before Vue and styles load to avoid a theme flash.
try {
  const theme=localStorage.getItem('sqldb-theme');
  document.documentElement.dataset.theme=theme==='light' ? 'light' : 'dark';
  document.documentElement.lang=localStorage.getItem('sqldb-locale')==='en' ? 'en' : 'cs';
} catch { document.documentElement.dataset.theme='dark'; }
