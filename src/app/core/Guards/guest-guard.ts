import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthServices } from '../../features/auth/services/auth.services';

export const guestGuard: CanActivateFn = async () => {
  const authService = inject(AuthServices);
  const router = inject(Router);

  const redirect = await authService.getSignedInRedirect();
  return redirect ? router.parseUrl(redirect) : true;
};
