import { auth } from '../firebase.ts';

/**
 * Authenticated fetch wrapper that attaches the current user's Firebase ID token
 * as an Authorization: Bearer header and retries once with a forced token refresh on 401.
 */
export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const currentUser = auth.currentUser;
  const headers = new Headers(init.headers);

  if (currentUser) {
    const token = await currentUser.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(input, { ...init, headers });

  if (response.status === 401 && currentUser) {
    try {
      const freshToken = await currentUser.getIdToken(true);
      headers.set('Authorization', `Bearer ${freshToken}`);
      return await fetch(input, { ...init, headers });
    } catch {
      return response;
    }
  }

  return response;
}
