export function getSavedLanguage() {
  return localStorage.getItem('inventoryLanguage') || 'en';
}

export function saveLanguage(language) {
  localStorage.setItem('inventoryLanguage', language);
}
