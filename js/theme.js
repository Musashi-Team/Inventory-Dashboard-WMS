export function getSavedTheme() {
  return localStorage.getItem('inventoryTheme') || 'light';
}

export function saveTheme(theme) {
  localStorage.setItem('inventoryTheme', theme);
}
