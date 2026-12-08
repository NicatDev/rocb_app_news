import { useRef, useState } from 'react';
import { Alert, Button, Form, Input } from 'antd';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import AuthLayout from '../AuthLayout';
import { authFeedback } from '../authFeedback';
import styles from '../auth.module.scss';

export default function Login() {
    const { t } = useTranslation();
    const { login } = useAuth();
    const navigate = useNavigate();
    const { state } = useLocation();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const submitting = useRef(false);

    async function submit(values) {
        if (submitting.current) return;
        submitting.current = true;
        setBusy(true);
        setError('');
        try {
            await login(values);
            const destination = state?.from;
            const localDestination = typeof destination === 'string' && destination.startsWith('/')
                && !destination.startsWith('//') && !destination.includes('\\');
            navigate(localDestination ? destination : '/', { replace: true });
        } catch (err) {
            setError(err.response?.status === 401 ? t('auth_bad_login') : authFeedback(err, t));
        } finally {
            submitting.current = false;
            setBusy(false);
        }
    }

    return (
        <AuthLayout title={t('login')} description={t('auth_login_intro')} footer={<>
            <Link to="/register">{t('auth_create')}</Link>
            <Link to="/forgot-password">{t('auth_forgot')}</Link>
        </>}>
            {(error || state?.notice) && <Alert className={styles.notice} showIcon
                type={error ? 'error' : 'success'} title={error || t(state.notice)} />}
            <Form layout="vertical" size="large" onFinish={submit} requiredMark={false}
                initialValues={{ username: state?.identifier || '' }}>
                <Form.Item name="username" label={t('auth_identifier')} rules={[{ required: true }]}>
                    <Input autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} />
                </Form.Item>
                <Form.Item name="password" label={t('password')} rules={[{ required: true }]}>
                    <Input.Password autoComplete="current-password" />
                </Form.Item>
                <Button className={styles.action} type="primary" htmlType="submit" block loading={busy}>
                    {t('login')}
                </Button>
            </Form>
        </AuthLayout>
    );
}
