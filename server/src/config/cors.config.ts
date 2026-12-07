export function allowedOrigins(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  return value.split(',').map(entry => {
    const origin = entry.trim();
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new Error('ALLOWED_ORIGINS must contain comma-separated HTTP(S) origins.');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
      || url.pathname !== '/' || url.search || url.hash
      || (origin !== url.origin && origin !== `${url.origin}/`))
      throw new Error('ALLOWED_ORIGINS must contain comma-separated HTTP(S) origins.');
    return url.origin;
  });
}
