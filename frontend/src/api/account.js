import api from './axios';

const publicAuth = (path, data) => api.post(`auth/${path}/`, data, { skipAuth: true, timeout: 25000 });

export const login = (credentials) => publicAuth('login', credentials);
export const refreshSession = (refresh) => publicAuth('login/refresh', { refresh });
export const registerUser = (data) => publicAuth('register', data);
export const verifyRegistration = (data) => publicAuth('register/verify', data);
export const resendRegistration = (data) => publicAuth('register/resend', data);
export const requestReset = (data) => publicAuth('password-reset', data);
export const confirmReset = (data) => publicAuth('password-reset/confirm', data);

export const logout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
};
