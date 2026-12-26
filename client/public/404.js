let language
try { language = localStorage.getItem('volt-language') } catch { /* Use Ukrainian when storage is unavailable. */ }
if (language === 'en') {
  document.documentElement.lang = 'en'
  document.title = '404 — Page not found | Catix'
  document.querySelectorAll('[data-en]').forEach(element => { element.textContent = element.dataset.en })
}
