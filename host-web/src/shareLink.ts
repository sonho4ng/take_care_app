/** URL of guest.html next to the current page (works on localhost and on GitHub Pages). */
export function guestPageUrl(): string {
  return new URL('guest.html', location.href).href.split('#')[0].split('?')[0];
}
