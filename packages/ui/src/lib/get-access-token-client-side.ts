'use client';

import { getAuthClient } from './auth-client';
import { AppError } from './errors';

const refreshMarginMs = 5000;
type TokenState = {
  token?: { value: string; expiresAt: number };
  pending?: Promise<string>;
};

let authClient: ReturnType<typeof getAuthClient> | undefined;
let tokenState: TokenState = {};

export const fetchAccessTokenClientSide = async (): Promise<string> => {
  if (typeof window === 'undefined') {
    throw new Error('Client access tokens are only available in the browser.');
  }
  const client = getAuthClient();
  if (client !== authClient) {
    authClient = client;
    tokenState = {};
    client.$store.listen('$sessionSignal', () => {
      if (authClient === client) tokenState = {};
    });
    client.$store.atoms.session.listen((current, previous) => {
      if (
        authClient === client &&
        previous?.data &&
        current.data?.session.id !== previous.data.session.id
      ) {
        tokenState = {};
      }
    });
  }

  const state = tokenState;
  if (state.token && state.token.expiresAt - Date.now() > refreshMarginMs) {
    return state.token.value;
  }

  state.pending ??= client
    .getAccessToken({ useAccountCookie: true })
    .then(({ data, error }) => {
      if (state !== tokenState) {
        throw new AppError('Your session changed. Please try again.');
      }
      if (!data?.accessToken) {
        throw new AppError(
          error?.status === 429
            ? 'Too many authentication requests. Try again shortly.'
            : 'Could not get an access token.',
          { statusCode: error?.status, cause: error }
        );
      }
      const expiresAt = new Date(data.accessTokenExpiresAt ?? '').getTime();
      state.token = { value: data.accessToken, expiresAt };
      return data.accessToken;
    })
    .finally(() => {
      state.pending = undefined;
    });
  return state.pending;
};
