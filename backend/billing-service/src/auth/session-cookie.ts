import { createCookie } from '../common/secure-cookie';

const cookie = createCookie('revenueops-session');

export const setSessionCookie = cookie.set;
export const clearSessionCookie = cookie.clear;
export const readSessionCookie = cookie.read;
