import React, { createContext, useState, useEffect, useContext } from 'react';
import { login as apiLogin, logout as apiLogout, refreshSession } from '../api/account';
import { getProfile } from '../api/profile';
import { jwtDecode } from "jwt-decode";
import { message } from 'antd';


const AuthContext = createContext(null);

function readAccessToken(token) {
    try {
        const decoded = token ? jwtDecode(token) : null;
        return decoded?.exp > Date.now() / 1000 ? decoded : null;
    } catch {
        return null;
    }
}

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    const fetchUserProfile = async (decoded) => {
        try {
            const profile = await getProfile();
            setUser({ ...decoded, ...profile });
        } catch (error) {
            // If profile fetch fails, use JWT data only
            setUser(decoded);
        }
    };

    useEffect(() => {
        let cancelled = false;
        async function restore() {
            try {
                let decoded = readAccessToken(localStorage.getItem('access_token'));
                const refresh = localStorage.getItem('refresh_token');
                if (!decoded && refresh) {
                    const response = await refreshSession(refresh);
                    if (cancelled) return;
                    decoded = readAccessToken(response.data.access);
                    if (decoded) localStorage.setItem('access_token', response.data.access);
                }
                if (!decoded) {
                    if (!cancelled) apiLogout();
                    return;
                }
                const profile = await getProfile().catch(error => {
                    if ([401, 403].includes(error.response?.status)) throw error;
                    return {};
                });
                if (!cancelled) setUser({ ...decoded, ...profile });
            } catch (error) {
                if (!cancelled && [401, 403].includes(error.response?.status)) apiLogout();
            } finally {
                if (!cancelled) setLoading(false);
            }
        }
        restore();
        return () => { cancelled = true; };
    }, []);

    const login = async (credentials) => {
        const response = await apiLogin(credentials);
        const { access, refresh } = response.data;
        const decoded = jwtDecode(access);
        localStorage.setItem('access_token', access);
        localStorage.setItem('refresh_token', refresh);
        setUser(decoded);
        void fetchUserProfile(decoded);
    };

    const logout = (options) => {
        apiLogout();
        setUser(null);
        if (!options?.silent) message.info('Logged out');
    };

    const refreshProfile = async () => {
        if (user) {
            try {
                const profile = await getProfile();
                setUser(prev => ({ ...prev, ...profile }));
            } catch (e) { /* ignore */ }
        }
    };

    return (
        <AuthContext.Provider value={{ user, login, logout, loading, refreshProfile }}>
            {!loading && children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);

