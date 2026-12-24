/** The server refused an owner request because the owner is not signed in. */
export class SignInRequiredError extends Error {}

export function assertOk(response: Response) {
  if (!response.ok) {
    throw new Error(`Unexpected response status: ${response.status}`);
  }
}

export function assertSignedIn(response: Response) {
  if (response.status === 401) throw new SignInRequiredError('Sign in required');
}
