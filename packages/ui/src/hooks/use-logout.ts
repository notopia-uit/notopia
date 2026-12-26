'use client';

import { useState } from 'react';

import { getAuthClient } from '../lib/auth-client';
import { useAlert } from './use-alert';

export function useLogout() {
  const { showAlert } = useAlert();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function logOut() {
    setIsLoggingOut(true);
    try {
      const { error } = await getAuthClient().signOut();
      if (error) throw error;

      window.location.href = '/api/auth/logout';
    } catch (error) {
      console.error('Could not log out', error);
      showAlert({ type: 'error', title: 'Could not log out', message: 'Please try again.' });
      setIsLoggingOut(false);
    }
  }

  return { logOut, isLoggingOut };
}
