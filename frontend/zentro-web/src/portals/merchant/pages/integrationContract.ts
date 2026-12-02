/** Client-side check matching the server rule (HTTPS, no credentials). The server also blocks private hosts. */
export function webhookUrlProblem(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return 'Enter a full URL, for example https://shop.example/webhooks/swiftdrop.';
  }
  if (url.protocol !== 'https:') return 'The endpoint must use HTTPS.';
  if (url.username || url.password) return 'Remove the user name or password from the URL.';
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return 'Use a public HTTPS endpoint, not localhost.';
  return null;
}
