import { isDevMode } from '@angular/core';

export const BACKEND_BASE_URL = isDevMode()
  ? 'http://localhost:3000'
  : 'https://etqan-orqx.vercel.app';