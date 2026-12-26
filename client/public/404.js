let language
try { language = localStorage.getItem('volt-language') } catch { /* Use the browser preference. */ }
if (language !== 'uk' && language !== 'en') {
  language = (navigator.languages?.length ? navigator.languages : [navigator.language])
    .map(tag => tag.toLowerCase().split(/[-_]/)[0]).find(code => code === 'uk' || code === 'en')
}
if (language === 'en') {
  document.documentElement.lang = 'en'
  document.title = '404 — Page not found | Catix'
  document.querySelectorAll('[data-en]').forEach(element => { element.textContent = element.dataset.en })
}
