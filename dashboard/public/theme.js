// Runs before the page is drawn, so it never flashes in the wrong colours.
// The default is set in the profile. The button in the menu is for this visit only.
const theme = {
  get standard() { return localStorage.getItem('thema') ?? 'systeem'; },
  set standard(value) {
    localStorage.setItem('thema', value);
    sessionStorage.removeItem('thema');
    this.apply();
  },
  get isDark() {
    const choice = sessionStorage.getItem('thema') ?? this.standard;
    return choice === 'systeem' ? matchMedia('(prefers-color-scheme: dark)').matches : choice === 'donker';
  },
  toggle() {
    sessionStorage.setItem('thema', this.isDark ? 'licht' : 'donker');
    this.apply();
  },
  apply() {
    document.documentElement.dataset.theme = this.isDark ? 'donker' : 'licht';
  },
};
theme.apply();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => theme.apply());
window.theme = theme;
