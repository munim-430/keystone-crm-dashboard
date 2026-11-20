// The browser side of the page session. The Supabase access token never leaves
// this request: the server verifies it, reads the membership and mints the
// HttpOnly cookie the 58 static pages are guarded by.
export async function startPageSession(token: string): Promise<boolean> {
  if (!token) return false;
  try {
    const res = await fetch('/api/session/page', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Authorization: `Bearer ${token}` },
    });
    await res.text();
    return res.ok;
  } catch {
    return false;
  }
}

export async function clearPageSession(): Promise<void> {
  await fetch('/api/session/page', { method: 'DELETE', credentials: 'same-origin' })
    .then((res) => res.text())
    .catch(() => undefined);
}
